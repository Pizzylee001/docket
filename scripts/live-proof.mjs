import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  bytesToHex,
  createPublicClient,
  createWalletClient,
  defineChain,
  hexToBytes,
  http,
  keccak256,
  stringToHex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mldsa87 } from "@qorechain/pqc";
import {
  envelopeFromText,
  envelopeToText,
  open,
  recipientOf,
  seal,
} from "@qorechain/qoreseal";
import { fetchEvmWindow } from "@qorechain/sdk";
import {
  DEPLOYMENT_PATH,
  DIANA_CHAIN_ID,
  DIANA_EVM_CHAIN_ID,
  DIANA_EVM_RPC,
  DIANA_EXPLORER,
  DIANA_REST,
  PROOF_BUNDLE_PATH,
  loadDianaAccounts,
  openChairEvmWindow,
  sleep,
} from "./diana-rest.mjs";

const ARTIFACT_PATH = path.resolve(
  "artifacts/contracts/DocketDesk.sol/DocketDesk.json"
);
const EVIDENCE_MD_PATH = path.resolve("docs/EVIDENCE.md");
const EVIDENCE_TS_PATH = path.resolve("src/lib/evidence.ts");

const dianaChain = defineChain({
  id: DIANA_EVM_CHAIN_ID,
  name: "QoreChain Diana Testnet",
  nativeCurrency: { name: "Test QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: [DIANA_EVM_RPC] } },
  testnet: true,
});

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toHexKey(privateKey) {
  if (typeof privateKey === "string") {
    return privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`;
  }
  return `0x${Buffer.from(privateKey).toString("hex")}`;
}

function buildAad(roundId, submissionId, kind) {
  return encoder.encode(
    `docket-v1|${DIANA_CHAIN_ID}|round:${roundId}|sub:${submissionId}|${kind}`
  );
}

function signDigest(secretKey, digestHex) {
  return bytesToHex(mldsa87.sign(secretKey, hexToBytes(digestHex)));
}

function extractRevertSummary(err) {
  const parts = [];
  let cur = err;
  while (cur) {
    if (cur.data?.errorName) parts.push(cur.data.errorName);
    if (cur.shortMessage) parts.push(cur.shortMessage);
    if (cur.details) parts.push(cur.details);
    if (cur.message) parts.push(cur.message);
    cur = cur.cause;
  }
  return parts.join(" | ").slice(0, 420);
}

async function sendContractCall({
  publicClient,
  walletClient,
  chairEvm,
  contractAddress,
  abi,
  functionName,
  args,
}) {
  const nonce = await publicClient.getTransactionCount({ address: chairEvm });
  const hash = await walletClient.writeContract({
    address: contractAddress,
    abi,
    functionName,
    args,
    nonce,
  });
  const receipt = await publicClient.waitForTransactionReceipt({
    hash,
    timeout: 60_000,
  });
  if (receipt.status !== "success") {
    throw new Error(`Tx reverted: ${functionName} (${hash})`);
  }
  return { hash, blockNumber: Number(receipt.blockNumber) };
}

async function main() {
  if (!fs.existsSync(DEPLOYMENT_PATH)) {
    throw new Error(
      `Missing ${DEPLOYMENT_PATH}. Run "pnpm run deploy:diana" first.`
    );
  }
  const manifest = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
  const artifact = JSON.parse(fs.readFileSync(ARTIFACT_PATH, "utf8"));
  const abi = artifact.abi;
  const contractAddress = manifest.contract.address;
  const accounts = await loadDianaAccounts();

  const { chair, auditor, juror1, juror2, juror3, applicant1, applicant2 } =
    accounts;

  // Ensure chair has a live target-scoped EVM window
  const win = await fetchEvmWindow({ rest: DIANA_REST, address: chair.cosmos });
  if (!win?.found || win?.expired || win?.exhausted) {
    console.log("Re-opening target-scoped EVM window for chair...");
    await openChairEvmWindow({
      chairAccount: chair,
      blocks: 4000,
      maxTxs: 120,
      maxValueUqor: "12000000",
      allowedTargets: [contractAddress],
      memo: "docket:reopen-scoped-window",
    });
    await sleep(1500);
  }

  const publicClient = createPublicClient({
    chain: dianaChain,
    transport: http(DIANA_EVM_RPC),
  });
  const walletClient = createWalletClient({
    account: privateKeyToAccount(toHexKey(chair.unified.privateKey)),
    chain: dianaChain,
    transport: http(DIANA_EVM_RPC),
  });

  const txLog = [];
  const adversarialProbes = [];

  const title = "QoreChain Post-Quantum Privacy Grants: Cycle 01";
  const rubricAxes = ["PQ Soundness", "Architecture", "Reproducibility"];
  const rubricWeights = [40, 35, 25];
  const jurors = [juror1, juror2, juror3];
  const jurorAddresses = jurors.map((j) => j.evm);

  const nextNonce = async (addr) =>
    publicClient.readContract({
      address: contractAddress,
      abi,
      functionName: "nonces",
      args: [addr],
    });

  // 1. Create round (ML-DSA-87 signed by chair)
  console.log("1. Creating evaluation round on live Diana...");
  const chairNonce0 = await nextNonce(chair.evm);
  const createDigest = await publicClient.readContract({
    address: contractAddress,
    abi,
    functionName: "digestCreateRound",
    args: [
      chair.evm,
      auditor.evm,
      title,
      rubricAxes,
      rubricWeights,
      jurorAddresses,
      chairNonce0,
    ],
  });
  const createSig = signDigest(chair.unified.pqc.secretKey, createDigest);
  const createTx = await sendContractCall({
    publicClient,
    walletClient,
    chairEvm: chair.evm,
    contractAddress,
    abi,
    functionName: "createRound",
    args: [
      chair.evm,
      auditor.evm,
      title,
      rubricAxes,
      rubricWeights,
      jurorAddresses,
      createSig,
    ],
  });
  const roundIdBig = await publicClient.readContract({
    address: contractAddress,
    abi,
    functionName: "roundCount",
  });
  const roundId = Number(roundIdBig);
  txLog.push({ step: "createRound", ...createTx });
  console.log(`   round #${roundId} created in tx ${createTx.hash} (block ${createTx.blockNumber})`);

  // 2. Submit two real QoreSeal dual-envelope proposals
  console.log("\n2. Sealing and anchoring 2 dual-channel QoreSeal proposals...");
  const jurorRecipients = [
    recipientOf(juror1.sealKeys),
    recipientOf(juror2.sealKeys),
    recipientOf(juror3.sealKeys),
    recipientOf(auditor.sealKeys),
  ];
  const custodyRecipients = [
    recipientOf(chair.sealKeys),
    recipientOf(auditor.sealKeys),
  ];

  const submissionSpecs = [
    {
      submissionId: 1,
      applicant: applicant1,
      label: "SUB-01: Lattice Mesh Relay",
      dossier: {
        title: "Lattice Mesh Relay for Blind Committee Messaging",
        summary:
          "Stateless store-and-forward relay wrapping committee payloads inside ML-KEM-1024 + X25519 hybrid envelopes with AAD bound to QoreChain round IDs.",
        methodology:
          "Separates anonymous technical envelopes from chair-custodied identity envelopes so jurors score pure technical artifacts without institutional attribution.",
        budgetOrScope: "12 weeks, MIT open source, reproducible CLI verifier and Diana testnet proofs.",
      },
      identity: {
        authorName: "Nadia Osei",
        organization: "Meridian Cryptography Lab",
        contactOrHandle: "nadia@meridian.example",
        applicantQorAddress: applicant1.cosmos,
      },
    },
    {
      submissionId: 2,
      applicant: applicant2,
      label: "SUB-02: Hybrid Bridge Verifier",
      dossier: {
        title: "Hybrid Bridge Receipt Verifier for EVM Light Clients",
        summary:
          "Compact verification layer validating ML-DSA-87 validator attestations inside EVM precompile staticcalls before releasing cross-chain checkpoints.",
        methodology:
          "Checks 4-tuple key status with possessionProven before accepting quorum signatures and emits deterministic rejection codes for unsigned keys.",
        budgetOrScope: "10 weeks, MIT open source, Hardhat + Diana precompile test suite.",
      },
      identity: {
        authorName: "Tomasz Kowalski",
        organization: "Vistula Protocol Group",
        contactOrHandle: "tomasz@vistula.example",
        applicantQorAddress: applicant2.cosmos,
      },
    },
  ];

  const auditSubmissions = [];
  for (const spec of submissionSpecs) {
    const dossierAad = buildAad(roundId, spec.submissionId, "dossier");
    const identityAad = buildAad(roundId, spec.submissionId, "identity");

    const dossierEnv = seal({
      chainId: DIANA_CHAIN_ID,
      purpose: "docket-blind-dossier",
      recipients: jurorRecipients,
      plaintext: encoder.encode(JSON.stringify(spec.dossier)),
      aad: dossierAad,
      mode: "hybrid",
      anonymous: true,
    });
    const identityEnv = seal({
      chainId: DIANA_CHAIN_ID,
      purpose: "docket-identity-custody",
      recipients: custodyRecipients,
      plaintext: encoder.encode(JSON.stringify(spec.identity)),
      aad: identityAad,
      mode: "hybrid",
      anonymous: false,
    });

    const dossierHash = keccak256(dossierEnv);
    const identityHash = keccak256(identityEnv);
    const dossierBytesLen = dossierEnv.length;
    const identityBytesLen = identityEnv.length;

    // Verify jurors can open Channel 1 dossier and CANNOT open Channel 2 identity
    const j1Plain = JSON.parse(
      decoder.decode(
        open({
          chainId: DIANA_CHAIN_ID,
          purpose: "docket-blind-dossier",
          envelope: dossierEnv,
          keys: juror1.sealKeys,
          aad: dossierAad,
        })
      )
    );
    if (j1Plain.title !== spec.dossier.title) {
      throw new Error("Juror 1 failed to decrypt Channel 1 dossier");
    }
    let jurorBlocked = false;
    try {
      open({
        chainId: DIANA_CHAIN_ID,
        purpose: "docket-identity-custody",
        envelope: identityEnv,
        keys: juror1.sealKeys,
        aad: identityAad,
      });
    } catch {
      jurorBlocked = true;
    }
    if (!jurorBlocked) {
      throw new Error("CRITICAL: Juror was able to decrypt Channel 2 identity!");
    }

    const appNonce = await nextNonce(spec.applicant.evm);
    const subDigest = await publicClient.readContract({
      address: contractAddress,
      abi,
      functionName: "digestSubmitProposal",
      args: [
        roundIdBig,
        spec.applicant.evm,
        dossierHash,
        identityHash,
        dossierBytesLen,
        identityBytesLen,
        spec.label,
        appNonce,
      ],
    });
    const subSig = signDigest(spec.applicant.unified.pqc.secretKey, subDigest);
    const subTx = await sendContractCall({
      publicClient,
      walletClient,
      chairEvm: chair.evm,
      contractAddress,
      abi,
      functionName: "submitProposal",
      args: [
        roundIdBig,
        spec.applicant.evm,
        dossierHash,
        identityHash,
        dossierBytesLen,
        identityBytesLen,
        spec.label,
        subSig,
      ],
    });
    txLog.push({ step: `submitProposal:${spec.submissionId}`, ...subTx });
    console.log(
      `   sub #${spec.submissionId} anchored (dossier=${dossierBytesLen}B, identity=${identityBytesLen}B) tx ${subTx.hash}`
    );

    auditSubmissions.push({
      submissionId: spec.submissionId,
      label: spec.label,
      applicantAddress: spec.applicant.evm,
      dossierEnvelopeText: envelopeToText(dossierEnv),
      identityEnvelopeText: envelopeToText(identityEnv),
      dossierHash,
      identityHash,
      dossierBytesLen,
      identityBytesLen,
      submitTxHash: subTx.hash,
      _identityEnvBytes: identityEnv,
      _identityAad: identityAad,
      _applicantAccount: spec.applicant,
    });
  }

  // 3. Advance phase to CommitOpen
  console.log("\n3. Advancing round to CommitOpen (Phase 1)...");
  const adv1Nonce = await nextNonce(chair.evm);
  const adv1Digest = await publicClient.readContract({
    address: contractAddress,
    abi,
    functionName: "digestAdvancePhase",
    args: [roundIdBig, chair.evm, 1, adv1Nonce],
  });
  const adv1Sig = signDigest(chair.unified.pqc.secretKey, adv1Digest);
  const adv1Tx = await sendContractCall({
    publicClient,
    walletClient,
    chairEvm: chair.evm,
    contractAddress,
    abi,
    functionName: "advancePhase",
    args: [roundIdBig, chair.evm, 1, adv1Sig],
  });
  txLog.push({ step: "advancePhase:CommitOpen", ...adv1Tx });
  console.log(`   CommitOpen tx ${adv1Tx.hash}`);

  // 4. All 3 jurors commit sealed ballots for both submissions (6 real on-chain commits)
  console.log("\n4. Committing 6 ML-DSA-87 signed rubric ballots...");
  const scoreMatrix = {
    1: [
      { juror: juror1, scores: [91, 88, 90], critique: "Strong AAD round binding and zero author leakage in Channel 1." },
      { juror: juror2, scores: [89, 92, 87], critique: "Clean separation of juror and custody keys with reproducible CLI checks." },
      { juror: juror3, scores: [93, 86, 91], critique: "Well-specified dual-channel envelope layout; clear threat boundary." },
    ],
    2: [
      { juror: juror1, scores: [82, 84, 80], critique: "Solid precompile usage; light-client sync edge cases need detail." },
      { juror: juror2, scores: [85, 81, 83], critique: "Good 4-tuple check coverage; gas budget for large committees is tight." },
      { juror: juror3, scores: [80, 83, 82], critique: "Clear scope and realistic test plan, trails SUB-01 on PQ depth." },
    ],
  };

  const auditBallots = [];
  for (const sub of auditSubmissions) {
    const critiqueRecipients = [
      recipientOf(sub._applicantAccount.sealKeys),
      recipientOf(chair.sealKeys),
      recipientOf(auditor.sealKeys),
    ];
    for (const entry of scoreMatrix[sub.submissionId]) {
      const salt = `0x${crypto.randomBytes(32).toString("hex")}`;
      const critiqueAad = buildAad(roundId, sub.submissionId, "critique");
      const critiqueEnv = seal({
        chainId: DIANA_CHAIN_ID,
        purpose: "docket-juror-critique",
        recipients: critiqueRecipients,
        plaintext: encoder.encode(entry.critique),
        aad: critiqueAad,
        mode: "hybrid",
        anonymous: false,
      });
      const critiqueEnvelopeHash = keccak256(critiqueEnv);
      const commitmentHash = await publicClient.readContract({
        address: contractAddress,
        abi,
        functionName: "computeBallotCommitment",
        args: [
          roundIdBig,
          BigInt(sub.submissionId),
          entry.juror.evm,
          entry.scores,
          critiqueEnvelopeHash,
          salt,
        ],
      });

      const commitNonce = await nextNonce(entry.juror.evm);
      const commitDigest = await publicClient.readContract({
        address: contractAddress,
        abi,
        functionName: "digestCommitBallot",
        args: [
          roundIdBig,
          BigInt(sub.submissionId),
          entry.juror.evm,
          commitmentHash,
          critiqueEnvelopeHash,
          commitNonce,
        ],
      });
      const commitSig = signDigest(entry.juror.unified.pqc.secretKey, commitDigest);
      const commitTx = await sendContractCall({
        publicClient,
        walletClient,
        chairEvm: chair.evm,
        contractAddress,
        abi,
        functionName: "commitBallot",
        args: [
          roundIdBig,
          BigInt(sub.submissionId),
          entry.juror.evm,
          commitmentHash,
          critiqueEnvelopeHash,
          commitSig,
        ],
      });
      txLog.push({
        step: `commitBallot:sub${sub.submissionId}:${entry.juror.role}`,
        ...commitTx,
      });
      console.log(
        `   committed sub #${sub.submissionId} by ${entry.juror.role} tx ${commitTx.hash}`
      );

      auditBallots.push({
        submissionId: sub.submissionId,
        jurorAddress: entry.juror.evm,
        jurorQorAddress: entry.juror.cosmos,
        jurorMldsaPubkeyHex: `0x${Buffer.from(entry.juror.unified.pqc.publicKey).toString("hex")}`,
        scores: entry.scores,
        salt,
        critiqueEnvelopeText: envelopeToText(critiqueEnv),
        critiqueEnvelopeHash,
        commitmentHash,
        commitNonce: Number(commitNonce),
        commitMldsaSigHex: commitSig,
        revealNonce: 0,
        revealMldsaSigHex: "0x",
        commitTxHash: commitTx.hash,
        revealTxHash: "",
        _jurorAccount: entry.juror,
      });
    }
  }

  // LIVE ADVERSARIAL PROBE 3: PrematureReveal while still in CommitOpen
  console.log("\n[Probe 3] Testing PrematureReveal against live Diana DocketDesk.sol...");
  {
    const firstBallot = auditBallots[0];
    const jNonce = await nextNonce(firstBallot.jurorAddress);
    const revDigest = await publicClient.readContract({
      address: contractAddress,
      abi,
      functionName: "digestRevealBallot",
      args: [
        roundIdBig,
        BigInt(firstBallot.submissionId),
        firstBallot.jurorAddress,
        firstBallot.scores,
        firstBallot.salt,
        jNonce,
      ],
    });
    const revSig = signDigest(
      firstBallot._jurorAccount.unified.pqc.secretKey,
      revDigest
    );
    let reverted = false;
    let detail = "";
    try {
      await publicClient.simulateContract({
        address: contractAddress,
        abi,
        functionName: "revealBallot",
        args: [
          roundIdBig,
          BigInt(firstBallot.submissionId),
          firstBallot.jurorAddress,
          firstBallot.scores,
          firstBallot.salt,
          revSig,
        ],
        account: chair.evm,
      });
    } catch (err) {
      reverted = true;
      detail = extractRevertSummary(err);
    }
    if (!reverted || !detail.includes("PrematureReveal")) {
      throw new Error(`Expected PrematureReveal on live Diana, got: ${detail}`);
    }
    adversarialProbes.push({
      id: "premature-reveal",
      title: "Premature Ballot Reveal During Commit Phase",
      expectedError: "PrematureReveal",
      reverted,
      observed: detail,
    });
    console.log("   PASS: Reverted with PrematureReveal");
  }

  // 5. Advance phase to RevealOpen
  console.log("\n5. Advancing round to RevealOpen (Phase 2)...");
  const adv2Nonce = await nextNonce(chair.evm);
  const adv2Digest = await publicClient.readContract({
    address: contractAddress,
    abi,
    functionName: "digestAdvancePhase",
    args: [roundIdBig, chair.evm, 2, adv2Nonce],
  });
  const adv2Sig = signDigest(chair.unified.pqc.secretKey, adv2Digest);
  const adv2Tx = await sendContractCall({
    publicClient,
    walletClient,
    chairEvm: chair.evm,
    contractAddress,
    abi,
    functionName: "advancePhase",
    args: [roundIdBig, chair.evm, 2, adv2Sig],
  });
  txLog.push({ step: "advancePhase:RevealOpen", ...adv2Tx });
  console.log(`   RevealOpen tx ${adv2Tx.hash}`);

  // LIVE ADVERSARIAL PROBE 2: RevealMismatch (+1 score inflation)
  console.log("\n[Probe 2] Testing RevealMismatch (+1 score tamper) on live Diana...");
  {
    const b0 = auditBallots[0];
    const tamperedScores = [b0.scores[0] + 1, b0.scores[1], b0.scores[2]];
    const jNonce = await nextNonce(b0.jurorAddress);
    const tamperedDigest = await publicClient.readContract({
      address: contractAddress,
      abi,
      functionName: "digestRevealBallot",
      args: [
        roundIdBig,
        BigInt(b0.submissionId),
        b0.jurorAddress,
        tamperedScores,
        b0.salt,
        jNonce,
      ],
    });
    const tamperedSig = signDigest(
      b0._jurorAccount.unified.pqc.secretKey,
      tamperedDigest
    );
    let reverted = false;
    let detail = "";
    try {
      await publicClient.simulateContract({
        address: contractAddress,
        abi,
        functionName: "revealBallot",
        args: [
          roundIdBig,
          BigInt(b0.submissionId),
          b0.jurorAddress,
          tamperedScores,
          b0.salt,
          tamperedSig,
        ],
        account: chair.evm,
      });
    } catch (err) {
      reverted = true;
      detail = extractRevertSummary(err);
    }
    if (!reverted || !detail.includes("RevealMismatch")) {
      throw new Error(`Expected RevealMismatch on live Diana, got: ${detail}`);
    }
    adversarialProbes.push({
      id: "reveal-mismatch",
      title: "Post-Commit +1 Score Inflation Tamper",
      expectedError: "RevealMismatch",
      reverted,
      observed: detail,
    });
    console.log("   PASS: Reverted with RevealMismatch");
  }

  // 6. Reveal all 6 ballots on live Diana
  console.log("\n6. Revealing all 6 ballots with ML-DSA-87 signatures...");
  for (const b of auditBallots) {
    const revNonce = await nextNonce(b.jurorAddress);
    const revDigest = await publicClient.readContract({
      address: contractAddress,
      abi,
      functionName: "digestRevealBallot",
      args: [
        roundIdBig,
        BigInt(b.submissionId),
        b.jurorAddress,
        b.scores,
        b.salt,
        revNonce,
      ],
    });
    const revSig = signDigest(b._jurorAccount.unified.pqc.secretKey, revDigest);
    const revTx = await sendContractCall({
      publicClient,
      walletClient,
      chairEvm: chair.evm,
      contractAddress,
      abi,
      functionName: "revealBallot",
      args: [
        roundIdBig,
        BigInt(b.submissionId),
        b.jurorAddress,
        b.scores,
        b.salt,
        revSig,
      ],
    });
    b.revealNonce = Number(revNonce);
    b.revealMldsaSigHex = revSig;
    b.revealTxHash = revTx.hash;
    txLog.push({
      step: `revealBallot:sub${b.submissionId}:${b._jurorAccount.role}`,
      ...revTx,
    });
    console.log(
      `   revealed sub #${b.submissionId} by ${b._jurorAccount.role} scores=[${b.scores.join(",")}] tx ${revTx.hash}`
    );
  }

  // LIVE ADVERSARIAL PROBE 1: Compromised classical ECDSA key / forged ML-DSA-87 signature
  console.log("\n[Probe 1] Testing BadPqcSignature (forged ML-DSA-87 sig) on live Diana...");
  {
    const forgedSig = bytesToHex(new Uint8Array(4627).fill(0x42));
    let reverted = false;
    let detail = "";
    try {
      await publicClient.simulateContract({
        address: contractAddress,
        abi,
        functionName: "finalizeTally",
        args: [roundIdBig, chair.evm, forgedSig],
        account: chair.evm,
      });
    } catch (err) {
      reverted = true;
      detail = extractRevertSummary(err);
    }
    if (!reverted || !detail.includes("BadPqcSignature")) {
      throw new Error(`Expected BadPqcSignature on live Diana, got: ${detail}`);
    }
    adversarialProbes.push({
      id: "forged-ecdsa-ballot",
      title: "Leaked Classical ECDSA Key Forged Authority Call",
      expectedError: "BadPqcSignature",
      reverted,
      observed: detail,
    });
    console.log("   PASS: Reverted with BadPqcSignature via 0x0a01");
  }

  // 7. Finalize tally deterministically on chain
  console.log("\n7. Finalizing deterministic tally on live Diana...");
  const finNonce = await nextNonce(chair.evm);
  const finDigest = await publicClient.readContract({
    address: contractAddress,
    abi,
    functionName: "digestFinalizeTally",
    args: [roundIdBig, chair.evm, finNonce],
  });
  const finSig = signDigest(chair.unified.pqc.secretKey, finDigest);
  const finTx = await sendContractCall({
    publicClient,
    walletClient,
    chairEvm: chair.evm,
    contractAddress,
    abi,
    functionName: "finalizeTally",
    args: [roundIdBig, chair.evm, finSig],
  });
  txLog.push({ step: "finalizeTally", ...finTx });

  const finalRound = await publicClient.readContract({
    address: contractAddress,
    abi,
    functionName: "getRound",
    args: [roundIdBig],
  });
  const winnerSubmissionId = Number(finalRound.winnerSubmissionId);
  const winningWeightedTotal = Number(finalRound.winningWeightedTotal);
  console.log(
    `   Tallied! Winner = SUB-0${winnerSubmissionId}, weighted total = ${winningWeightedTotal} (tx ${finTx.hash})`
  );

  // 8. Chair opens Channel 2 identity for winner ONLY and records unseal receipt on chain
  console.log("\n8. Chair unsealing winning submission identity envelope...");
  const winnerSub = auditSubmissions.find(
    (s) => s.submissionId === winnerSubmissionId
  );
  const openedIdentity = JSON.parse(
    decoder.decode(
      open({
        chainId: DIANA_CHAIN_ID,
        purpose: "docket-identity-custody",
        envelope: winnerSub._identityEnvBytes,
        keys: chair.sealKeys,
        aad: winnerSub._identityAad,
      })
    )
  );
  const unsealReceiptHash = keccak256(
    stringToHex(JSON.stringify(openedIdentity))
  );
  const unsealNonce = await nextNonce(chair.evm);
  const unsealDigest = await publicClient.readContract({
    address: contractAddress,
    abi,
    functionName: "digestIdentityUnseal",
    args: [
      roundIdBig,
      BigInt(winnerSubmissionId),
      chair.evm,
      unsealReceiptHash,
      unsealNonce,
    ],
  });
  const unsealSig = signDigest(chair.unified.pqc.secretKey, unsealDigest);
  const unsealTx = await sendContractCall({
    publicClient,
    walletClient,
    chairEvm: chair.evm,
    contractAddress,
    abi,
    functionName: "recordIdentityUnseal",
    args: [
      roundIdBig,
      BigInt(winnerSubmissionId),
      chair.evm,
      unsealReceiptHash,
      unsealSig,
    ],
  });
  winnerSub.unsealReceiptHash = unsealReceiptHash;
  winnerSub.unsealTxHash = unsealTx.hash;
  txLog.push({ step: `recordIdentityUnseal:sub${winnerSubmissionId}`, ...unsealTx });
  console.log(
    `   Unsealed winner identity (${openedIdentity.authorName}, ${openedIdentity.organization}) tx ${unsealTx.hash}`
  );

  // LIVE ADVERSARIAL PROBE 4: Unregistered / unproven classical address checked via 0x0a02
  console.log("\n[Probe 4] Testing NoPqcKey on unregistered classical address via 0x0a02...");
  {
    const unregisteredAddr = "0x000000000000000000000000000000000000dEaD";
    let reverted = false;
    let detail = "";
    try {
      await publicClient.readContract({
        address: contractAddress,
        abi,
        functionName: "requireProvenPqcKey",
        args: [unregisteredAddr],
      });
    } catch (err) {
      reverted = true;
      detail = extractRevertSummary(err);
    }
    if (!reverted || !detail.includes("NoPqcKey")) {
      throw new Error(`Expected NoPqcKey on live Diana, got: ${detail}`);
    }
    adversarialProbes.push({
      id: "unproven-juror-key",
      title: "Classical Address Without Registered PoP ML-DSA-87 Key",
      expectedError: "NoPqcKey",
      reverted,
      observed: detail,
    });
    console.log("   PASS: Reverted with NoPqcKey via 0x0a02");
  }

  // LIVE ADVERSARIAL PROBE 5: QoreSeal tampered AAD / outsider decryption refusal
  console.log("\n[Probe 5] Testing QoreSeal tampered AAD refusal...");
  {
    const envBytes = envelopeFromText(auditSubmissions[0].dossierEnvelopeText);
    let refused = false;
    let code = "";
    try {
      open({
        chainId: DIANA_CHAIN_ID,
        purpose: "docket-blind-dossier",
        envelope: envBytes,
        keys: juror1.sealKeys,
        aad: buildAad(roundId + 99, 1, "dossier"),
      });
    } catch (err) {
      refused = true;
      code = err?.code || err?.message || "DECRYPTION_FAILED";
    }
    if (!refused) {
      throw new Error("Expected QoreSeal DECRYPTION_FAILED on tampered AAD");
    }
    adversarialProbes.push({
      id: "tampered-qoreseal-aad",
      title: "Cross-Round QoreSeal Envelope Replay (Tampered AAD)",
      expectedError: "DECRYPTION_FAILED",
      reverted: refused,
      observed: String(code),
    });
    console.log(`   PASS: Refused with ${code}`);
  }

  // Build clean public AuditBundle (zero secret keys!)
  const bundle = {
    version: "docket-audit-v1",
    network: DIANA_CHAIN_ID,
    evmChainId: DIANA_EVM_CHAIN_ID,
    contractAddress,
    roundId,
    title,
    rubricAxes,
    rubricWeights,
    chairAddress: chair.evm,
    auditorAddress: auditor.evm,
    jurorAddresses,
    submissions: auditSubmissions.map((s) => ({
      submissionId: s.submissionId,
      label: s.label,
      applicantAddress: s.applicantAddress,
      dossierEnvelopeText: s.dossierEnvelopeText,
      identityEnvelopeText: s.identityEnvelopeText,
      dossierHash: s.dossierHash,
      identityHash: s.identityHash,
      dossierBytesLen: s.dossierBytesLen,
      identityBytesLen: s.identityBytesLen,
      submitTxHash: s.submitTxHash,
      ...(s.unsealReceiptHash ? { unsealReceiptHash: s.unsealReceiptHash } : {}),
      ...(s.unsealTxHash ? { unsealTxHash: s.unsealTxHash } : {}),
    })),
    ballots: auditBallots.map((b) => ({
      submissionId: b.submissionId,
      jurorAddress: b.jurorAddress,
      jurorQorAddress: b.jurorQorAddress,
      jurorMldsaPubkeyHex: b.jurorMldsaPubkeyHex,
      scores: b.scores,
      salt: b.salt,
      critiqueEnvelopeText: b.critiqueEnvelopeText,
      critiqueEnvelopeHash: b.critiqueEnvelopeHash,
      commitmentHash: b.commitmentHash,
      commitNonce: b.commitNonce,
      commitMldsaSigHex: b.commitMldsaSigHex,
      revealNonce: b.revealNonce,
      revealMldsaSigHex: b.revealMldsaSigHex,
      commitTxHash: b.commitTxHash,
      revealTxHash: b.revealTxHash,
    })),
    winnerSubmissionId,
    winningWeightedTotal,
    unsealedWinnerIdentity: openedIdentity,
    txLog,
    adversarialProbes,
    exportedAt: new Date().toISOString(),
  };

  fs.mkdirSync(path.dirname(PROOF_BUNDLE_PATH), { recursive: true });
  fs.writeFileSync(PROOF_BUNDLE_PATH, JSON.stringify(bundle, null, 2));

  // Write typed src/lib/evidence.ts for the Next.js app
  const evidenceTs = `import type { Address } from "viem";

export const DIANA_DEPLOYMENT = ${JSON.stringify(manifest, null, 2)} as const;

export const DOCKET_DESK_ADDRESS: Address = ${JSON.stringify(contractAddress)};

export const RECORDED_PROOF_SUMMARY = ${JSON.stringify(
    {
      roundId,
      title,
      winnerSubmissionId,
      winningWeightedTotal,
      unsealedWinnerIdentity: openedIdentity,
      txLog,
      adversarialProbes,
      exportedAt: bundle.exportedAt,
    },
    null,
    2
  )} as const;
`;
  fs.writeFileSync(EVIDENCE_TS_PATH, evidenceTs);

  // Write docs/EVIDENCE.md (zero em dashes)
  const txRows = txLog
    .map(
      (t) =>
        `| \`${t.step}\` | ${t.blockNumber} | [\`${t.hash.slice(0, 12)}...${t.hash.slice(-8)}\`](${DIANA_EXPLORER}/tx/${t.hash}) |`
    )
    .join("\n");

  const probeRows = adversarialProbes
    .map(
      (p) =>
        `| \`${p.id}\` | ${p.title} | \`${p.expectedError}\` | PASS |`
    )
    .join("\n");

  const participantRows = Object.values(manifest.participants)
    .map(
      (p) =>
        `| ${p.role} | \`${p.cosmos}\` | \`${p.evm}\` | ML-DSA-87 (PoP) + ML-KEM-1024 |`
    )
    .join("\n");

  const evidenceMd = `# Docket Live Verification Evidence (QoreChain Diana)

Every contract call, key registration, QoreSeal envelope hash, ML-DSA-87 ballot signature, and adversarial refusal listed below was executed live on **QoreChain Diana** (\`qorechain-diana\`, EVM chain ID \`9800\`).

## Deployed Contract and Precompiles

- **Contract:** \`DocketDesk\` at [\`${contractAddress}\`](${DIANA_EXPLORER}/address/${contractAddress})
- **Deploy Transaction:** [\`${manifest.contract.deployTxHash}\`](${DIANA_EXPLORER}/tx/${manifest.contract.deployTxHash}) (block ${manifest.contract.deployBlockNumber})
- **Target-Scoped EVM Window Transaction:** \`${manifest.contract.scopedWindowTxHash}\`
- **ML-DSA-87 Verify Precompile:** \`0x0000000000000000000000000000000000000a01\`
- **PQC Key Status Precompile (4-tuple with \`possessionProven\`):** \`0x0000000000000000000000000000000000000a02\`

## Registered Diana Evaluation Identities (ML-DSA-87 PoP + ML-KEM-1024)

| Role | Cosmos Address (\`qor1...\`) | EVM Address (\`0x...\`) | On-Chain Keys |
| :--- | :--- | :--- | :--- |
${participantRows}

## Live End-to-End Round #${roundId} Transactions

- **Round Title:** ${title}
- **Deterministic On-Chain Winner:** Submission #${winnerSubmissionId} (${openedIdentity.authorName}, ${openedIdentity.organization})
- **Winning Weighted Total:** ${winningWeightedTotal} (across 3 jurors, rubric weights 40 / 35 / 25)
- **Full Machine-Verifiable Audit Bundle:** \`public/proof-bundle.json\`

| Step | Diana Block | Transaction |
| :--- | :--- | :--- |
${txRows}

## Live Adversarial Refusal Checks

| Probe ID | Attack Simulated | Expected Refusal | Result |
| :--- | :--- | :--- | :--- |
${probeRows}

## Independent Reproduction (Zero \`.env\` Required)

\`\`\`bash
pnpm install
pnpm verify
\`\`\`
`;
  fs.writeFileSync(EVIDENCE_MD_PATH, evidenceMd);

  console.log(`\nWrote:`);
  console.log(`  - ${PROOF_BUNDLE_PATH}`);
  console.log(`  - ${EVIDENCE_TS_PATH}`);
  console.log(`  - ${EVIDENCE_MD_PATH}`);
}

main().catch((err) => {
  console.error("\nLive proof failed:", err);
  process.exit(1);
});

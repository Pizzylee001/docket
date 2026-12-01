import fs from "node:fs";
import path from "node:path";
import {
  createPublicClient,
  defineChain,
  encodeAbiParameters,
  hexToBytes,
  http,
  keccak256,
  parseAbiParameters,
} from "viem";
import { mldsa87 } from "@qorechain/pqc";
import { envelopeFromText } from "@qorechain/qoreseal";

const DIANA_CHAIN_ID = "qorechain-diana";
const DIANA_EVM_CHAIN_ID = 9800;
const DIANA_REST = "https://api-testnet.qore.host";
const DIANA_EVM_RPC = "https://evm-testnet.qore.host";
const PQC_KEY_STATUS_PRECOMPILE = "0x0000000000000000000000000000000000000a02";

const DEPLOYMENT_PATH = path.resolve("docs/deployment.json");
const PROOF_BUNDLE_PATH = path.resolve("public/proof-bundle.json");
const ARTIFACT_PATH = path.resolve(
  "artifacts/contracts/DocketDesk.sol/DocketDesk.json"
);

const dianaChain = defineChain({
  id: DIANA_EVM_CHAIN_ID,
  name: "QoreChain Diana Testnet",
  nativeCurrency: { name: "Test QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: [DIANA_EVM_RPC] } },
  testnet: true,
});

const PQC_KEY_STATUS_ABI = [
  {
    type: "function",
    name: "pqcKeyStatus",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [
      { name: "registered", type: "bool" },
      { name: "algorithmId", type: "uint8" },
      { name: "pubkey", type: "bytes" },
      { name: "possessionProven", type: "bool" },
    ],
  },
];

const MINIMAL_DOCKET_ABI = [
  {
    type: "function",
    name: "getRound",
    stateMutability: "view",
    inputs: [{ name: "roundId", type: "uint256" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "id", type: "uint256" },
          { name: "chair", type: "address" },
          { name: "auditor", type: "address" },
          { name: "title", type: "string" },
          { name: "rubricAxes", type: "string[3]" },
          { name: "rubricWeights", type: "uint8[3]" },
          { name: "phase", type: "uint8" },
          { name: "submissionCount", type: "uint256" },
          { name: "winnerSubmissionId", type: "uint256" },
          { name: "winningWeightedTotal", type: "uint256" },
          { name: "createdAt", type: "uint64" },
          { name: "talliedAt", type: "uint64" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "getSubmission",
    stateMutability: "view",
    inputs: [
      { name: "roundId", type: "uint256" },
      { name: "submissionId", type: "uint256" },
    ],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "id", type: "uint256" },
          { name: "applicant", type: "address" },
          { name: "dossierHash", type: "bytes32" },
          { name: "identityHash", type: "bytes32" },
          { name: "dossierBytesLen", type: "uint32" },
          { name: "identityBytesLen", type: "uint32" },
          { name: "label", type: "string" },
          { name: "revealedCount", type: "uint256" },
          { name: "weightedScoreSum", type: "uint256" },
          { name: "identityUnsealed", type: "bool" },
          { name: "unsealReceiptHash", type: "bytes32" },
          { name: "submittedAt", type: "uint64" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "getBallot",
    stateMutability: "view",
    inputs: [
      { name: "roundId", type: "uint256" },
      { name: "submissionId", type: "uint256" },
      { name: "juror", type: "address" },
    ],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "commitmentHash", type: "bytes32" },
          { name: "critiqueEnvelopeHash", type: "bytes32" },
          { name: "committed", type: "bool" },
          { name: "revealed", type: "bool" },
          { name: "scores", type: "uint8[3]" },
          { name: "weightedScore", type: "uint256" },
        ],
      },
    ],
  },
];

function computeBallotCommitment(p) {
  return keccak256(
    encodeAbiParameters(
      parseAbiParameters(
        "string, uint256, address, uint256, uint256, address, uint8, uint8, uint8, bytes32, bytes32"
      ),
      [
        "docket-v1:ballot",
        BigInt(p.evmChainId),
        p.contractAddress,
        BigInt(p.roundId),
        BigInt(p.submissionId),
        p.jurorAddress,
        p.scores[0],
        p.scores[1],
        p.scores[2],
        p.critiqueEnvelopeHash,
        p.salt,
      ]
    )
  );
}

function digestCommitBallot(p) {
  return keccak256(
    encodeAbiParameters(
      parseAbiParameters(
        "string, uint256, address, uint256, uint256, address, bytes32, bytes32, uint256"
      ),
      [
        "docket-v1:commitBallot",
        BigInt(p.evmChainId),
        p.contractAddress,
        BigInt(p.roundId),
        BigInt(p.submissionId),
        p.jurorAddress,
        p.commitmentHash,
        p.critiqueEnvelopeHash,
        BigInt(p.commitNonce),
      ]
    )
  );
}

function digestRevealBallot(p) {
  return keccak256(
    encodeAbiParameters(
      parseAbiParameters(
        "string, uint256, address, uint256, uint256, address, uint8, uint8, uint8, bytes32, uint256"
      ),
      [
        "docket-v1:revealBallot",
        BigInt(p.evmChainId),
        p.contractAddress,
        BigInt(p.roundId),
        BigInt(p.submissionId),
        p.jurorAddress,
        p.scores[0],
        p.scores[1],
        p.scores[2],
        p.salt,
        BigInt(p.revealNonce),
      ]
    )
  );
}

async function main() {
  let failures = 0;
  const check = (label, ok, detail = "") => {
    const status = ok ? "PASS" : "FAIL";
    console.log(`[${status}] ${label}${detail ? ` (${detail})` : ""}`);
    if (!ok) failures++;
  };

  if (!fs.existsSync(DEPLOYMENT_PATH) || !fs.existsSync(PROOF_BUNDLE_PATH)) {
    console.error(
      "Missing docs/deployment.json or public/proof-bundle.json. Run deploy:diana and live-proof first."
    );
    process.exit(1);
  }

  const manifest = JSON.parse(fs.readFileSync(DEPLOYMENT_PATH, "utf8"));
  const bundle = JSON.parse(fs.readFileSync(PROOF_BUNDLE_PATH, "utf8"));
  const abi = fs.existsSync(ARTIFACT_PATH)
    ? JSON.parse(fs.readFileSync(ARTIFACT_PATH, "utf8")).abi
    : MINIMAL_DOCKET_ABI;

  const publicClient = createPublicClient({
    chain: dianaChain,
    transport: http(DIANA_EVM_RPC),
  });

  console.log(`Docket Zero-Trust Verifier (QoreChain Diana / EVM ${DIANA_EVM_CHAIN_ID})`);
  console.log(`Contract: ${bundle.contractAddress} | Round #${bundle.roundId}\n`);

  // 1. Live EVM chain ID + contract bytecode check
  const chainId = await publicClient.getChainId();
  check("Diana EVM chain ID == 9800", chainId === DIANA_EVM_CHAIN_ID, `got ${chainId}`);

  const code = await publicClient.getCode({ address: bundle.contractAddress });
  check(
    "DocketDesk bytecode deployed on Diana",
    Boolean(code && code.length > 200),
    `${code ? (code.length - 2) / 2 : 0} bytes`
  );

  // 2. Verify all 7 participants on live 0x0a02 (4-tuple possessionProven) AND Diana KEM registry
  for (const [role, p] of Object.entries(manifest.participants)) {
    const [registered, algoId, pubkey, pop] = await publicClient.readContract({
      address: PQC_KEY_STATUS_PRECOMPILE,
      abi: PQC_KEY_STATUS_ABI,
      functionName: "pqcKeyStatus",
      args: [p.evm],
    });
    const pkBytes = (pubkey.length - 2) / 2;
    check(
      `0x0a02 pqcKeyStatus(${role})`,
      registered && algoId === 1 && pop && pkBytes === 2592,
      `algo=${algoId}, ${pkBytes}B, pop=${pop}`
    );

    const kemRes = await fetch(`${DIANA_REST}/qorechain/pqc/v1/kem/${p.cosmos}`);
    const kemJson = await kemRes.json();
    check(
      `REST /kem/${role} ML-KEM-1024 registered`,
      Boolean(kemJson?.found && kemJson?.key?.algorithm_id === 2),
      kemJson?.key?.algorithm_name || "missing"
    );
  }

  // 3. Compare live on-chain round state against bundle
  const onChainRound = await publicClient.readContract({
    address: bundle.contractAddress,
    abi,
    functionName: "getRound",
    args: [BigInt(bundle.roundId)],
  });
  check(
    "On-chain round tallied (phase == 3)",
    Number(onChainRound.phase) === 3,
    `phase=${onChainRound.phase}`
  );
  check(
    "On-chain winner matches bundle",
    Number(onChainRound.winnerSubmissionId) === bundle.winnerSubmissionId &&
      Number(onChainRound.winningWeightedTotal) === bundle.winningWeightedTotal,
    `winner=#${onChainRound.winnerSubmissionId}, total=${onChainRound.winningWeightedTotal}`
  );

  // 4. Verify every submission's QoreSeal envelopes match on-chain hashes
  for (const sub of bundle.submissions) {
    const onChainSub = await publicClient.readContract({
      address: bundle.contractAddress,
      abi,
      functionName: "getSubmission",
      args: [BigInt(bundle.roundId), BigInt(sub.submissionId)],
    });
    const dossierBytes = envelopeFromText(sub.dossierEnvelopeText);
    const identityBytes = envelopeFromText(sub.identityEnvelopeText);
    const dossierHash = keccak256(dossierBytes);
    const identityHash = keccak256(identityBytes);

    check(
      `Submission #${sub.submissionId} Channel 1 QoreSeal hash matches Diana`,
      dossierHash.toLowerCase() === onChainSub.dossierHash.toLowerCase() &&
        dossierBytes.length === Number(onChainSub.dossierBytesLen),
      `${dossierBytes.length}B`
    );
    check(
      `Submission #${sub.submissionId} Channel 2 QoreSeal hash matches Diana`,
      identityHash.toLowerCase() === onChainSub.identityHash.toLowerCase() &&
        identityBytes.length === Number(onChainSub.identityBytesLen),
      `${identityBytes.length}B`
    );
    if (sub.submissionId === bundle.winnerSubmissionId) {
      check(
        `Winner #${sub.submissionId} identity unseal receipt anchored on Diana`,
        Boolean(
          onChainSub.identityUnsealed &&
            onChainSub.unsealReceiptHash.toLowerCase() ===
              String(sub.unsealReceiptHash).toLowerCase()
        ),
        onChainSub.unsealReceiptHash.slice(0, 14) + "..."
      );
    }
  }

  // 5. Recompute every ballot commitment, ML-DSA-87 commit+reveal signatures, and deterministic tally
  const totals = {};
  for (const b of bundle.ballots) {
    const onChainBallot = await publicClient.readContract({
      address: bundle.contractAddress,
      abi,
      functionName: "getBallot",
      args: [BigInt(bundle.roundId), BigInt(b.submissionId), b.jurorAddress],
    });
    const critiqueBytes = envelopeFromText(b.critiqueEnvelopeText);
    const critiqueHash = keccak256(critiqueBytes);
    const computedCommit = computeBallotCommitment({
      evmChainId: bundle.evmChainId,
      contractAddress: bundle.contractAddress,
      roundId: bundle.roundId,
      submissionId: b.submissionId,
      jurorAddress: b.jurorAddress,
      scores: b.scores,
      critiqueEnvelopeHash: critiqueHash,
      salt: b.salt,
    });

    const commitDigest = digestCommitBallot({
      evmChainId: bundle.evmChainId,
      contractAddress: bundle.contractAddress,
      roundId: bundle.roundId,
      submissionId: b.submissionId,
      jurorAddress: b.jurorAddress,
      commitmentHash: computedCommit,
      critiqueEnvelopeHash: critiqueHash,
      commitNonce: b.commitNonce,
    });
    const revealDigest = digestRevealBallot({
      evmChainId: bundle.evmChainId,
      contractAddress: bundle.contractAddress,
      roundId: bundle.roundId,
      submissionId: b.submissionId,
      jurorAddress: b.jurorAddress,
      scores: b.scores,
      salt: b.salt,
      revealNonce: b.revealNonce,
    });

    const pkBytes = hexToBytes(b.jurorMldsaPubkeyHex);
    const commitSigValid = mldsa87.verify(
      pkBytes,
      hexToBytes(commitDigest),
      hexToBytes(b.commitMldsaSigHex)
    );
    const revealSigValid = mldsa87.verify(
      pkBytes,
      hexToBytes(revealDigest),
      hexToBytes(b.revealMldsaSigHex)
    );

    const weighted =
      b.scores[0] * bundle.rubricWeights[0] +
      b.scores[1] * bundle.rubricWeights[1] +
      b.scores[2] * bundle.rubricWeights[2];
    totals[b.submissionId] = (totals[b.submissionId] || 0) + weighted;

    check(
      `Ballot sub#${b.submissionId} juror ${b.jurorAddress.slice(0, 8)} commit + ML-DSA-87 sigs + chain state`,
      computedCommit.toLowerCase() === onChainBallot.commitmentHash.toLowerCase() &&
        commitSigValid &&
        revealSigValid &&
        Number(onChainBallot.weightedScore) === weighted,
      `weighted=${weighted}`
    );
  }

  let recomputedWinner = 0;
  let recomputedBest = -1;
  for (const [subIdStr, total] of Object.entries(totals)) {
    if (total > recomputedBest) {
      recomputedBest = total;
      recomputedWinner = Number(subIdStr);
    }
  }
  check(
    "Independent deterministic tally matches on-chain winner",
    recomputedWinner === bundle.winnerSubmissionId &&
      recomputedBest === bundle.winningWeightedTotal,
    `winner=#${recomputedWinner}, total=${recomputedBest}`
  );

  // 6. Confirm all 5 adversarial probes are recorded and passed
  check(
    "All 5 live adversarial refusal probes recorded and passed",
    Array.isArray(bundle.adversarialProbes) &&
      bundle.adversarialProbes.length === 5 &&
      bundle.adversarialProbes.every((p) => p.reverted === true),
    `${bundle.adversarialProbes?.length || 0}/5`
  );

  console.log(`\nVerification finished with ${failures} failure(s).`);
  if (failures > 0) process.exit(1);
}

main().catch((err) => {
  console.error("\nVerification error:", err);
  process.exit(1);
});

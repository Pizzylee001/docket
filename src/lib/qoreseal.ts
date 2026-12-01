import {
  envelopeFromText,
  envelopeToText,
  generateSealKeys,
  open,
  recipientOf,
  seal,
  sealKeysFromSeed,
  signRecipientCard,
  verifyRecipientCard,
  type RecipientCard,
  type SealKeyPair,
  type SealRecipient,
} from "@qorechain/qoreseal";
import { mldsa87 } from "@qorechain/pqc";
import { bytesToHex, hexToBytes, keccak256, type Address, type Hex } from "viem";
import {
  computeBallotCommitmentLocal,
  DIANA_CHAIN_ID_COSMOS,
  DIANA_EVM_CHAIN_ID,
  digestCommitBallotLocal,
  digestRevealBallotLocal,
} from "./chain";

export interface DossierPayload {
  title: string;
  summary: string;
  methodology: string;
  budgetOrScope: string;
}

export interface IdentityPayload {
  authorName: string;
  organization: string;
  contactOrHandle: string;
  applicantQorAddress: string;
}

export interface DualEnvelopeResult {
  dossierEnvelopeText: string;
  identityEnvelopeText: string;
  dossierBytesLen: number;
  identityBytesLen: number;
  dossierHash: Hex;
  identityHash: Hex;
  dossierAad: string;
  identityAad: string;
}

export interface AuditBallotRecord {
  submissionId: number;
  jurorAddress: Address;
  jurorQorAddress: string;
  jurorMldsaPubkeyHex: Hex;
  scores: [number, number, number];
  salt: Hex;
  critiqueEnvelopeText: string;
  critiqueEnvelopeHash: Hex;
  commitmentHash: Hex;
  commitNonce: number;
  commitMldsaSigHex: Hex;
  revealNonce: number;
  revealMldsaSigHex: Hex;
  commitTxHash?: string;
  revealTxHash?: string;
}

export interface AuditSubmissionRecord {
  submissionId: number;
  label: string;
  applicantAddress: Address;
  dossierEnvelopeText: string;
  identityEnvelopeText: string;
  dossierHash: Hex;
  identityHash: Hex;
  dossierBytesLen: number;
  identityBytesLen: number;
  submitTxHash?: string;
  unsealReceiptHash?: Hex;
  unsealTxHash?: string;
}

export interface AuditBundle {
  version: "docket-audit-v1";
  network: string;
  evmChainId: number;
  contractAddress: Address;
  roundId: number;
  title: string;
  rubricAxes: [string, string, string];
  rubricWeights: [number, number, number];
  chairAddress: Address;
  auditorAddress: Address;
  jurorAddresses: Address[];
  submissions: AuditSubmissionRecord[];
  ballots: AuditBallotRecord[];
  winnerSubmissionId: number;
  winningWeightedTotal: number;
  exportedAt: string;
}

export interface VerificationCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface AuditVerificationReport {
  valid: boolean;
  checks: VerificationCheck[];
  recomputedTotals: Record<number, number>;
  recomputedWinnerId: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function buildEnvelopeAad(
  roundId: number | bigint,
  submissionId: number | bigint,
  kind: "dossier" | "identity" | "critique"
): Uint8Array {
  return encoder.encode(`docket-v1|${DIANA_CHAIN_ID_COSMOS}|round:${roundId}|sub:${submissionId}|${kind}`);
}

export function sealDualSubmission(params: {
  roundId: number | bigint;
  submissionId: number | bigint;
  dossier: DossierPayload;
  identity: IdentityPayload;
  jurorRecipients: SealRecipient[];
  custodyRecipients: SealRecipient[];
}): DualEnvelopeResult {
  const dossierAadBytes = buildEnvelopeAad(params.roundId, params.submissionId, "dossier");
  const identityAadBytes = buildEnvelopeAad(params.roundId, params.submissionId, "identity");

  const dossierEnvelope = seal({
    chainId: DIANA_CHAIN_ID_COSMOS,
    purpose: "docket-blind-dossier",
    recipients: params.jurorRecipients,
    plaintext: encoder.encode(JSON.stringify(params.dossier)),
    aad: dossierAadBytes,
    mode: "hybrid",
    anonymous: true,
  });

  const identityEnvelope = seal({
    chainId: DIANA_CHAIN_ID_COSMOS,
    purpose: "docket-identity-custody",
    recipients: params.custodyRecipients,
    plaintext: encoder.encode(JSON.stringify(params.identity)),
    aad: identityAadBytes,
    mode: "hybrid",
    anonymous: false,
  });

  return {
    dossierEnvelopeText: envelopeToText(dossierEnvelope),
    identityEnvelopeText: envelopeToText(identityEnvelope),
    dossierBytesLen: dossierEnvelope.length,
    identityBytesLen: identityEnvelope.length,
    dossierHash: keccak256(dossierEnvelope),
    identityHash: keccak256(identityEnvelope),
    dossierAad: decoder.decode(dossierAadBytes),
    identityAad: decoder.decode(identityAadBytes),
  };
}

export function openDossierEnvelope(params: {
  roundId: number | bigint;
  submissionId: number | bigint;
  envelopeText: string;
  keys: SealKeyPair;
}): DossierPayload {
  const envelope = envelopeFromText(params.envelopeText);
  const aad = buildEnvelopeAad(params.roundId, params.submissionId, "dossier");
  const plaintext = open({
    chainId: DIANA_CHAIN_ID_COSMOS,
    purpose: "docket-blind-dossier",
    envelope,
    keys: params.keys,
    aad,
  });
  return JSON.parse(decoder.decode(plaintext)) as DossierPayload;
}

export function openIdentityEnvelope(params: {
  roundId: number | bigint;
  submissionId: number | bigint;
  envelopeText: string;
  keys: SealKeyPair;
}): IdentityPayload {
  const envelope = envelopeFromText(params.envelopeText);
  const aad = buildEnvelopeAad(params.roundId, params.submissionId, "identity");
  const plaintext = open({
    chainId: DIANA_CHAIN_ID_COSMOS,
    purpose: "docket-identity-custody",
    envelope,
    keys: params.keys,
    aad,
  });
  return JSON.parse(decoder.decode(plaintext)) as IdentityPayload;
}

export function sealCritiqueEnvelope(params: {
  roundId: number | bigint;
  submissionId: number | bigint;
  critiqueText: string;
  recipients: SealRecipient[];
}): { envelopeText: string; envelopeHash: Hex; byteLength: number } {
  const aad = buildEnvelopeAad(params.roundId, params.submissionId, "critique");
  const envelope = seal({
    chainId: DIANA_CHAIN_ID_COSMOS,
    purpose: "docket-juror-critique",
    recipients: params.recipients,
    plaintext: encoder.encode(params.critiqueText),
    aad,
    mode: "hybrid",
    anonymous: false,
  });
  return {
    envelopeText: envelopeToText(envelope),
    envelopeHash: keccak256(envelope),
    byteLength: envelope.length,
  };
}

export function openCritiqueEnvelope(params: {
  roundId: number | bigint;
  submissionId: number | bigint;
  envelopeText: string;
  keys: SealKeyPair;
}): string {
  const envelope = envelopeFromText(params.envelopeText);
  const aad = buildEnvelopeAad(params.roundId, params.submissionId, "critique");
  const plaintext = open({
    chainId: DIANA_CHAIN_ID_COSMOS,
    purpose: "docket-juror-critique",
    envelope,
    keys: params.keys,
    aad,
  });
  return decoder.decode(plaintext);
}

export function signDigestMldsa87(secretKey: Uint8Array, digest: Hex): Hex {
  const sig = mldsa87.sign(secretKey, hexToBytes(digest));
  return bytesToHex(sig);
}

export function verifyDigestMldsa87(publicKeyHex: Hex, digest: Hex, signatureHex: Hex): boolean {
  try {
    return mldsa87.verify(hexToBytes(publicKeyHex), hexToBytes(digest), hexToBytes(signatureHex));
  } catch {
    return false;
  }
}

export function verifyAuditBundle(bundle: AuditBundle): AuditVerificationReport {
  const checks: VerificationCheck[] = [];
  const weightSum =
    bundle.rubricWeights[0] + bundle.rubricWeights[1] + bundle.rubricWeights[2];

  checks.push({
    id: "rubric-weights",
    label: "Rubric weights total 100",
    passed: weightSum === 100,
    detail: `Weights [${bundle.rubricWeights.join(", ")}] sum to ${weightSum}.`,
  });

  // 1. Verify every submission's QoreSeal envelopes hash byte-for-byte to on-chain commitments
  for (const sub of bundle.submissions) {
    let dossierOk = false;
    let identityOk = false;
    try {
      const dBytes = envelopeFromText(sub.dossierEnvelopeText);
      const iBytes = envelopeFromText(sub.identityEnvelopeText);
      dossierOk = keccak256(dBytes) === sub.dossierHash && dBytes.length === sub.dossierBytesLen;
      identityOk = keccak256(iBytes) === sub.identityHash && iBytes.length === sub.identityBytesLen;
    } catch {
      dossierOk = false;
      identityOk = false;
    }
    checks.push({
      id: `submission-${sub.submissionId}-envelopes`,
      label: `Submission #${sub.submissionId} dual-envelope hashes`,
      passed: dossierOk && identityOk,
      detail:
        dossierOk && identityOk
          ? `Dossier (${sub.dossierBytesLen} B) and Identity (${sub.identityBytesLen} B) envelopes match keccak256 commitments.`
          : `Envelope bytes failed hash or length match for submission #${sub.submissionId}.`,
    });
  }

  // 2. Verify every ballot's commitment hash, critique envelope hash, and ML-DSA-87 signatures
  const totals: Record<number, number> = {};
  for (const sub of bundle.submissions) {
    totals[sub.submissionId] = 0;
  }

  for (let i = 0; i < bundle.ballots.length; i++) {
    const b = bundle.ballots[i];
    const chainId = BigInt(bundle.evmChainId || DIANA_EVM_CHAIN_ID);
    const roundId = BigInt(bundle.roundId);
    const subId = BigInt(b.submissionId);

    let critiqueOk = false;
    try {
      const cBytes = envelopeFromText(b.critiqueEnvelopeText);
      critiqueOk = keccak256(cBytes) === b.critiqueEnvelopeHash;
    } catch {
      critiqueOk = false;
    }

    const expectedCommit = computeBallotCommitmentLocal({
      chainId,
      contractAddress: bundle.contractAddress,
      roundId,
      submissionId: subId,
      juror: b.jurorAddress,
      scores: b.scores,
      critiqueEnvelopeHash: b.critiqueEnvelopeHash,
      salt: b.salt,
    });
    const commitHashOk = expectedCommit === b.commitmentHash;

    const commitDigest = digestCommitBallotLocal({
      chainId,
      contractAddress: bundle.contractAddress,
      roundId,
      submissionId: subId,
      juror: b.jurorAddress,
      commitmentHash: b.commitmentHash,
      critiqueEnvelopeHash: b.critiqueEnvelopeHash,
      nonce: BigInt(b.commitNonce),
    });
    const commitSigOk = verifyDigestMldsa87(
      b.jurorMldsaPubkeyHex,
      commitDigest,
      b.commitMldsaSigHex
    );

    const revealDigest = digestRevealBallotLocal({
      chainId,
      contractAddress: bundle.contractAddress,
      roundId,
      submissionId: subId,
      juror: b.jurorAddress,
      scores: b.scores,
      salt: b.salt,
      nonce: BigInt(b.revealNonce),
    });
    const revealSigOk = verifyDigestMldsa87(
      b.jurorMldsaPubkeyHex,
      revealDigest,
      b.revealMldsaSigHex
    );

    const passed = critiqueOk && commitHashOk && commitSigOk && revealSigOk;
    checks.push({
      id: `ballot-${i + 1}`,
      label: `Ballot Sub #${b.submissionId} by ${b.jurorAddress.slice(0, 8)}…`,
      passed,
      detail: passed
        ? `Commitment matched, critique hash verified, ML-DSA-87 commit & reveal signatures valid (scores ${b.scores.join("/")}).`
        : `Failed check: critique=${critiqueOk}, commitHash=${commitHashOk}, commitSig=${commitSigOk}, revealSig=${revealSigOk}.`,
    });

    const weighted =
      b.scores[0] * bundle.rubricWeights[0] +
      b.scores[1] * bundle.rubricWeights[1] +
      b.scores[2] * bundle.rubricWeights[2];
    totals[b.submissionId] = (totals[b.submissionId] ?? 0) + weighted;
  }

  // 3. Recompute deterministic winner
  let bestId = 0;
  let bestTotal = -1;
  for (const sub of bundle.submissions) {
    const score = totals[sub.submissionId] ?? 0;
    if (bestId === 0 || score > bestTotal) {
      bestId = sub.submissionId;
      bestTotal = score;
    }
  }

  const tallyOk =
    bestId === bundle.winnerSubmissionId && bestTotal === bundle.winningWeightedTotal;
  checks.push({
    id: "deterministic-tally",
    label: "Deterministic weighted tally matches claimed winner",
    passed: tallyOk,
    detail: tallyOk
      ? `Winner Submission #${bestId} confirmed at ${(bestTotal / 100).toFixed(2)} weighted points (${bestTotal} bps).`
      : `Mismatch: recomputed winner #${bestId} (${bestTotal}) vs bundle #${bundle.winnerSubmissionId} (${bundle.winningWeightedTotal}).`,
  });

  return {
    valid: checks.every((c) => c.passed),
    checks,
    recomputedTotals: totals,
    recomputedWinnerId: bestId,
  };
}

export {
  generateSealKeys,
  recipientOf,
  sealKeysFromSeed,
  signRecipientCard,
  verifyRecipientCard,
  type RecipientCard,
  type SealKeyPair,
  type SealRecipient,
};

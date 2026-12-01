import type { Address, Hex } from "viem";
import type {
  AuditBallotRecord,
  AuditBundle,
  DossierPayload,
  IdentityPayload,
} from "./qoreseal";

export const STORAGE_KEY = "docket:workbench:v1";

export interface LocalParticipantKey {
  role: string;
  label: string;
  evmAddress: Address;
  qorAddress: string;
  mldsaPublicKeyHex: Hex;
  mldsaSecretKeyHex: Hex;
  sealSeedHex: Hex;
  mlkemPublicKeyHex: Hex;
  x25519PublicKeyHex: Hex;
  possessionProvenOnChain: boolean;
}

export interface LocalSubmissionRecord {
  submissionId: number;
  label: string;
  applicantAddress: Address;
  dossierEnvelopeText: string;
  identityEnvelopeText: string;
  dossierHash: Hex;
  identityHash: Hex;
  dossierBytesLen: number;
  identityBytesLen: number;
  dossierAad: string;
  identityAad: string;
  submittedAt: string;
  unsealedIdentity?: IdentityPayload;
  unsealReceiptHash?: Hex;
}

export interface LocalRoundRecord {
  id: string;
  numericRoundId: number;
  source: "local-sandbox";
  title: string;
  rubricAxes: [string, string, string];
  rubricWeights: [number, number, number];
  phase: 0 | 1 | 2 | 3;
  chair: LocalParticipantKey;
  auditor: LocalParticipantKey;
  jurors: LocalParticipantKey[];
  submissions: LocalSubmissionRecord[];
  ballots: AuditBallotRecord[];
  winnerSubmissionId: number;
  winningWeightedTotal: number;
  createdAt: string;
  talliedAt?: string;
}

export interface WorkbenchStorageState {
  version: 1;
  rounds: LocalRoundRecord[];
}

const DEFAULT_STATE: WorkbenchStorageState = {
  version: 1,
  rounds: [],
};

export function loadWorkbenchState(): WorkbenchStorageState {
  if (typeof window === "undefined") return DEFAULT_STATE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<WorkbenchStorageState>;
    if (parsed.version !== 1 || !Array.isArray(parsed.rounds)) {
      return DEFAULT_STATE;
    }
    return { version: 1, rounds: parsed.rounds };
  } catch {
    return DEFAULT_STATE;
  }
}

export function saveWorkbenchState(state: WorkbenchStorageState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function exportLocalRoundAsAuditBundle(
  round: LocalRoundRecord,
  contractAddress: Address
): AuditBundle {
  return {
    version: "docket-audit-v1",
    network: "qorechain-diana",
    evmChainId: 9800,
    contractAddress,
    roundId: round.numericRoundId,
    title: round.title,
    rubricAxes: round.rubricAxes,
    rubricWeights: round.rubricWeights,
    chairAddress: round.chair.evmAddress,
    auditorAddress: round.auditor.evmAddress,
    jurorAddresses: round.jurors.map((j) => j.evmAddress),
    submissions: round.submissions.map((s) => ({
      submissionId: s.submissionId,
      label: s.label,
      applicantAddress: s.applicantAddress,
      dossierEnvelopeText: s.dossierEnvelopeText,
      identityEnvelopeText: s.identityEnvelopeText,
      dossierHash: s.dossierHash,
      identityHash: s.identityHash,
      dossierBytesLen: s.dossierBytesLen,
      identityBytesLen: s.identityBytesLen,
      ...(s.unsealReceiptHash ? { unsealReceiptHash: s.unsealReceiptHash } : {}),
    })),
    ballots: round.ballots,
    winnerSubmissionId: round.winnerSubmissionId,
    winningWeightedTotal: round.winningWeightedTotal,
    exportedAt: new Date().toISOString(),
  };
}

export const SAMPLE_DOSSIER_DRAFT: DossierPayload = {
  title: "Zero-Knowledge PQ Threshold Coordinator",
  summary:
    "Coordinates threshold decryption shares across committee jurors using ML-KEM-1024 envelopes bound to round state.",
  methodology:
    "Separates proposal content from author attribution and commits signed rubric ballots before any juror can view peer scores.",
  budgetOrScope: "8 weeks, MIT licensed, reproducible TypeScript + Solidity test suite.",
};

export const SAMPLE_IDENTITY_DRAFT: IdentityPayload = {
  authorName: "Kofi Mensah",
  organization: "Accra Systems Collective",
  contactOrHandle: "kofi@accrasystems.example",
  applicantQorAddress: "qor1kdldv4nlxarj40cq6qavk6s588f4dsrd9uppdq",
};

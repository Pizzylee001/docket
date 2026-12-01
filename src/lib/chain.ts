import {
  defineChain,
  encodeAbiParameters,
  keccak256,
  parseAbiParameters,
  type Address,
  type Hex,
} from "viem";

export const DIANA_CHAIN_ID_COSMOS = "qorechain-diana";
export const DIANA_EVM_CHAIN_ID = 9800;
export const DIANA_EVM_RPC = "https://evm-testnet.qore.host";
export const DIANA_REST_API = "https://api-testnet.qore.host";
export const DIANA_EXPLORER_URL = "https://explore.qore.network";

export const PQC_VERIFY_PRECOMPILE: Address =
  "0x0000000000000000000000000000000000000a01";
export const PQC_KEY_STATUS_PRECOMPILE: Address =
  "0x0000000000000000000000000000000000000a02";

export const qorechainDiana = defineChain({
  id: DIANA_EVM_CHAIN_ID,
  name: "QoreChain Diana Testnet",
  nativeCurrency: {
    name: "Test QOR",
    symbol: "QOR",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: [DIANA_EVM_RPC],
    },
  },
  blockExplorers: {
    default: {
      name: "QoreChain Explorer",
      url: DIANA_EXPLORER_URL,
    },
  },
  testnet: true,
});

export const PQC_VERIFY_ABI = [
  {
    type: "function",
    name: "pqcVerify",
    stateMutability: "view",
    inputs: [
      { name: "pubkey", type: "bytes" },
      { name: "signature", type: "bytes" },
      { name: "message", type: "bytes" },
    ],
    outputs: [{ name: "valid", type: "bool" }],
  },
] as const;

export const PQC_KEY_STATUS_4TUPLE_ABI = [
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
] as const;

export const DOCKET_DESK_ABI = [
  {
    type: "function",
    name: "roundCount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "nonces",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "isJuror",
    stateMutability: "view",
    inputs: [
      { name: "roundId", type: "uint256" },
      { name: "juror", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "requireProvenPqcKey",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "pubkey", type: "bytes" }],
  },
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
    name: "getRoundJurors",
    stateMutability: "view",
    inputs: [{ name: "roundId", type: "uint256" }],
    outputs: [{ name: "", type: "address[]" }],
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
  {
    type: "function",
    name: "createRound",
    stateMutability: "nonpayable",
    inputs: [
      { name: "chair", type: "address" },
      { name: "auditor", type: "address" },
      { name: "title", type: "string" },
      { name: "rubricAxes", type: "string[3]" },
      { name: "rubricWeights", type: "uint8[3]" },
      { name: "jurors", type: "address[]" },
      { name: "mldsaSig", type: "bytes" },
    ],
    outputs: [{ name: "roundId", type: "uint256" }],
  },
  {
    type: "function",
    name: "submitProposal",
    stateMutability: "nonpayable",
    inputs: [
      { name: "roundId", type: "uint256" },
      { name: "applicant", type: "address" },
      { name: "dossierHash", type: "bytes32" },
      { name: "identityHash", type: "bytes32" },
      { name: "dossierBytesLen", type: "uint32" },
      { name: "identityBytesLen", type: "uint32" },
      { name: "label", type: "string" },
      { name: "mldsaSig", type: "bytes" },
    ],
    outputs: [{ name: "submissionId", type: "uint256" }],
  },
  {
    type: "function",
    name: "advancePhase",
    stateMutability: "nonpayable",
    inputs: [
      { name: "roundId", type: "uint256" },
      { name: "chair", type: "address" },
      { name: "nextPhase", type: "uint8" },
      { name: "mldsaSig", type: "bytes" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "commitBallot",
    stateMutability: "nonpayable",
    inputs: [
      { name: "roundId", type: "uint256" },
      { name: "submissionId", type: "uint256" },
      { name: "juror", type: "address" },
      { name: "commitmentHash", type: "bytes32" },
      { name: "critiqueEnvelopeHash", type: "bytes32" },
      { name: "mldsaSig", type: "bytes" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "revealBallot",
    stateMutability: "nonpayable",
    inputs: [
      { name: "roundId", type: "uint256" },
      { name: "submissionId", type: "uint256" },
      { name: "juror", type: "address" },
      { name: "scores", type: "uint8[3]" },
      { name: "salt", type: "bytes32" },
      { name: "mldsaSig", type: "bytes" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "finalizeTally",
    stateMutability: "nonpayable",
    inputs: [
      { name: "roundId", type: "uint256" },
      { name: "chair", type: "address" },
      { name: "mldsaSig", type: "bytes" },
    ],
    outputs: [
      { name: "winnerSubmissionId", type: "uint256" },
      { name: "winningWeightedTotal", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "recordIdentityUnseal",
    stateMutability: "nonpayable",
    inputs: [
      { name: "roundId", type: "uint256" },
      { name: "submissionId", type: "uint256" },
      { name: "chair", type: "address" },
      { name: "unsealReceiptHash", type: "bytes32" },
      { name: "mldsaSig", type: "bytes" },
    ],
    outputs: [],
  },
  { type: "error", name: "PrecompileUnavailable", inputs: [] },
  { type: "error", name: "NoPqcKey", inputs: [{ name: "account", type: "address" }] },
  { type: "error", name: "PossessionNotProven", inputs: [{ name: "account", type: "address" }] },
  { type: "error", name: "BadPqcSignature", inputs: [{ name: "signer", type: "address" }] },
  { type: "error", name: "InvalidRubricWeights", inputs: [{ name: "sum", type: "uint256" }] },
  { type: "error", name: "InvalidJurorCount", inputs: [{ name: "count", type: "uint256" }] },
  { type: "error", name: "DuplicateJuror", inputs: [{ name: "juror", type: "address" }] },
  { type: "error", name: "RoundNotFound", inputs: [{ name: "roundId", type: "uint256" }] },
  {
    type: "error",
    name: "SubmissionNotFound",
    inputs: [
      { name: "roundId", type: "uint256" },
      { name: "submissionId", type: "uint256" },
    ],
  },
  {
    type: "error",
    name: "WrongPhase",
    inputs: [
      { name: "current", type: "uint8" },
      { name: "expected", type: "uint8" },
    ],
  },
  { type: "error", name: "PrematureReveal", inputs: [] },
  { type: "error", name: "NotChair", inputs: [{ name: "caller", type: "address" }] },
  { type: "error", name: "NotJuror", inputs: [{ name: "account", type: "address" }] },
  { type: "error", name: "AlreadyCommitted", inputs: [{ name: "juror", type: "address" }] },
  { type: "error", name: "NotCommitted", inputs: [{ name: "juror", type: "address" }] },
  { type: "error", name: "AlreadyRevealed", inputs: [{ name: "juror", type: "address" }] },
  { type: "error", name: "ScoreOutOfRange", inputs: [{ name: "score", type: "uint8" }] },
  {
    type: "error",
    name: "RevealMismatch",
    inputs: [
      { name: "computed", type: "bytes32" },
      { name: "committed", type: "bytes32" },
    ],
  },
  { type: "error", name: "NoSubmissions", inputs: [] },
  { type: "error", name: "NoRevealedBallots", inputs: [] },
  { type: "error", name: "NotTallied", inputs: [] },
  { type: "error", name: "AlreadyUnsealed", inputs: [] },
  { type: "error", name: "EmptyHash", inputs: [] },
] as const;

export const PHASE_LABELS: Record<number, string> = {
  0: "Submissions Open",
  1: "Commit Window Open",
  2: "Reveal Window Open",
  3: "Tallied & Verified",
};

export function computeBallotCommitmentLocal(params: {
  chainId: bigint;
  contractAddress: Address;
  roundId: bigint;
  submissionId: bigint;
  juror: Address;
  scores: readonly [number, number, number];
  critiqueEnvelopeHash: Hex;
  salt: Hex;
}): Hex {
  return keccak256(
    encodeAbiParameters(
      parseAbiParameters(
        "string, uint256, address, uint256, uint256, address, uint8, uint8, uint8, bytes32, bytes32"
      ),
      [
        "docket-v1:ballot",
        params.chainId,
        params.contractAddress,
        params.roundId,
        params.submissionId,
        params.juror,
        params.scores[0],
        params.scores[1],
        params.scores[2],
        params.critiqueEnvelopeHash,
        params.salt,
      ]
    )
  );
}

export function digestRevealBallotLocal(params: {
  chainId: bigint;
  contractAddress: Address;
  roundId: bigint;
  submissionId: bigint;
  juror: Address;
  scores: readonly [number, number, number];
  salt: Hex;
  nonce: bigint;
}): Hex {
  return keccak256(
    encodeAbiParameters(
      parseAbiParameters(
        "string, uint256, address, uint256, uint256, address, uint8, uint8, uint8, bytes32, uint256"
      ),
      [
        "docket-v1:revealBallot",
        params.chainId,
        params.contractAddress,
        params.roundId,
        params.submissionId,
        params.juror,
        params.scores[0],
        params.scores[1],
        params.scores[2],
        params.salt,
        params.nonce,
      ]
    )
  );
}

export function digestCommitBallotLocal(params: {
  chainId: bigint;
  contractAddress: Address;
  roundId: bigint;
  submissionId: bigint;
  juror: Address;
  commitmentHash: Hex;
  critiqueEnvelopeHash: Hex;
  nonce: bigint;
}): Hex {
  return keccak256(
    encodeAbiParameters(
      parseAbiParameters(
        "string, uint256, address, uint256, uint256, address, bytes32, bytes32, uint256"
      ),
      [
        "docket-v1:commitBallot",
        params.chainId,
        params.contractAddress,
        params.roundId,
        params.submissionId,
        params.juror,
        params.commitmentHash,
        params.critiqueEnvelopeHash,
        params.nonce,
      ]
    )
  );
}

export function explorerTxUrl(txHash: string): string {
  return `${DIANA_EXPLORER_URL}/tx/${txHash}`;
}

export function explorerAddressUrl(address: string): string {
  return `${DIANA_EXPLORER_URL}/address/${address}`;
}

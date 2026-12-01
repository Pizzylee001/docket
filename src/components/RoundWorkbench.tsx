"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  DownloadSimple,
  Eye,
  LockSimple,
  LockSimpleOpen,
  ShieldCheck,
  ShieldWarning,
  Sparkle,
  WarningCircle,
} from "@phosphor-icons/react";
import { recipientOf, sealKeysFromSeed } from "@qorechain/qoreseal";
import {
  bytesToHex,
  createPublicClient,
  hexToBytes,
  http,
  keccak256,
  stringToHex,
  type Address,
  type Hex,
} from "viem";
import {
  computeBallotCommitmentLocal,
  DIANA_EVM_CHAIN_ID,
  DIANA_EVM_RPC,
  DIANA_EXPLORER_URL,
  digestCommitBallotLocal,
  digestRevealBallotLocal,
  DOCKET_DESK_ABI,
  PHASE_LABELS,
  qorechainDiana,
} from "@/lib/chain";
import { DOCKET_DESK_ADDRESS, RECORDED_PROOF_SUMMARY } from "@/lib/evidence";
import {
  openDossierEnvelope,
  openIdentityEnvelope,
  sealCritiqueEnvelope,
  sealDualSubmission,
  signDigestMldsa87,
  type AuditBallotRecord,
  type AuditBundle,
  type DossierPayload,
  type IdentityPayload,
} from "@/lib/qoreseal";
import {
  exportLocalRoundAsAuditBundle,
  loadWorkbenchState,
  SAMPLE_DOSSIER_DRAFT,
  SAMPLE_IDENTITY_DRAFT,
  saveWorkbenchState,
  type LocalRoundRecord,
} from "@/lib/storage";

interface RoundWorkbenchProps {
  roundIdParam: string;
}

interface LiveChainSubmission {
  id: number;
  applicant: Address;
  dossierHash: Hex;
  identityHash: Hex;
  dossierBytesLen: number;
  identityBytesLen: number;
  label: string;
  revealedCount: number;
  weightedScoreSum: number;
  identityUnsealed: boolean;
  unsealReceiptHash: Hex;
}

interface LiveChainBallot {
  submissionId: number;
  juror: Address;
  commitmentHash: Hex;
  critiqueEnvelopeHash: Hex;
  committed: boolean;
  revealed: boolean;
  scores: readonly [number, number, number];
  weightedScore: number;
}

interface LiveChainRoundData {
  id: number;
  chair: Address;
  auditor: Address;
  title: string;
  rubricAxes: readonly [string, string, string];
  rubricWeights: readonly [number, number, number];
  phase: number;
  winnerSubmissionId: number;
  winningWeightedTotal: number;
  jurors: readonly Address[];
  submissions: LiveChainSubmission[];
  ballots: LiveChainBallot[];
}

type RoleKey = "applicant" | "juror1" | "juror2" | "juror3" | "chair";

const PHASES = [
  { id: 0, label: "Submissions Open" },
  { id: 1, label: "Commit Window" },
  { id: 2, label: "Reveal Window" },
  { id: 3, label: "Tallied & Verified" },
];

function randomSaltHex(): Hex {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export function RoundWorkbench({ roundIdParam }: RoundWorkbenchProps) {
  const router = useRouter();
  const isLocal = roundIdParam.startsWith("local-");

  // Live Diana round state
  const [liveLoading, setLiveLoading] = useState(!isLocal);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveData, setLiveData] = useState<LiveChainRoundData | null>(null);
  const [proofBundle, setProofBundle] = useState<AuditBundle | null>(null);

  // Local interactive round state
  const [localRound, setLocalRound] = useState<LocalRoundRecord | null>(null);
  const [activeRole, setActiveRole] = useState<RoleKey>("applicant");
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Applicant draft fields
  const [subLabel, setSubLabel] = useState("SUB-01: Threshold Coordinator");
  const [dossierTitle, setDossierTitle] = useState("");
  const [dossierSummary, setDossierSummary] = useState("");
  const [dossierMethod, setDossierMethod] = useState("");
  const [dossierScope, setDossierScope] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [authorOrg, setAuthorOrg] = useState("");
  const [authorContact, setAuthorContact] = useState("");
  const [applicantQor, setApplicantQor] = useState("qor1kdldv4nlxarj40cq6qavk6s588f4dsrd9uppdq");
  const [subError, setSubError] = useState<string | null>(null);
  const [sealingSub, setSealingSub] = useState(false);

  // Juror decryption & scoring state
  const [openedDossiers, setOpenedDossiers] = useState<Record<string, DossierPayload>>({});
  const [channel2Refusals, setChannel2Refusals] = useState<Record<string, string>>({});
  const [scoreInputs, setScoreInputs] = useState<
    Record<string, { s0: number; s1: number; s2: number; critique: string }>
  >({});

  useEffect(() => {
    if (isLocal) {
      const state = loadWorkbenchState();
      const found = state.rounds.find((r) => r.id === roundIdParam) ?? null;
      setLocalRound(found);
      return;
    }

    const numericId = Number(roundIdParam);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      setLiveError("Invalid Diana round ID.");
      setLiveLoading(false);
      return;
    }

    const fetchLive = async () => {
      setLiveLoading(true);
      setLiveError(null);
      try {
        const client = createPublicClient({
          chain: qorechainDiana,
          transport: http(DIANA_EVM_RPC),
        });
        const rId = BigInt(numericId);
        const [round, jurors] = await Promise.all([
          client.readContract({
            address: DOCKET_DESK_ADDRESS,
            abi: DOCKET_DESK_ABI,
            functionName: "getRound",
            args: [rId],
          }),
          client.readContract({
            address: DOCKET_DESK_ADDRESS,
            abi: DOCKET_DESK_ABI,
            functionName: "getRoundJurors",
            args: [rId],
          }),
        ]);

        const subCount = Number(round.submissionCount);
        const subIds = Array.from({ length: subCount }, (_, i) => i + 1);
        const submissions = await Promise.all(
          subIds.map(async (sid) => {
            const s = await client.readContract({
              address: DOCKET_DESK_ADDRESS,
              abi: DOCKET_DESK_ABI,
              functionName: "getSubmission",
              args: [rId, BigInt(sid)],
            });
            return {
              id: Number(s.id),
              applicant: s.applicant,
              dossierHash: s.dossierHash,
              identityHash: s.identityHash,
              dossierBytesLen: Number(s.dossierBytesLen),
              identityBytesLen: Number(s.identityBytesLen),
              label: s.label,
              revealedCount: Number(s.revealedCount),
              weightedScoreSum: Number(s.weightedScoreSum),
              identityUnsealed: s.identityUnsealed,
              unsealReceiptHash: s.unsealReceiptHash,
            };
          })
        );

        const ballotQueries: Array<Promise<LiveChainBallot>> = [];
        for (const sid of subIds) {
          for (const juror of jurors) {
            ballotQueries.push(
              client
                .readContract({
                  address: DOCKET_DESK_ADDRESS,
                  abi: DOCKET_DESK_ABI,
                  functionName: "getBallot",
                  args: [rId, BigInt(sid), juror],
                })
                .then((b) => ({
                  submissionId: sid,
                  juror,
                  commitmentHash: b.commitmentHash,
                  critiqueEnvelopeHash: b.critiqueEnvelopeHash,
                  committed: b.committed,
                  revealed: b.revealed,
                  scores: [
                    Number(b.scores[0]),
                    Number(b.scores[1]),
                    Number(b.scores[2]),
                  ] as const,
                  weightedScore: Number(b.weightedScore),
                }))
            );
          }
        }
        const ballots = await Promise.all(ballotQueries);

        setLiveData({
          id: Number(round.id),
          chair: round.chair,
          auditor: round.auditor,
          title: round.title,
          rubricAxes: round.rubricAxes,
          rubricWeights: [
            Number(round.rubricWeights[0]),
            Number(round.rubricWeights[1]),
            Number(round.rubricWeights[2]),
          ] as const,
          phase: Number(round.phase),
          winnerSubmissionId: Number(round.winnerSubmissionId),
          winningWeightedTotal: Number(round.winningWeightedTotal),
          jurors,
          submissions,
          ballots,
        });

        if (numericId === RECORDED_PROOF_SUMMARY.roundId) {
          const res = await fetch("/proof-bundle.json");
          if (res.ok) {
            setProofBundle((await res.json()) as AuditBundle);
          }
        }
      } catch (err) {
        setLiveError(
          err instanceof Error ? err.message : "Failed to load round from QoreChain Diana."
        );
      } finally {
        setLiveLoading(false);
      }
    };

    void fetchLive();
  }, [isLocal, roundIdParam]);

  const persistLocalRound = (updated: LocalRoundRecord) => {
    const state = loadWorkbenchState();
    const nextRounds = state.rounds.map((r) => (r.id === updated.id ? updated : r));
    saveWorkbenchState({ version: 1, rounds: nextRounds });
    setLocalRound(updated);
  };

  const downloadBundleJson = (bundle: AuditBundle, filename: string) => {
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sendBundleToVerifier = (bundle: AuditBundle) => {
    try {
      window.sessionStorage.setItem(
        "docket:pending-verify-bundle",
        JSON.stringify(bundle)
      );
    } catch {
      // Ignore storage errors
    }
    router.push("/verify?source=workbench");
  };

  // --- LIVE DIANA ROUND VIEW ---
  if (!isLocal) {
    if (liveLoading) {
      return (
        <div className="container-docket">
          <div className="chassis">
            <p className="font-mono-docket m-0 text-sm text-[var(--ink-secondary)]">
              Reading live state for Round #{roundIdParam} from QoreChain Diana EVM 9800…
            </p>
          </div>
        </div>
      );
    }

    if (liveError || !liveData) {
      return (
        <div className="container-docket">
          <div className="chassis">
            <h1 className="font-display-docket m-0 text-2xl font-bold">
              Unable to load Diana Round #{roundIdParam}
            </h1>
            <p className="m-0 mt-2 text-sm text-[var(--accent-persimmon)]">
              {liveError || "Round not found."}
            </p>
            <Link href="/rounds" className="btn-pill btn-chassis mt-4 text-sm">
              <ArrowLeft size={16} weight="bold" aria-hidden="true" />
              Back to Rounds
            </Link>
          </div>
        </div>
      );
    }

    const isRecordedProof = liveData.id === RECORDED_PROOF_SUMMARY.roundId;

    return (
      <div className="container-docket flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/rounds"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--brand-teal)] hover:underline"
          >
            <ArrowLeft size={16} weight="bold" aria-hidden="true" />
            All Evaluation Rounds
          </Link>

          <div className="flex flex-wrap gap-2">
            {proofBundle ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    downloadBundleJson(proofBundle, `docket-diana-round-${liveData.id}.json`)
                  }
                  className="btn-pill btn-chassis text-sm"
                >
                  <DownloadSimple size={17} weight="bold" aria-hidden="true" />
                  Export Audit Bundle JSON
                </button>
                <button
                  type="button"
                  onClick={() => sendBundleToVerifier(proofBundle)}
                  className="btn-pill btn-teal text-sm"
                >
                  <ShieldCheck size={17} weight="bold" aria-hidden="true" />
                  Verify on /verify
                </button>
              </>
            ) : null}
          </div>
        </div>

        {/* Round Header & Phase Track */}
        <section className="chassis boot-in">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <span className="font-mono-docket text-xs font-bold text-[var(--brand-teal)]">
                LIVE QORECHAIN DIANA · ROUND #{liveData.id}
              </span>
              <h1 className="font-display-docket m-0 mt-1 text-[clamp(1.75rem,3vw,2.4rem)] font-bold leading-[1.1] tracking-[-0.025em]">
                {liveData.title}
              </h1>
              <p className="font-mono-docket m-0 mt-2 text-xs text-[var(--ink-secondary)]">
                Chair {liveData.chair.slice(0, 10)}…{liveData.chair.slice(-6)} · Auditor{" "}
                {liveData.auditor.slice(0, 10)}…{liveData.auditor.slice(-6)} ·{" "}
                {liveData.jurors.length} ML-DSA-87 PoP jurors
              </p>
            </div>

            {liveData.phase === 3 ? (
              <div className="display-bay font-mono-docket px-4 py-3 text-xs">
                <div className="text-[var(--display-teal)] font-bold">
                  DETERMINISTIC WINNER
                </div>
                <div className="mt-1 text-base font-bold text-[var(--ink-bay-primary)]">
                  Submission #{liveData.winnerSubmissionId} ·{" "}
                  {liveData.winningWeightedTotal.toLocaleString("en-US")} pts
                </div>
                {isRecordedProof ? (
                  <div className="mt-1 text-[var(--ink-bay-muted)]">
                    Unsealed: {RECORDED_PROOF_SUMMARY.unsealedWinnerIdentity.authorName} (
                    {RECORDED_PROOF_SUMMARY.unsealedWinnerIdentity.organization})
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* 4-Stage Phase Track */}
          <ol className="m-0 mt-5 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-4">
            {PHASES.map((step) => {
              const reached = liveData.phase >= step.id;
              return (
                <li
                  key={step.id}
                  className={
                    reached
                      ? "rounded-[8px] border border-[var(--verified-mint)]/50 bg-[var(--verified-mint-tint)] px-3 py-2 text-xs font-semibold text-[var(--verified-mint)]"
                      : "rounded-[8px] border border-[var(--border-chassis)] bg-white px-3 py-2 text-xs font-semibold text-[var(--ink-secondary)]"
                  }
                >
                  <span className="font-mono-docket mr-1.5">{step.id + 1}.</span>
                  {step.label}
                </li>
              );
            })}
          </ol>
        </section>

        {/* Dual-Envelope Submissions anchored on Diana */}
        <section className="chassis">
          <h2 className="font-display-docket m-0 text-xl font-bold tracking-[-0.02em]">
            Anchored Dual-Channel QoreSeal Submissions
          </h2>
          <p className="m-0 mt-1 text-sm text-[var(--ink-secondary)]">
            Every submission stores separate keccak256 commitments and ciphertext lengths for Channel 01 (Jurors) and Channel 02 (Chair Custody).
          </p>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {liveData.submissions.map((sub) => {
              const isWinner = liveData.phase === 3 && liveData.winnerSubmissionId === sub.id;
              const bundleSub = proofBundle?.submissions.find((s) => s.submissionId === sub.id);
              return (
                <div
                  key={sub.id}
                  className={
                    isWinner
                      ? "rounded-[10px] border-2 border-[var(--verified-mint)] bg-white p-4"
                      : "rounded-[10px] border border-[var(--border-chassis)] bg-white p-4"
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-display-docket text-base font-bold text-[var(--ink-primary)]">
                      {sub.label}
                    </span>
                    {isWinner ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--verified-mint-tint)] px-2.5 py-0.5 text-xs font-semibold text-[var(--verified-mint)]">
                        <CheckCircle size={13} weight="bold" aria-hidden="true" />
                        Winner · {sub.weightedScoreSum.toLocaleString("en-US")} pts
                      </span>
                    ) : (
                      <span className="font-mono-docket text-xs font-bold text-[var(--ink-secondary)]">
                        {sub.weightedScoreSum.toLocaleString("en-US")} pts ({sub.revealedCount} ballots)
                      </span>
                    )}
                  </div>

                  <div className="display-bay font-mono-docket mt-3 flex flex-col gap-2 text-xs">
                    <div>
                      <span className="font-bold text-[var(--display-teal)]">CH-01 DOSSIER:</span>{" "}
                      {sub.dossierBytesLen.toLocaleString("en-US")} B ·{" "}
                      <span className="break-all">{sub.dossierHash.slice(0, 22)}…</span>
                    </div>
                    <div>
                      <span className="font-bold text-[var(--display-persimmon)]">CH-02 IDENTITY:</span>{" "}
                      {sub.identityBytesLen.toLocaleString("en-US")} B ·{" "}
                      <span className="break-all">{sub.identityHash.slice(0, 22)}…</span>
                    </div>
                    <div className="border-t border-[var(--border-bay)] pt-2 text-[var(--ink-bay-muted)]">
                      IDENTITY CUSTODY:{" "}
                      {sub.identityUnsealed ? (
                        <span className="font-bold text-[var(--display-teal)]">
                          UNSEALED POST-TALLY ({sub.unsealReceiptHash.slice(0, 14)}…)
                        </span>
                      ) : (
                        <span>REMAINS SEALED TO CHAIR</span>
                      )}
                    </div>
                  </div>

                  {bundleSub?.submitTxHash ? (
                    <div className="font-mono-docket mt-3 flex flex-wrap gap-3 text-xs">
                      <a
                        href={`${DIANA_EXPLORER_URL}/tx/${bundleSub.submitTxHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[var(--brand-teal)] underline underline-offset-4"
                      >
                        Anchor Tx ↗
                      </a>
                      {bundleSub.unsealTxHash ? (
                        <a
                          href={`${DIANA_EXPLORER_URL}/tx/${bundleSub.unsealTxHash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[var(--verified-mint)] underline underline-offset-4"
                        >
                          Unseal Receipt Tx ↗
                        </a>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>

        {/* On-Chain Ballot Ledger Table */}
        <section className="chassis">
          <h2 className="font-display-docket m-0 text-xl font-bold tracking-[-0.02em]">
            ML-DSA-87 Signed Ballot Ledger
          </h2>
          <p className="m-0 mt-1 text-sm text-[var(--ink-secondary)]">
            Rubric weights: {liveData.rubricAxes[0]} ({liveData.rubricWeights[0]}%),{" "}
            {liveData.rubricAxes[1]} ({liveData.rubricWeights[1]}%),{" "}
            {liveData.rubricAxes[2]} ({liveData.rubricWeights[2]}%).
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-chassis)] text-xs font-semibold text-[var(--ink-secondary)]">
                  <th className="py-2.5 pr-3">Submission</th>
                  <th className="py-2.5 pr-3">Juror</th>
                  <th className="py-2.5 pr-3">Commitment</th>
                  <th className="py-2.5 pr-3">Scores ({liveData.rubricWeights.join("/")})</th>
                  <th className="py-2.5 text-right">Weighted</th>
                </tr>
              </thead>
              <tbody className="font-mono-docket divide-y divide-[var(--border-chassis)]/60 text-xs">
                {liveData.ballots.map((b) => (
                  <tr key={`${b.submissionId}-${b.juror}`}>
                    <td className="py-2.5 pr-3 font-bold text-[var(--ink-primary)]">
                      SUB-0{b.submissionId}
                    </td>
                    <td className="py-2.5 pr-3 text-[var(--ink-secondary)]">
                      {b.juror.slice(0, 8)}…{b.juror.slice(-6)}
                    </td>
                    <td className="py-2.5 pr-3 text-[var(--brand-teal)]">
                      {b.commitmentHash.slice(0, 14)}…
                    </td>
                    <td className="py-2.5 pr-3 text-[var(--ink-primary)]">
                      {b.revealed ? `[${b.scores.join(", ")}]` : "Sealed"}
                    </td>
                    <td className="py-2.5 text-right font-bold text-[var(--verified-mint)]">
                      {b.revealed ? b.weightedScore.toLocaleString("en-US") : "Pending"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    );
  }

  // --- INTERACTIVE LOCAL PQ SANDBOX ROUND VIEW ---
  if (!localRound) {
    return (
      <div className="container-docket">
        <div className="chassis">
          <h1 className="font-display-docket m-0 text-2xl font-bold">
            Local Round Not Found
          </h1>
          <p className="m-0 mt-2 text-sm text-[var(--ink-secondary)]">
            This local browser round does not exist in localStorage. Create a new interactive round from the Rounds directory.
          </p>
          <Link href="/rounds" className="btn-pill btn-teal mt-4 text-sm">
            <ArrowLeft size={16} weight="bold" aria-hidden="true" />
            Go to Rounds Workbench
          </Link>
        </div>
      </div>
    );
  }

  const fillSampleProposal = () => {
    const nextNum = localRound.submissions.length + 1;
    setSubLabel(`SUB-0${nextNum}: ${nextNum === 1 ? "Threshold Coordinator" : "Lattice Key Escrow"}`);
    setDossierTitle(
      nextNum === 1
        ? SAMPLE_DOSSIER_DRAFT.title
        : "Post-Quantum Committee Key Escrow Protocol"
    );
    setDossierSummary(SAMPLE_DOSSIER_DRAFT.summary);
    setDossierMethod(SAMPLE_DOSSIER_DRAFT.methodology);
    setDossierScope(SAMPLE_DOSSIER_DRAFT.budgetOrScope);
    setAuthorName(nextNum === 1 ? SAMPLE_IDENTITY_DRAFT.authorName : "Elena Petrova");
    setAuthorOrg(nextNum === 1 ? SAMPLE_IDENTITY_DRAFT.organization : "Baltic Cipher Lab");
    setAuthorContact(nextNum === 1 ? SAMPLE_IDENTITY_DRAFT.contactOrHandle : "elena@baltic.example");
    setSubError(null);
  };

  const handleSealProposal = (e: React.FormEvent) => {
    e.preventDefault();
    setSubError(null);
    if (!dossierTitle.trim() || !dossierSummary.trim() || !authorName.trim() || !authorOrg.trim()) {
      setSubError("Complete the dossier title, technical summary, author name, and organization before sealing.");
      return;
    }
    setSealingSub(true);
    window.setTimeout(() => {
      try {
        const subId = localRound.submissions.length + 1;
        const jurorRecipients = [
          ...localRound.jurors.map((j) =>
            recipientOf(sealKeysFromSeed(hexToBytes(j.sealSeedHex)))
          ),
          recipientOf(sealKeysFromSeed(hexToBytes(localRound.auditor.sealSeedHex))),
        ];
        const custodyRecipients = [
          recipientOf(sealKeysFromSeed(hexToBytes(localRound.chair.sealSeedHex))),
          recipientOf(sealKeysFromSeed(hexToBytes(localRound.auditor.sealSeedHex))),
        ];

        const sealed = sealDualSubmission({
          roundId: localRound.numericRoundId,
          submissionId: subId,
          dossier: {
            title: dossierTitle.trim(),
            summary: dossierSummary.trim(),
            methodology: dossierMethod.trim() || "Dual-channel blinded submission methodology.",
            budgetOrScope: dossierScope.trim() || "MIT open-source implementation.",
          },
          identity: {
            authorName: authorName.trim(),
            organization: authorOrg.trim(),
            contactOrHandle: authorContact.trim() || "applicant@docket.example",
            applicantQorAddress: applicantQor.trim() || "qor1kdldv4nlxarj40cq6qavk6s588f4dsrd9uppdq",
          },
          jurorRecipients,
          custodyRecipients,
        });

        const updated: LocalRoundRecord = {
          ...localRound,
          submissions: [
            ...localRound.submissions,
            {
              submissionId: subId,
              label: subLabel.trim() || `SUB-0${subId}`,
              applicantAddress: localRound.chair.evmAddress,
              dossierEnvelopeText: sealed.dossierEnvelopeText,
              identityEnvelopeText: sealed.identityEnvelopeText,
              dossierHash: sealed.dossierHash,
              identityHash: sealed.identityHash,
              dossierBytesLen: sealed.dossierBytesLen,
              identityBytesLen: sealed.identityBytesLen,
              dossierAad: sealed.dossierAad,
              identityAad: sealed.identityAad,
              submittedAt: new Date().toISOString(),
            },
          ],
        };
        persistLocalRound(updated);
        setStatusNotice(
          `Sealed Submission #${subId} with real ML-KEM-1024 + X25519 (${sealed.dossierBytesLen} B juror dossier, ${sealed.identityBytesLen} B isolated identity).`
        );
        setDossierTitle("");
        setDossierSummary("");
        setDossierMethod("");
        setDossierScope("");
        setAuthorName("");
        setAuthorOrg("");
        setAuthorContact("");
      } finally {
        setSealingSub(false);
      }
    }, 15);
  };

  const activeJuror =
    activeRole === "juror1"
      ? localRound.jurors[0]
      : activeRole === "juror2"
        ? localRound.jurors[1]
        : activeRole === "juror3"
          ? localRound.jurors[2]
          : null;

  const handleJurorOpenDossier = (subId: number) => {
    if (!activeJuror) return;
    const sub = localRound.submissions.find((s) => s.submissionId === subId);
    if (!sub) return;
    const keys = sealKeysFromSeed(hexToBytes(activeJuror.sealSeedHex));
    const plain = openDossierEnvelope({
      roundId: localRound.numericRoundId,
      submissionId: subId,
      envelopeText: sub.dossierEnvelopeText,
      keys,
    });
    setOpenedDossiers((prev) => ({ ...prev, [`${activeJuror.role}-${subId}`]: plain }));
  };

  const handleJurorTestIdentityIsolation = (subId: number) => {
    if (!activeJuror) return;
    const sub = localRound.submissions.find((s) => s.submissionId === subId);
    if (!sub) return;
    const keys = sealKeysFromSeed(hexToBytes(activeJuror.sealSeedHex));
    try {
      openIdentityEnvelope({
        roundId: localRound.numericRoundId,
        submissionId: subId,
        envelopeText: sub.identityEnvelopeText,
        keys,
      });
      setChannel2Refusals((prev) => ({
        ...prev,
        [`${activeJuror.role}-${subId}`]: "UNEXPECTED: decrypted",
      }));
    } catch (err) {
      const code =
        err && typeof err === "object" && "code" in err
          ? String((err as { code?: string }).code)
          : "DECRYPTION_FAILED";
      setChannel2Refusals((prev) => ({
        ...prev,
        [`${activeJuror.role}-${subId}`]: `REFUSED (${code}): ${activeJuror.label} ML-KEM-1024 key cannot open Channel 02 identity.`,
      }));
    }
  };

  const handleJurorCommitBallot = (subId: number) => {
    if (!activeJuror) return;
    const key = `${activeJuror.role}-${subId}`;
    const draft = scoreInputs[key] || {
      s0: 88,
      s1: 85,
      s2: 90,
      critique: "Clear PQ architecture and reproducible verification methodology.",
    };
    const scores: [number, number, number] = [
      Math.max(0, Math.min(100, Math.round(draft.s0))),
      Math.max(0, Math.min(100, Math.round(draft.s1))),
      Math.max(0, Math.min(100, Math.round(draft.s2))),
    ];
    const salt = randomSaltHex();
    const critiqueSealed = sealCritiqueEnvelope({
      roundId: localRound.numericRoundId,
      submissionId: subId,
      critiqueText: draft.critique,
      recipients: [
        recipientOf(sealKeysFromSeed(hexToBytes(localRound.chair.sealSeedHex))),
        recipientOf(sealKeysFromSeed(hexToBytes(localRound.auditor.sealSeedHex))),
      ],
    });
    const commitmentHash = computeBallotCommitmentLocal({
      chainId: BigInt(DIANA_EVM_CHAIN_ID),
      contractAddress: DOCKET_DESK_ADDRESS,
      roundId: BigInt(localRound.numericRoundId),
      submissionId: BigInt(subId),
      juror: activeJuror.evmAddress,
      scores,
      critiqueEnvelopeHash: critiqueSealed.envelopeHash,
      salt,
    });
    const priorForJuror = localRound.ballots.filter(
      (b) => b.jurorAddress.toLowerCase() === activeJuror.evmAddress.toLowerCase()
    ).length;
    const commitNonce = priorForJuror;
    const commitDigest = digestCommitBallotLocal({
      chainId: BigInt(DIANA_EVM_CHAIN_ID),
      contractAddress: DOCKET_DESK_ADDRESS,
      roundId: BigInt(localRound.numericRoundId),
      submissionId: BigInt(subId),
      juror: activeJuror.evmAddress,
      commitmentHash,
      critiqueEnvelopeHash: critiqueSealed.envelopeHash,
      nonce: BigInt(commitNonce),
    });
    const secretBytes = hexToBytes(activeJuror.mldsaSecretKeyHex);
    const commitSig = signDigestMldsa87(secretBytes, commitDigest);

    const revealNonce = commitNonce + 100;
    const revealDigest = digestRevealBallotLocal({
      chainId: BigInt(DIANA_EVM_CHAIN_ID),
      contractAddress: DOCKET_DESK_ADDRESS,
      roundId: BigInt(localRound.numericRoundId),
      submissionId: BigInt(subId),
      juror: activeJuror.evmAddress,
      scores,
      salt,
      nonce: BigInt(revealNonce),
    });
    const revealSig = signDigestMldsa87(secretBytes, revealDigest);

    const record: AuditBallotRecord = {
      submissionId: subId,
      jurorAddress: activeJuror.evmAddress,
      jurorQorAddress: activeJuror.qorAddress,
      jurorMldsaPubkeyHex: activeJuror.mldsaPublicKeyHex,
      scores,
      salt,
      critiqueEnvelopeText: critiqueSealed.envelopeText,
      critiqueEnvelopeHash: critiqueSealed.envelopeHash,
      commitmentHash,
      commitNonce,
      commitMldsaSigHex: commitSig,
      revealNonce,
      revealMldsaSigHex: revealSig,
    };

    const updated: LocalRoundRecord = {
      ...localRound,
      ballots: [
        ...localRound.ballots.filter(
          (b) =>
            !(
              b.submissionId === subId &&
              b.jurorAddress.toLowerCase() === activeJuror.evmAddress.toLowerCase()
            )
        ),
        record,
      ],
    };
    persistLocalRound(updated);
    setStatusNotice(
      `${activeJuror.label} committed real ML-DSA-87 signed ballot (4,627 B sig) for Submission #${subId}.`
    );
  };

  const handleChairAdvancePhase = () => {
    if (localRound.phase === 0) {
      if (localRound.submissions.length === 0) {
        setStatusNotice("Add at least 1 sealed submission before opening the Commit Window.");
        return;
      }
      persistLocalRound({ ...localRound, phase: 1 });
      setStatusNotice("Chair opened Commit Window. Switch to Juror 1, 2, or 3 to decrypt dossiers and commit ballots.");
      setActiveRole("juror1");
      return;
    }
    if (localRound.phase === 1) {
      if (localRound.ballots.length === 0) {
        setStatusNotice("Commit at least 1 ML-DSA-87 juror ballot before opening the Reveal Window.");
        return;
      }
      persistLocalRound({ ...localRound, phase: 2 });
      setStatusNotice("Chair opened Reveal Window. All committed ML-DSA-87 ballots are ready to tally.");
      return;
    }
    if (localRound.phase === 2) {
      const totals: Record<number, number> = {};
      for (const b of localRound.ballots) {
        const w =
          b.scores[0] * localRound.rubricWeights[0] +
          b.scores[1] * localRound.rubricWeights[1] +
          b.scores[2] * localRound.rubricWeights[2];
        totals[b.submissionId] = (totals[b.submissionId] || 0) + w;
      }
      let winnerId = localRound.submissions[0]?.submissionId ?? 0;
      let best = -1;
      for (const s of localRound.submissions) {
        const sum = totals[s.submissionId] ?? 0;
        if (sum > best) {
          best = sum;
          winnerId = s.submissionId;
        }
      }
      persistLocalRound({
        ...localRound,
        phase: 3,
        winnerSubmissionId: winnerId,
        winningWeightedTotal: Math.max(0, best),
        talliedAt: new Date().toISOString(),
      });
      setStatusNotice(
        `Deterministic tally finalized: Winner is Submission #${winnerId} (${Math.max(0, best).toLocaleString("en-US")} weighted pts). Chair may now unseal Channel 02.`
      );
    }
  };

  const handleChairUnsealWinner = () => {
    if (localRound.phase !== 3) return;
    const winner = localRound.submissions.find(
      (s) => s.submissionId === localRound.winnerSubmissionId
    );
    if (!winner) return;
    const chairKeys = sealKeysFromSeed(hexToBytes(localRound.chair.sealSeedHex));
    const opened: IdentityPayload = openIdentityEnvelope({
      roundId: localRound.numericRoundId,
      submissionId: winner.submissionId,
      envelopeText: winner.identityEnvelopeText,
      keys: chairKeys,
    });
    const receiptHash = keccak256(stringToHex(JSON.stringify(opened)));
    const updated: LocalRoundRecord = {
      ...localRound,
      submissions: localRound.submissions.map((s) =>
        s.submissionId === winner.submissionId
          ? { ...s, unsealedIdentity: opened, unsealReceiptHash: receiptHash }
          : s
      ),
    };
    persistLocalRound(updated);
    setStatusNotice(
      `Chair decrypted Channel 02 winner identity: ${opened.authorName} (${opened.organization}).`
    );
  };

  const localBundle = exportLocalRoundAsAuditBundle(localRound, DOCKET_DESK_ADDRESS);

  return (
    <div className="container-docket flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/rounds"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--brand-teal)] hover:underline"
        >
          <ArrowLeft size={16} weight="bold" aria-hidden="true" />
          All Evaluation Rounds
        </Link>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadBundleJson(localBundle, `docket-${localRound.id}.json`)}
            className="btn-pill btn-chassis text-sm"
          >
            <DownloadSimple size={17} weight="bold" aria-hidden="true" />
            Export Audit Bundle JSON
          </button>
          {localRound.phase === 3 ? (
            <button
              type="button"
              onClick={() => sendBundleToVerifier(localBundle)}
              className="btn-pill btn-teal text-sm"
            >
              <ShieldCheck size={17} weight="bold" aria-hidden="true" />
              Verify in /verify
            </button>
          ) : null}
        </div>
      </div>

      {/* Round Header & Phase Control */}
      <section className="chassis boot-in">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="font-mono-docket text-xs font-bold text-[var(--accent-persimmon)]">
              INTERACTIVE PQ WORKBENCH · {localRound.id.toUpperCase()}
            </span>
            <h1 className="font-display-docket m-0 mt-1 text-[clamp(1.7rem,3vw,2.3rem)] font-bold leading-[1.1] tracking-[-0.025em]">
              {localRound.title}
            </h1>
            <p className="font-mono-docket m-0 mt-1.5 text-xs text-[var(--ink-secondary)]">
              Rubric: {localRound.rubricAxes[0]} ({localRound.rubricWeights[0]}%) ·{" "}
              {localRound.rubricAxes[1]} ({localRound.rubricWeights[1]}%) ·{" "}
              {localRound.rubricAxes[2]} ({localRound.rubricWeights[2]}%)
            </p>
          </div>

          {localRound.phase < 3 ? (
            <button
              type="button"
              onClick={handleChairAdvancePhase}
              className="btn-pill btn-teal text-sm"
            >
              {localRound.phase === 0
                ? "Chair: Open Commit Window"
                : localRound.phase === 1
                  ? "Chair: Open Reveal Window"
                  : "Chair: Finalize Deterministic Tally"}
              <ArrowRight size={16} weight="bold" aria-hidden="true" />
            </button>
          ) : (
            <div className="display-bay font-mono-docket px-4 py-2.5 text-xs">
              <div className="font-bold text-[var(--display-teal)]">TALLIED WINNER</div>
              <div className="mt-0.5 text-sm font-bold text-[var(--ink-bay-primary)]">
                SUB-0{localRound.winnerSubmissionId} ·{" "}
                {localRound.winningWeightedTotal.toLocaleString("en-US")} pts
              </div>
            </div>
          )}
        </div>

        {/* 4-Stage Phase Stepper */}
        <ol className="m-0 mt-4 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-4">
          {PHASES.map((step) => {
            const reached = localRound.phase >= step.id;
            return (
              <li
                key={step.id}
                className={
                  reached
                    ? "rounded-[8px] border border-[var(--verified-mint)]/50 bg-[var(--verified-mint-tint)] px-3 py-2 text-xs font-semibold text-[var(--verified-mint)]"
                    : "rounded-[8px] border border-[var(--border-chassis)] bg-white px-3 py-2 text-xs font-semibold text-[var(--ink-secondary)]"
                }
              >
                <span className="font-mono-docket mr-1.5">{step.id + 1}.</span>
                {step.label}
              </li>
            );
          })}
        </ol>

        {/* Role Perspective Switcher */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-chassis)] pt-4">
          <span className="text-sm font-semibold text-[var(--ink-primary)]">
            Active Key Perspective:
          </span>
          <div className="seg-trough" role="group" aria-label="Switch participant role">
            {(
              [
                { id: "applicant", label: "Applicant" },
                { id: "juror1", label: "Juror 1" },
                { id: "juror2", label: "Juror 2" },
                { id: "juror3", label: "Juror 3" },
                { id: "chair", label: "Chair" },
              ] as const
            ).map((role) => (
              <button
                key={role.id}
                type="button"
                className="seg-btn"
                aria-pressed={activeRole === role.id}
                onClick={() => setActiveRole(role.id)}
              >
                {role.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {statusNotice ? (
        <div
          className="font-mono-docket flex items-center gap-2 rounded-[10px] border border-[var(--verified-mint)]/50 bg-[var(--verified-mint-tint)] px-4 py-3 text-xs font-bold text-[var(--verified-mint)]"
          aria-live="polite"
        >
          <CheckCircle size={18} weight="bold" className="shrink-0" aria-hidden="true" />
          <span>{statusNotice}</span>
        </div>
      ) : null}

      {/* Role Views */}
      {activeRole === "applicant" ? (
        <section className="chassis">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display-docket m-0 text-xl font-bold">
                Applicant Dual-Channel Submission Desk
              </h2>
              <p className="m-0 mt-1 text-sm text-[var(--ink-secondary)]">
                Seals Channel 01 (Technical Dossier) to Jurors + Auditor and Channel 02 (Author Identity) strictly to Chair + Auditor using real ML-KEM-1024 QoreSeal.
              </p>
            </div>
            <button
              type="button"
              onClick={fillSampleProposal}
              className="btn-pill btn-chassis text-sm"
            >
              <Sparkle size={16} weight="bold" aria-hidden="true" />
              Fill Sample Draft
            </button>
          </div>

          <form onSubmit={handleSealProposal} className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
            {/* Channel 01 Inputs */}
            <div className="flex flex-col gap-3 rounded-[10px] border border-[var(--border-chassis)] bg-white p-4">
              <div className="font-mono-docket text-xs font-bold text-[var(--brand-teal)]">
                CH-01 · ANONYMOUS TECHNICAL DOSSIER (TO JURORS)
              </div>
              <div>
                <label htmlFor="sub-label" className="mb-1 block text-xs font-semibold">
                  Anonymous Slot Label
                </label>
                <input
                  id="sub-label"
                  type="text"
                  value={subLabel}
                  onChange={(e) => setSubLabel(e.target.value)}
                  className="docket-input text-sm"
                />
              </div>
              <div>
                <label htmlFor="dos-title" className="mb-1 block text-xs font-semibold">
                  Proposal Title (No Author Names)
                </label>
                <input
                  id="dos-title"
                  type="text"
                  value={dossierTitle}
                  onChange={(e) => setDossierTitle(e.target.value)}
                  placeholder="Zero-Knowledge PQ Threshold Coordinator…"
                  className="docket-input text-sm"
                />
              </div>
              <div>
                <label htmlFor="dos-summary" className="mb-1 block text-xs font-semibold">
                  Technical Summary
                </label>
                <textarea
                  id="dos-summary"
                  rows={3}
                  value={dossierSummary}
                  onChange={(e) => setDossierSummary(e.target.value)}
                  placeholder="Describe cryptographic design and deliverables…"
                  className="docket-input text-sm"
                />
              </div>
              <div>
                <label htmlFor="dos-method" className="mb-1 block text-xs font-semibold">
                  Methodology &amp; Verification Plan
                </label>
                <textarea
                  id="dos-method"
                  rows={2}
                  value={dossierMethod}
                  onChange={(e) => setDossierMethod(e.target.value)}
                  className="docket-input text-sm"
                />
              </div>
              <div>
                <label htmlFor="dos-scope" className="mb-1 block text-xs font-semibold">
                  Scope &amp; Timeline
                </label>
                <input
                  id="dos-scope"
                  type="text"
                  value={dossierScope}
                  onChange={(e) => setDossierScope(e.target.value)}
                  className="docket-input text-sm"
                />
              </div>
            </div>

            {/* Channel 02 Inputs */}
            <div className="flex flex-col justify-between gap-3 rounded-[10px] border border-[var(--border-chassis)] bg-white p-4">
              <div className="flex flex-col gap-3">
                <div className="font-mono-docket text-xs font-bold text-[var(--accent-persimmon)]">
                  CH-02 · IDENTITY CUSTODY (CHAIR + AUDITOR ONLY)
                </div>
                <div>
                  <label htmlFor="auth-name" className="mb-1 block text-xs font-semibold">
                    Author Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    value={authorName}
                    onChange={(e) => setAuthorName(e.target.value)}
                    placeholder="Kofi Mensah…"
                    className="docket-input text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="auth-org" className="mb-1 block text-xs font-semibold">
                    Organization / Lab
                  </label>
                  <input
                    id="auth-org"
                    type="text"
                    value={authorOrg}
                    onChange={(e) => setAuthorOrg(e.target.value)}
                    placeholder="Accra Systems Collective…"
                    className="docket-input text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="auth-contact" className="mb-1 block text-xs font-semibold">
                    Contact Email / Handle
                  </label>
                  <input
                    id="auth-contact"
                    type="text"
                    value={authorContact}
                    onChange={(e) => setAuthorContact(e.target.value)}
                    className="docket-input text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="auth-qor" className="mb-1 block text-xs font-semibold">
                    Applicant QoreChain Address (qor1…)
                  </label>
                  <input
                    id="auth-qor"
                    type="text"
                    spellCheck={false}
                    value={applicantQor}
                    onChange={(e) => setApplicantQor(e.target.value)}
                    className="docket-input font-mono-docket text-xs"
                  />
                </div>
              </div>

              <div className="mt-2">
                {subError ? (
                  <p role="alert" className="m-0 mb-2.5 text-sm font-semibold text-[var(--accent-persimmon)]">
                    {subError}
                  </p>
                ) : null}
                <button
                  type="submit"
                  disabled={sealingSub || localRound.phase !== 0}
                  className="btn-pill btn-persimmon w-full"
                >
                  <LockSimple size={18} weight="bold" aria-hidden="true" />
                  {localRound.phase !== 0
                    ? "Submissions Closed (Round Advanced)"
                    : sealingSub
                      ? "Sealing ML-KEM-1024 Envelopes…"
                      : "Seal Dual QoreSeal Envelopes & Anchor"}
                </button>
              </div>
            </div>
          </form>
        </section>
      ) : activeJuror ? (
        <section className="chassis">
          <h2 className="font-display-docket m-0 text-xl font-bold">
            {activeJuror.label} Blind Review &amp; ML-DSA-87 Ballot Desk
          </h2>
          <p className="m-0 mt-1 text-sm text-[var(--ink-secondary)]">
            Decrypt Channel 01 technical dossiers locally with {activeJuror.label}&apos;s ML-KEM-1024 key, verify Channel 02 identity isolation, and commit ML-DSA-87 signed rubric ballots.
          </p>

          {localRound.submissions.length === 0 ? (
            <div className="mt-4 rounded-[10px] border border-[var(--border-chassis)] bg-[var(--bg-canvas)]/45 p-4 text-sm text-[var(--ink-secondary)]">
              No sealed submissions yet. Switch to the Applicant tab to seal a dual-channel proposal first.
            </div>
          ) : (
            <div className="mt-4 flex flex-col gap-4">
              {localRound.submissions.map((sub) => {
                const k = `${activeJuror.role}-${sub.submissionId}`;
                const opened = openedDossiers[k];
                const refusal = channel2Refusals[k];
                const existingBallot = localRound.ballots.find(
                  (b) =>
                    b.submissionId === sub.submissionId &&
                    b.jurorAddress.toLowerCase() === activeJuror.evmAddress.toLowerCase()
                );
                const draft = scoreInputs[k] || {
                  s0: existingBallot?.scores[0] ?? 89,
                  s1: existingBallot?.scores[1] ?? 86,
                  s2: existingBallot?.scores[2] ?? 91,
                  critique: "Strong PQ isolation and clear verification steps.",
                };

                return (
                  <div
                    key={sub.submissionId}
                    className="rounded-[10px] border border-[var(--border-chassis)] bg-white p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display-docket m-0 text-base font-bold">
                        {sub.label}
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleJurorOpenDossier(sub.submissionId)}
                          className="btn-pill btn-teal text-xs"
                        >
                          <LockSimpleOpen size={15} weight="bold" aria-hidden="true" />
                          Decrypt CH-01 Dossier
                        </button>
                        <button
                          type="button"
                          onClick={() => handleJurorTestIdentityIsolation(sub.submissionId)}
                          className="btn-pill btn-chassis text-xs"
                        >
                          <ShieldWarning size={15} weight="bold" aria-hidden="true" />
                          Test CH-02 Isolation
                        </button>
                      </div>
                    </div>

                    {opened ? (
                      <div className="display-bay mt-3 text-sm">
                        <div className="font-mono-docket text-xs font-bold text-[var(--display-teal)]">
                          CH-01 DECRYPTED BY {activeJuror.label.toUpperCase()} (ZERO AUTHOR METADATA)
                        </div>
                        <p className="font-display-docket m-0 mt-1.5 text-base font-semibold text-[var(--ink-bay-primary)]">
                          {opened.title}
                        </p>
                        <p className="m-0 mt-1 text-xs text-[var(--ink-bay-muted)]">
                          {opened.summary}
                        </p>
                        <p className="m-0 mt-1.5 text-xs text-[var(--ink-bay-primary)]">
                          <strong>Methodology:</strong> {opened.methodology}
                        </p>
                      </div>
                    ) : null}

                    {refusal ? (
                      <div className="font-mono-docket mt-2.5 flex items-center gap-2 rounded-[8px] border border-[var(--accent-persimmon)]/40 bg-[var(--accent-persimmon-tint)] px-3 py-2 text-xs font-bold text-[var(--accent-persimmon)]">
                        <WarningCircle size={16} weight="bold" className="shrink-0" aria-hidden="true" />
                        <span>{refusal}</span>
                      </div>
                    ) : null}

                    {/* Rubric Scoring + ML-DSA-87 Commit */}
                    <div className="mt-4 border-t border-[var(--border-chassis)] pt-3.5">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        {[0, 1, 2].map((idx) => (
                          <div key={idx}>
                            <label
                              htmlFor={`score-${k}-${idx}`}
                              className="mb-1 block text-xs font-semibold"
                            >
                              {localRound.rubricAxes[idx]} ({localRound.rubricWeights[idx]}%)
                            </label>
                            <input
                              id={`score-${k}-${idx}`}
                              type="number"
                              min={0}
                              max={100}
                              value={idx === 0 ? draft.s0 : idx === 1 ? draft.s1 : draft.s2}
                              onChange={(e) =>
                                setScoreInputs((prev) => ({
                                  ...prev,
                                  [k]: {
                                    ...draft,
                                    ...(idx === 0
                                      ? { s0: Number(e.target.value) }
                                      : idx === 1
                                        ? { s1: Number(e.target.value) }
                                        : { s2: Number(e.target.value) }),
                                  },
                                }))
                              }
                              className="docket-input font-mono-docket text-sm"
                            />
                          </div>
                        ))}
                      </div>

                      <div className="mt-3">
                        <label htmlFor={`critique-${k}`} className="mb-1 block text-xs font-semibold">
                          Confidential Critique (Sealed via QoreSeal)
                        </label>
                        <input
                          id={`critique-${k}`}
                          type="text"
                          value={draft.critique}
                          onChange={(e) =>
                            setScoreInputs((prev) => ({
                              ...prev,
                              [k]: { ...draft, critique: e.target.value },
                            }))
                          }
                          className="docket-input text-sm"
                        />
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        {existingBallot ? (
                          <span className="font-mono-docket text-xs font-bold text-[var(--verified-mint)]">
                            Committed: {existingBallot.commitmentHash.slice(0, 18)}… (ML-DSA-87 signed)
                          </span>
                        ) : (
                          <span className="text-xs text-[var(--ink-secondary)]">
                            Not committed yet.
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={localRound.phase !== 1}
                          onClick={() => handleJurorCommitBallot(sub.submissionId)}
                          className="btn-pill btn-teal text-xs"
                        >
                          {localRound.phase !== 1
                            ? `Commit Open in Phase 2 (Currently: ${PHASE_LABELS[localRound.phase]})`
                            : existingBallot
                              ? "Update ML-DSA-87 Ballot Commit"
                              : "Sign ML-DSA-87 & Commit Ballot"}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        /* Chair Custody & Tally Desk */
        <section className="chassis">
          <h2 className="font-display-docket m-0 text-xl font-bold">
            Chair Phase Gate &amp; Post-Tally Identity Custody
          </h2>
          <p className="m-0 mt-1 text-sm text-[var(--ink-secondary)]">
            Channel 02 author envelopes remain locked until the deterministic tally finalizes in Phase 4.
          </p>

          <div className="mt-4 flex flex-col gap-3">
            {localRound.submissions.map((sub) => {
              const isWinner =
                localRound.phase === 3 && localRound.winnerSubmissionId === sub.submissionId;
              return (
                <div
                  key={sub.submissionId}
                  className="rounded-[10px] border border-[var(--border-chassis)] bg-white p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-display-docket font-bold">{sub.label}</span>
                      <div className="font-mono-docket mt-1 text-xs text-[var(--ink-secondary)]">
                        CH-01 {sub.dossierBytesLen} B · CH-02 {sub.identityBytesLen} B
                      </div>
                    </div>

                    {isWinner && !sub.unsealedIdentity ? (
                      <button
                        type="button"
                        onClick={handleChairUnsealWinner}
                        className="btn-pill btn-persimmon text-xs"
                      >
                        <Eye size={16} weight="bold" aria-hidden="true" />
                        Unseal Winner Identity (CH-02)
                      </button>
                    ) : sub.unsealedIdentity ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--verified-mint-tint)] px-3 py-1 text-xs font-semibold text-[var(--verified-mint)]">
                        <CheckCircle size={14} weight="bold" aria-hidden="true" />
                        Identity Unsealed
                      </span>
                    ) : (
                      <span className="font-mono-docket text-xs text-[var(--ink-secondary)]">
                        {localRound.phase < 3 ? "Locked until Tally" : "Non-winning identity stays sealed"}
                      </span>
                    )}
                  </div>

                  {sub.unsealedIdentity ? (
                    <div className="display-bay font-mono-docket mt-3 text-xs">
                      <div className="font-bold text-[var(--display-persimmon)]">
                        CH-02 UNSEALED BY CHAIR ML-KEM-1024 SECRET KEY
                      </div>
                      <div className="mt-1 text-[var(--ink-bay-primary)]">
                        Author: {sub.unsealedIdentity.authorName} ({sub.unsealedIdentity.organization})
                      </div>
                      <div className="mt-0.5 text-[var(--ink-bay-muted)]">
                        Contact: {sub.unsealedIdentity.contactOrHandle} · QOR:{" "}
                        {sub.unsealedIdentity.applicantQorAddress}
                      </div>
                      <div className="mt-1 text-[var(--display-teal)] break-all">
                        Receipt Hash: {sub.unsealReceiptHash}
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

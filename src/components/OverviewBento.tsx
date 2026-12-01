"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  CheckCircle,
  Cpu,
  FolderOpen,
  ShieldCheck,
  ShieldWarning,
  WarningCircle,
  ArrowsClockwise,
} from "@phosphor-icons/react";
import { createPublicClient, http } from "viem";
import {
  DIANA_EVM_RPC,
  DIANA_EXPLORER_URL,
  DOCKET_DESK_ABI,
  PHASE_LABELS,
  PQC_KEY_STATUS_4TUPLE_ABI,
  PQC_KEY_STATUS_PRECOMPILE,
  PQC_VERIFY_PRECOMPILE,
  qorechainDiana,
} from "@/lib/chain";
import { DIANA_DEPLOYMENT, DOCKET_DESK_ADDRESS, RECORDED_PROOF_SUMMARY } from "@/lib/evidence";
import { loadWorkbenchState, type LocalRoundRecord } from "@/lib/storage";

interface OnChainRoundRow {
  id: number;
  title: string;
  phase: number;
  submissionCount: number;
  jurorCount: number;
  winnerSubmissionId: number;
  winningWeightedTotal: number;
}

type RoundsViewMode = "live" | "local" | "error";

export function OverviewBento() {
  const [viewMode, setViewMode] = useState<RoundsViewMode>("live");
  const [loading, setLoading] = useState(true);
  const [rpcError, setRpcError] = useState<string | null>(null);
  const [chainRounds, setChainRounds] = useState<OnChainRoundRow[]>([]);
  const [localRounds, setLocalRounds] = useState<LocalRoundRecord[]>([]);
  const [chairStatus, setChairStatus] = useState<{
    checked: boolean;
    registered: boolean;
    possessionProven: boolean;
    pkBytes: number;
  }>({ checked: false, registered: false, possessionProven: false, pkBytes: 0 });

  const fetchLiveDiana = async () => {
    setLoading(true);
    setRpcError(null);
    try {
      const client = createPublicClient({
        chain: qorechainDiana,
        transport: http(DIANA_EVM_RPC),
      });

      const [count, keyTuple] = await Promise.all([
        client.readContract({
          address: DOCKET_DESK_ADDRESS,
          abi: DOCKET_DESK_ABI,
          functionName: "roundCount",
        }),
        client.readContract({
          address: PQC_KEY_STATUS_PRECOMPILE,
          abi: PQC_KEY_STATUS_4TUPLE_ABI,
          functionName: "pqcKeyStatus",
          args: [DIANA_DEPLOYMENT.participants.chair.evm],
        }),
      ]);

      const [registered, _algoId, pubkey, possessionProven] = keyTuple;
      setChairStatus({
        checked: true,
        registered,
        possessionProven,
        pkBytes: (pubkey.length - 2) / 2,
      });

      const total = Number(count);
      const ids = Array.from({ length: total }, (_, idx) => total - idx).slice(0, 6);
      const rows = await Promise.all(
        ids.map(async (id) => {
          const [round, jurors] = await Promise.all([
            client.readContract({
              address: DOCKET_DESK_ADDRESS,
              abi: DOCKET_DESK_ABI,
              functionName: "getRound",
              args: [BigInt(id)],
            }),
            client.readContract({
              address: DOCKET_DESK_ADDRESS,
              abi: DOCKET_DESK_ABI,
              functionName: "getRoundJurors",
              args: [BigInt(id)],
            }),
          ]);
          return {
            id: Number(round.id),
            title: round.title,
            phase: Number(round.phase),
            submissionCount: Number(round.submissionCount),
            jurorCount: jurors.length,
            winnerSubmissionId: Number(round.winnerSubmissionId),
            winningWeightedTotal: Number(round.winningWeightedTotal),
          };
        })
      );
      setChainRounds(rows);
    } catch (err) {
      setRpcError(
        err instanceof Error
          ? err.message
          : "Unable to query QoreChain Diana EVM RPC."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLocalRounds(loadWorkbenchState().rounds);
    void fetchLiveDiana();
  }, []);

  return (
    <section
      className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-12"
      aria-label="Evaluation rounds and precompile monitors"
    >
      {/* Cell 1 (8 cols): Live Diana Evaluation Rounds */}
      <div className="chassis flex flex-col justify-between gap-4 lg:col-span-8">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-chassis)] pb-3.5">
            <div>
              <h2 className="font-display-docket m-0 text-xl font-bold tracking-[-0.02em] text-[var(--ink-primary)]">
                Diana Evaluation Rounds
              </h2>
              <p className="m-0 mt-0.5 text-sm text-[var(--ink-secondary)]">
                Live state read from{" "}
                <span className="font-mono-docket text-xs text-[var(--brand-teal)]" translate="no">
                  DocketDesk {DOCKET_DESK_ADDRESS.slice(0, 10)}…{DOCKET_DESK_ADDRESS.slice(-6)}
                </span>
              </p>
            </div>

            <div className="seg-trough" role="group" aria-label="Round register view">
              <button
                type="button"
                className="seg-btn"
                aria-pressed={viewMode === "live"}
                onClick={() => setViewMode("live")}
              >
                Live Diana ({chainRounds.length})
              </button>
              <button
                type="button"
                className="seg-btn"
                aria-pressed={viewMode === "local"}
                onClick={() => setViewMode("local")}
              >
                Local Sandbox ({localRounds.length})
              </button>
            </div>
          </div>

          <div className="mt-4" aria-live="polite">
            {viewMode === "live" ? (
              loading ? (
                <div className="flex flex-col gap-3">
                  {[1, 2].map((n) => (
                    <div
                      key={n}
                      className="h-[74px] rounded-[10px] border border-[var(--border-chassis)] bg-[var(--bg-canvas)]/55 animate-pulse motion-reduce:animate-none"
                    />
                  ))}
                  <p className="font-mono-docket m-0 text-xs text-[var(--ink-secondary)]">
                    Querying QoreChain Diana EVM 9800…
                  </p>
                </div>
              ) : rpcError ? (
                <div className="rounded-[10px] border border-[var(--accent-persimmon)]/40 bg-[var(--accent-persimmon-tint)] p-4">
                  <div className="flex items-start gap-2.5">
                    <WarningCircle
                      size={20}
                      weight="bold"
                      className="mt-0.5 shrink-0 text-[var(--accent-persimmon)]"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="m-0 font-semibold text-[var(--ink-primary)]">
                        Diana RPC read failed
                      </p>
                      <p className="m-0 mt-1 text-sm text-[var(--ink-secondary)] break-words">
                        {rpcError}
                      </p>
                      <button
                        type="button"
                        onClick={() => void fetchLiveDiana()}
                        className="btn-pill btn-chassis mt-3 text-sm"
                      >
                        <ArrowsClockwise size={16} weight="bold" aria-hidden="true" />
                        Retry Diana Query
                      </button>
                    </div>
                  </div>
                </div>
              ) : chainRounds.length === 0 ? (
                <div className="rounded-[10px] border border-[var(--border-chassis)] bg-[var(--bg-canvas)]/45 p-5">
                  <p className="m-0 font-semibold text-[var(--ink-primary)]">
                    No on-chain rounds found yet
                  </p>
                  <p className="m-0 mt-1 text-sm text-[var(--ink-secondary)]">
                    Start a local PQ sandbox round or inspect the recorded verification bundle.
                  </p>
                </div>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                  {chainRounds.map((round) => {
                    const isProofRound = round.id === RECORDED_PROOF_SUMMARY.roundId;
                    return (
                      <li key={round.id}>
                        <Link
                          href={`/rounds/${round.id}`}
                          className="group flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--border-chassis)] bg-white p-3.5 transition-[border-color,background-color] duration-150 hover:border-[var(--brand-teal)] hover:bg-[var(--bg-surface)]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono-docket text-xs font-bold text-[var(--brand-teal)]">
                                ROUND #{round.id}
                              </span>
                              <span
                                className={
                                  round.phase === 3
                                    ? "inline-flex items-center gap-1 rounded-full bg-[var(--verified-mint-tint)] px-2.5 py-0.5 text-xs font-semibold text-[var(--verified-mint)]"
                                    : "inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ink-primary)]"
                                }
                              >
                                <CheckCircle size={13} weight="bold" aria-hidden="true" />
                                {PHASE_LABELS[round.phase] ?? `Phase ${round.phase}`}
                              </span>
                              {isProofRound ? (
                                <span className="font-mono-docket rounded-full border border-[var(--brand-teal)]/35 px-2 py-0.5 text-[11px] font-bold text-[var(--brand-teal)]">
                                  VERIFIED PROOF BUNDLE
                                </span>
                              ) : null}
                            </div>
                            <p className="font-display-docket m-0 mt-1 text-base font-semibold text-[var(--ink-primary)]">
                              {round.title}
                            </p>
                            <p className="font-mono-docket m-0 mt-0.5 text-xs text-[var(--ink-secondary)]">
                              {round.jurorCount} jurors · {round.submissionCount} dual-sealed submissions
                              {round.phase === 3
                                ? ` · Winner SUB-0${round.winnerSubmissionId} (${round.winningWeightedTotal.toLocaleString("en-US")} pts)`
                                : ""}
                            </p>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-[var(--brand-teal)]">
                            Inspect
                            <ArrowRight size={16} weight="bold" aria-hidden="true" />
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )
            ) : localRounds.length === 0 ? (
              <div className="rounded-[10px] border border-[var(--border-chassis)] bg-[var(--bg-canvas)]/45 p-5">
                <div className="flex items-start gap-3">
                  <FolderOpen
                    size={22}
                    weight="bold"
                    className="mt-0.5 shrink-0 text-[var(--ink-secondary)]"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="m-0 font-semibold text-[var(--ink-primary)]">
                      No local browser rounds created yet
                    </p>
                    <p className="m-0 mt-1 text-sm text-[var(--ink-secondary)]">
                      Create an interactive round in the Evaluation Workbench to seal proposals with real ML-KEM-1024 keys, commit ML-DSA-87 ballots, and export a verifiable Audit Bundle JSON without installing a wallet.
                    </p>
                    <Link href="/rounds" className="btn-pill btn-teal mt-3.5 text-sm">
                      Create Interactive Round
                      <ArrowRight size={16} weight="bold" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </div>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                {localRounds.map((round) => (
                  <li key={round.id}>
                    <Link
                      href={`/rounds/${round.id}`}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--border-chassis)] bg-white p-3.5 transition-[border-color] duration-150 hover:border-[var(--brand-teal)]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-docket text-xs font-bold text-[var(--accent-persimmon)]">
                            LOCAL PQ SANDBOX
                          </span>
                          <span className="rounded-full bg-[var(--bg-well)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ink-primary)]">
                            {PHASE_LABELS[round.phase]}
                          </span>
                        </div>
                        <p className="font-display-docket m-0 mt-1 text-base font-semibold text-[var(--ink-primary)]">
                          {round.title}
                        </p>
                        <p className="font-mono-docket m-0 mt-0.5 text-xs text-[var(--ink-secondary)]">
                          {round.jurors.length} jurors · {round.submissions.length} submissions · {round.ballots.length} ballots
                        </p>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-[var(--brand-teal)]">
                        Open Workbench
                        <ArrowRight size={16} weight="bold" aria-hidden="true" />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-chassis)] pt-3.5">
          <span className="font-mono-docket text-xs text-[var(--ink-secondary)]">
            7 Diana identities registered with ML-DSA-87 PoP + ML-KEM-1024
          </span>
          <Link href="/rounds" className="btn-pill btn-teal text-sm">
            Open Evaluation Workbench
            <ArrowRight size={16} weight="bold" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Right Column (4 cols): Cell 2 (Precompile Readiness) + Cell 3 (Verify & Attack Lab) */}
      <div className="flex flex-col gap-5 lg:col-span-4">
        {/* Cell 2: Precompile Gates */}
        <div className="chassis flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display-docket m-0 text-lg font-bold tracking-[-0.02em] text-[var(--ink-primary)]">
              Diana Precompile Gates
            </h2>
            <Cpu size={20} weight="bold" className="text-[var(--brand-teal)]" aria-hidden="true" />
          </div>

          <dl className="m-0 flex flex-col gap-2.5 text-sm">
            <div className="rounded-[8px] border border-[var(--border-chassis)] bg-white p-2.5">
              <dt className="font-mono-docket text-xs font-bold text-[var(--brand-teal)]">
                0x…0a01 · pqcVerify
              </dt>
              <dd className="m-0 mt-1 text-xs text-[var(--ink-secondary)]">
                Verifies every 4,627 B ML-DSA-87 signature on chain before mutating round or ballot state.
              </dd>
              <dd className="font-mono-docket m-0 mt-1 text-[11px] text-[var(--ink-primary)] break-all">
                {PQC_VERIFY_PRECOMPILE}
              </dd>
            </div>

            <div className="rounded-[8px] border border-[var(--border-chassis)] bg-white p-2.5">
              <dt className="font-mono-docket flex items-center justify-between gap-2 text-xs font-bold text-[var(--verified-mint)]">
                <span>0x…0a02 · pqcKeyStatus</span>
                {chairStatus.checked ? (
                  <span className="rounded-full bg-[var(--verified-mint-tint)] px-2 py-0.5 text-[11px]">
                    {chairStatus.possessionProven ? "LIVE PoP TRUE" : "CHECK FAILED"}
                  </span>
                ) : (
                  <span className="text-[var(--ink-secondary)]">Checking…</span>
                )}
              </dt>
              <dd className="m-0 mt-1 text-xs text-[var(--ink-secondary)]">
                4-tuple ABI enforcing <code className="font-mono-docket">possessionProven == true</code> and 2,592 B ML-DSA-87 pubkeys.
              </dd>
              {chairStatus.checked ? (
                <dd className="font-mono-docket m-0 mt-1 text-[11px] text-[var(--ink-primary)]">
                  Chair check: registered={String(chairStatus.registered)}, pk={chairStatus.pkBytes} B, pop={String(chairStatus.possessionProven)}
                </dd>
              ) : null}
            </div>
          </dl>

          <a
            href={`${DIANA_EXPLORER_URL}/address/${DOCKET_DESK_ADDRESS}`}
            target="_blank"
            rel="noreferrer"
            className="font-mono-docket inline-flex items-center gap-1.5 text-xs font-bold text-[var(--brand-teal)] underline underline-offset-4 hover:text-[var(--brand-teal-hover)]"
          >
            View DocketDesk on QoreChain Explorer
            <ArrowRight size={14} weight="bold" aria-hidden="true" />
          </a>
        </div>

        {/* Cell 3: Audit & Attack Lab Dock */}
        <div className="chassis flex flex-1 flex-col justify-between gap-3.5">
          <div>
            <h2 className="font-display-docket m-0 text-lg font-bold tracking-[-0.02em] text-[var(--ink-primary)]">
              Zero-Trust Proof &amp; Attack Lab
            </h2>
            <p className="m-0 mt-1.5 text-sm text-[var(--ink-secondary)]">
              Recompute all 6 ML-DSA-87 ballots and QoreSeal envelope hashes against live Diana state, or fire 5 adversarial refusal drills.
            </p>
          </div>

          <div className="flex flex-col gap-2.5">
            <Link
              href="/verify"
              className="btn-pill btn-chassis w-full justify-between text-sm"
            >
              <span className="inline-flex items-center gap-2">
                <ShieldCheck size={18} weight="bold" className="text-[var(--verified-mint)]" aria-hidden="true" />
                Verify Audit Bundle (31/31)
              </span>
              <ArrowRight size={16} weight="bold" aria-hidden="true" />
            </Link>

            <Link
              href="/lab"
              className="btn-pill btn-chassis w-full justify-between text-sm"
            >
              <span className="inline-flex items-center gap-2">
                <ShieldWarning size={18} weight="bold" className="text-[var(--accent-persimmon)]" aria-hidden="true" />
                Run 5 Q-Day Attack Drills
              </span>
              <ArrowRight size={16} weight="bold" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

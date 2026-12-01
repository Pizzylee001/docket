"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  CheckCircle,
  Key,
  MagnifyingGlass,
  Plus,
  Trash,
  Wallet,
  WarningCircle,
} from "@phosphor-icons/react";
import { generateSealKeys } from "@qorechain/qoreseal";
import { mldsa87 } from "@qorechain/pqc";
import { bytesToHex, createPublicClient, http, isAddress, type Address } from "viem";
import {
  DIANA_EVM_RPC,
  DOCKET_DESK_ABI,
  PHASE_LABELS,
  PQC_KEY_STATUS_4TUPLE_ABI,
  PQC_KEY_STATUS_PRECOMPILE,
  qorechainDiana,
} from "@/lib/chain";
import { DIANA_DEPLOYMENT, DOCKET_DESK_ADDRESS, RECORDED_PROOF_SUMMARY } from "@/lib/evidence";
import {
  loadWorkbenchState,
  saveWorkbenchState,
  type LocalParticipantKey,
  type LocalRoundRecord,
} from "@/lib/storage";

interface ChainRoundSummary {
  id: number;
  title: string;
  phase: number;
  submissionCount: number;
  jurorCount: number;
  winnerSubmissionId: number;
  winningWeightedTotal: number;
  rubricAxes: readonly [string, string, string];
  rubricWeights: readonly [number, number, number];
}

interface KeyCheckResult {
  evmAddress: string;
  qorAddress: string;
  registered: boolean;
  algorithmId: number;
  pkBytes: number;
  possessionProven: boolean;
  kemFound: boolean;
  kemAlgorithm: string;
  error?: string;
}

function makeLocalKey(
  role: string,
  label: string,
  evmAddress: Address,
  qorAddress: string
): LocalParticipantKey {
  const dsa = mldsa87.keygen();
  const seal = generateSealKeys();
  return {
    role,
    label,
    evmAddress,
    qorAddress,
    mldsaPublicKeyHex: bytesToHex(dsa.publicKey),
    mldsaSecretKeyHex: bytesToHex(dsa.secretKey),
    sealSeedHex: bytesToHex(seal.seed),
    mlkemPublicKeyHex: bytesToHex(seal.mlkemPublicKey),
    x25519PublicKeyHex: bytesToHex(seal.x25519PublicKey),
    possessionProvenOnChain: true,
  };
}

export function RoundsDirectory() {
  const router = useRouter();
  const [chainRounds, setChainRounds] = useState<ChainRoundSummary[]>([]);
  const [localRounds, setLocalRounds] = useState<LocalRoundRecord[]>([]);
  const [loadingChain, setLoadingChain] = useState(true);
  const [chainError, setChainError] = useState<string | null>(null);

  // Create Round Form state
  const [title, setTitle] = useState("QoreChain Post-Quantum Grant Cycle: Local Run");
  const [axis1, setAxis1] = useState("PQ Soundness");
  const [axis2, setAxis2] = useState("Architecture");
  const [axis3, setAxis3] = useState("Reproducibility");
  const [w1, setW1] = useState(40);
  const [w2, setW2] = useState(35);
  const [w3, setW3] = useState(25);
  const [formError, setFormError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Live 0x0a02 + KEM Registry probe
  const [probeEvm, setProbeEvm] = useState<string>(DIANA_DEPLOYMENT.participants.juror1.evm);
  const [probeQor, setProbeQor] = useState<string>(DIANA_DEPLOYMENT.participants.juror1.cosmos);
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<KeyCheckResult | null>(null);

  // QoreX optional wallet state
  const [qorexStatus, setQorexStatus] = useState<string>("Not connected");

  useEffect(() => {
    setLocalRounds(loadWorkbenchState().rounds);
    const loadChain = async () => {
      setLoadingChain(true);
      setChainError(null);
      try {
        const client = createPublicClient({
          chain: qorechainDiana,
          transport: http(DIANA_EVM_RPC),
        });
        const count = Number(
          await client.readContract({
            address: DOCKET_DESK_ADDRESS,
            abi: DOCKET_DESK_ABI,
            functionName: "roundCount",
          })
        );
        const ids = Array.from({ length: count }, (_, idx) => count - idx);
        const rows = await Promise.all(
          ids.map(async (id) => {
            const [r, jurors] = await Promise.all([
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
              id: Number(r.id),
              title: r.title,
              phase: Number(r.phase),
              submissionCount: Number(r.submissionCount),
              jurorCount: jurors.length,
              winnerSubmissionId: Number(r.winnerSubmissionId),
              winningWeightedTotal: Number(r.winningWeightedTotal),
              rubricAxes: r.rubricAxes,
              rubricWeights: [
                Number(r.rubricWeights[0]),
                Number(r.rubricWeights[1]),
                Number(r.rubricWeights[2]),
              ] as const,
            };
          })
        );
        setChainRounds(rows);
      } catch (err) {
        setChainError(
          err instanceof Error ? err.message : "Could not load Diana rounds."
        );
      } finally {
        setLoadingChain(false);
      }
    };
    void loadChain();
  }, []);

  const weightSum = Number(w1) + Number(w2) + Number(w3);

  const handleConnectQoreX = async () => {
    const win = window as unknown as {
      qorex?: {
        enable?: (chainId: string) => Promise<void>;
        getKey?: (chainId: string) => Promise<{ bech32Address?: string }>;
      };
    };
    if (!win.qorex?.enable || !win.qorex?.getKey) {
      setQorexStatus(
        "QoreX extension not detected in this browser. Local PQ workbench works with zero wallet install."
      );
      return;
    }
    try {
      await win.qorex.enable("qorechain-diana");
      const key = await win.qorex.getKey("qorechain-diana");
      if (key?.bech32Address) {
        setQorexStatus(`Connected: ${key.bech32Address}`);
        setProbeQor(key.bech32Address);
      } else {
        setQorexStatus("QoreX enabled, no address returned.");
      }
    } catch (err) {
      setQorexStatus(
        err instanceof Error ? `QoreX refused: ${err.message}` : "QoreX connection canceled."
      );
    }
  };

  const handleProbeDianaKey = async (evmInput = probeEvm, qorInput = probeQor) => {
    if (!isAddress(evmInput)) {
      setProbeResult({
        evmAddress: evmInput,
        qorAddress: qorInput,
        registered: false,
        algorithmId: 0,
        pkBytes: 0,
        possessionProven: false,
        kemFound: false,
        kemAlgorithm: "none",
        error: "Enter a valid 0x EVM address before checking 0x0a02.",
      });
      return;
    }
    setProbing(true);
    try {
      const client = createPublicClient({
        chain: qorechainDiana,
        transport: http(DIANA_EVM_RPC),
      });
      const [keyTuple, kemRes] = await Promise.all([
        client.readContract({
          address: PQC_KEY_STATUS_PRECOMPILE,
          abi: PQC_KEY_STATUS_4TUPLE_ABI,
          functionName: "pqcKeyStatus",
          args: [evmInput as Address],
        }),
        qorInput.startsWith("qor1")
          ? fetch(`/api/lcd/qorechain/pqc/v1/kem/${encodeURIComponent(qorInput)}`)
              .then((r) => r.json())
              .catch(() => ({ found: false }))
          : Promise.resolve({ found: false }),
      ]);
      const [registered, algorithmId, pubkey, possessionProven] = keyTuple;
      setProbeResult({
        evmAddress: evmInput,
        qorAddress: qorInput,
        registered,
        algorithmId: Number(algorithmId),
        pkBytes: (pubkey.length - 2) / 2,
        possessionProven,
        kemFound: Boolean(kemRes?.found),
        kemAlgorithm: kemRes?.key?.algorithm_name || "not registered",
      });
    } catch (err) {
      setProbeResult({
        evmAddress: evmInput,
        qorAddress: qorInput,
        registered: false,
        algorithmId: 0,
        pkBytes: 0,
        possessionProven: false,
        kemFound: false,
        kemAlgorithm: "error",
        error: err instanceof Error ? err.message : "Failed to query Diana.",
      });
    } finally {
      setProbing(false);
    }
  };

  const handleCreateRound = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmed = title.trim();
    if (trimmed.length < 4) {
      setFormError("Round title must be at least 4 characters.");
      return;
    }
    if (!axis1.trim() || !axis2.trim() || !axis3.trim()) {
      setFormError("Provide all 3 rubric axis labels.");
      return;
    }
    if (weightSum !== 100 || w1 <= 0 || w2 <= 0 || w3 <= 0) {
      setFormError(`Rubric weights must be positive integers summing to 100 (currently ${weightSum}).`);
      return;
    }

    setCreating(true);
    window.setTimeout(() => {
      try {
        const state = loadWorkbenchState();
        const numericId = 100 + state.rounds.length + 1;
        const roundId = `local-${numericId}`;
        const p = DIANA_DEPLOYMENT.participants;

        const newRound: LocalRoundRecord = {
          id: roundId,
          numericRoundId: numericId,
          source: "local-sandbox",
          title: trimmed,
          rubricAxes: [axis1.trim(), axis2.trim(), axis3.trim()],
          rubricWeights: [Number(w1), Number(w2), Number(w3)],
          phase: 0,
          chair: makeLocalKey("chair", "Evaluation Chair", p.chair.evm, p.chair.cosmos),
          auditor: makeLocalKey("auditor", "Independent Auditor", p.auditor.evm, p.auditor.cosmos),
          jurors: [
            makeLocalKey("juror1", "Juror 1", p.juror1.evm, p.juror1.cosmos),
            makeLocalKey("juror2", "Juror 2", p.juror2.evm, p.juror2.cosmos),
            makeLocalKey("juror3", "Juror 3", p.juror3.evm, p.juror3.cosmos),
          ],
          submissions: [],
          ballots: [],
          winnerSubmissionId: 0,
          winningWeightedTotal: 0,
          createdAt: new Date().toISOString(),
        };

        const next = { version: 1 as const, rounds: [newRound, ...state.rounds] };
        saveWorkbenchState(next);
        setLocalRounds(next.rounds);
        router.push(`/rounds/${roundId}`);
      } finally {
        setCreating(false);
      }
    }, 20);
  };

  const handleDeleteLocalRound = (id: string) => {
    const state = loadWorkbenchState();
    const next = {
      version: 1 as const,
      rounds: state.rounds.filter((r) => r.id !== id),
    };
    saveWorkbenchState(next);
    setLocalRounds(next.rounds);
  };

  return (
    <div className="container-docket flex flex-col gap-6">
      {/* Header Row */}
      <section className="boot-in flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display-docket m-0 text-[clamp(2rem,3.4vw,2.75rem)] font-bold leading-[1.08] tracking-[-0.03em] text-[var(--ink-primary)] text-balance">
            Evaluation Rounds Workbench
          </h1>
          <p className="m-0 mt-2 max-w-[64ch] text-[var(--ink-secondary)]">
            Inspect live rounds settled on QoreChain Diana, verify juror ML-DSA-87 Proof-of-Possession and ML-KEM-1024 keys, or launch an interactive double-blind round in the browser with real post-quantum cryptography.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleConnectQoreX()}
          className="btn-pill btn-chassis text-sm"
        >
          <Wallet size={18} weight="bold" aria-hidden="true" />
          Connect QoreX
        </button>
      </section>

      {qorexStatus !== "Not connected" ? (
        <div
          className="font-mono-docket rounded-[10px] border border-[var(--border-chassis)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs text-[var(--ink-primary)]"
          aria-live="polite"
        >
          QoreX status: {qorexStatus}
        </div>
      ) : null}

      {/* Main Split: Left = Existing Live + Local Rounds | Right = Create Round + Key Gate Checker */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-7">
          {/* Live Diana Rounds */}
          <section className="chassis">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-chassis)] pb-3">
              <h2 className="font-display-docket m-0 text-xl font-bold tracking-[-0.02em]">
                Live QoreChain Diana Rounds
              </h2>
              <span className="font-mono-docket text-xs text-[var(--brand-teal)]" translate="no">
                DocketDesk {DOCKET_DESK_ADDRESS.slice(0, 8)}…{DOCKET_DESK_ADDRESS.slice(-6)}
              </span>
            </div>

            <div className="mt-4">
              {loadingChain ? (
                <p className="font-mono-docket m-0 text-xs text-[var(--ink-secondary)]">
                  Loading live rounds from QoreChain Diana…
                </p>
              ) : chainError ? (
                <div className="rounded-[8px] border border-[var(--accent-persimmon)]/40 bg-[var(--accent-persimmon-tint)] p-3.5 text-sm">
                  {chainError}
                </div>
              ) : chainRounds.length === 0 ? (
                <p className="m-0 text-sm text-[var(--ink-secondary)]">
                  No rounds recorded on contract yet.
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-3 p-0">
                  {chainRounds.map((round) => (
                    <li key={round.id}>
                      <Link
                        href={`/rounds/${round.id}`}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--border-chassis)] bg-white p-4 transition-[border-color] duration-150 hover:border-[var(--brand-teal)]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-docket text-xs font-bold text-[var(--brand-teal)]">
                              DIANA ROUND #{round.id}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--verified-mint-tint)] px-2.5 py-0.5 text-xs font-semibold text-[var(--verified-mint)]">
                              <CheckCircle size={13} weight="bold" aria-hidden="true" />
                              {PHASE_LABELS[round.phase] ?? `Phase ${round.phase}`}
                            </span>
                            {round.id === RECORDED_PROOF_SUMMARY.roundId ? (
                              <span className="font-mono-docket rounded-full border border-[var(--brand-teal)]/40 px-2 py-0.5 text-[11px] font-bold text-[var(--brand-teal)]">
                                FULL BUNDLE ATTACHED
                              </span>
                            ) : null}
                          </div>
                          <h3 className="font-display-docket m-0 mt-1.5 text-base font-semibold text-[var(--ink-primary)]">
                            {round.title}
                          </h3>
                          <p className="font-mono-docket m-0 mt-1 text-xs text-[var(--ink-secondary)]">
                            Rubric: {round.rubricAxes[0]} ({round.rubricWeights[0]}%) · {round.rubricAxes[1]} ({round.rubricWeights[1]}%) · {round.rubricAxes[2]} ({round.rubricWeights[2]}%)
                          </p>
                          <p className="font-mono-docket m-0 mt-0.5 text-xs text-[var(--ink-secondary)]">
                            {round.jurorCount} jurors · {round.submissionCount} submissions
                            {round.phase === 3
                              ? ` · Winner SUB-0${round.winnerSubmissionId} (${round.winningWeightedTotal.toLocaleString("en-US")} weighted pts)`
                              : ""}
                          </p>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-[var(--brand-teal)]">
                          Open Round
                          <ArrowRight size={16} weight="bold" aria-hidden="true" />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Local Interactive PQ Rounds */}
          <section className="chassis">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-chassis)] pb-3">
              <h2 className="font-display-docket m-0 text-xl font-bold tracking-[-0.02em]">
                Your Interactive Browser Rounds
              </h2>
              <span className="font-mono-docket text-xs text-[var(--ink-secondary)]">
                Persisted locally · Real ML-KEM-1024 + ML-DSA-87
              </span>
            </div>

            <div className="mt-4">
              {localRounds.length === 0 ? (
                <div className="rounded-[10px] border border-[var(--border-chassis)] bg-[var(--bg-canvas)]/45 p-4 text-sm text-[var(--ink-secondary)]">
                  Create a round on the right to seal your own blinded proposal, test juror Channel 02 decryption refusal, sign ML-DSA-87 ballots, and export a verifiable Audit Bundle JSON.
                </div>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-3 p-0">
                  {localRounds.map((round) => (
                    <li
                      key={round.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--border-chassis)] bg-white p-4"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-docket text-xs font-bold text-[var(--accent-persimmon)]">
                            {round.id.toUpperCase()}
                          </span>
                          <span className="rounded-full bg-[var(--bg-well)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ink-primary)]">
                            {PHASE_LABELS[round.phase]}
                          </span>
                        </div>
                        <p className="font-display-docket m-0 mt-1 text-base font-semibold text-[var(--ink-primary)]">
                          {round.title}
                        </p>
                        <p className="font-mono-docket m-0 mt-0.5 text-xs text-[var(--ink-secondary)]">
                          {round.submissions.length} submissions · {round.ballots.length} ballots
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/rounds/${round.id}`}
                          className="btn-pill btn-teal text-xs"
                        >
                          Resume Desk
                          <ArrowRight size={14} weight="bold" aria-hidden="true" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => handleDeleteLocalRound(round.id)}
                          aria-label={`Delete local round ${round.title}`}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-chassis)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:border-[var(--accent-persimmon)] hover:text-[var(--accent-persimmon)]"
                        >
                          <Trash size={17} weight="bold" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>

        {/* Right Column: Create New Round + Live 0x0a02 & KEM Key Checker */}
        <div className="flex flex-col gap-6 lg:col-span-5">
          {/* Create Round Form */}
          <section className="chassis">
            <h2 className="font-display-docket m-0 text-xl font-bold tracking-[-0.02em]">
              Create Double-Blind Round
            </h2>
            <p className="m-0 mt-1 text-sm text-[var(--ink-secondary)]">
              Generates fresh NIST ML-DSA-87 + ML-KEM-1024 + X25519 committee keys locally so you can test all 5 stages end-to-end.
            </p>

            <form onSubmit={handleCreateRound} className="mt-4 flex flex-col gap-3.5" noValidate>
              <div>
                <label
                  htmlFor="round-title"
                  className="mb-1 block text-sm font-semibold text-[var(--ink-primary)]"
                >
                  Round Title
                </label>
                <input
                  id="round-title"
                  name="title"
                  type="text"
                  autoComplete="off"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="QoreChain Privacy Grants: Cycle 02…"
                  className="docket-input"
                  aria-invalid={Boolean(formError && title.trim().length < 4)}
                />
              </div>

              <fieldset className="m-0 border-0 p-0">
                <legend className="mb-1.5 text-sm font-semibold text-[var(--ink-primary)]">
                  Weighted Rubric Axes (Sum:{" "}
                  <span
                    className={
                      weightSum === 100
                        ? "font-mono-docket text-[var(--verified-mint)]"
                        : "font-mono-docket text-[var(--accent-persimmon)]"
                    }
                  >
                    {weightSum}/100
                  </span>
                  )
                </legend>
                <div className="flex flex-col gap-2">
                  {[
                    { id: "axis-1", label: axis1, setLabel: setAxis1, weight: w1, setWeight: setW1, num: 1 },
                    { id: "axis-2", label: axis2, setLabel: setAxis2, weight: w2, setWeight: setW2, num: 2 },
                    { id: "axis-3", label: axis3, setLabel: setAxis3, weight: w3, setWeight: setW3, num: 3 },
                  ].map((item) => (
                    <div key={item.id} className="grid grid-cols-[minmax(0,1fr)_88px] gap-2">
                      <input
                        id={item.id}
                        aria-label={`Rubric axis ${item.num} name`}
                        type="text"
                        autoComplete="off"
                        value={item.label}
                        onChange={(e) => item.setLabel(e.target.value)}
                        className="docket-input text-sm"
                      />
                      <input
                        id={`${item.id}-weight`}
                        aria-label={`Rubric axis ${item.num} weight`}
                        type="number"
                        min={1}
                        max={98}
                        value={item.weight}
                        onChange={(e) => item.setWeight(Number(e.target.value))}
                        className="docket-input font-mono-docket text-sm"
                      />
                    </div>
                  ))}
                </div>
              </fieldset>

              {formError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-[8px] border border-[var(--accent-persimmon)]/40 bg-[var(--accent-persimmon-tint)] p-3 text-sm text-[var(--accent-persimmon)]"
                >
                  <WarningCircle size={18} weight="bold" className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              ) : null}

              <button
                type="submit"
                disabled={creating}
                className="btn-pill btn-teal mt-1 w-full"
              >
                <Plus size={18} weight="bold" aria-hidden="true" />
                {creating ? "Generating PQ Committee Keys…" : "Launch Interactive Round"}
              </button>
            </form>
          </section>

          {/* Live Diana 0x0a02 + KEM Key Eligibility Probe */}
          <section className="chassis">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display-docket m-0 text-lg font-bold tracking-[-0.02em]">
                Live Juror Key Eligibility Gate
              </h2>
              <Key size={19} weight="bold" className="text-[var(--brand-teal)]" aria-hidden="true" />
            </div>
            <p className="m-0 mt-1 text-sm text-[var(--ink-secondary)]">
              Check any Diana address against precompile <code className="font-mono-docket">0x…0a02</code> (4-tuple <code className="font-mono-docket">possessionProven</code>) and the ML-KEM-1024 registry.
            </p>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  const j = DIANA_DEPLOYMENT.participants.juror1;
                  setProbeEvm(j.evm);
                  setProbeQor(j.cosmos);
                  void handleProbeDianaKey(j.evm, j.cosmos);
                }}
                className="btn-pill btn-chassis !min-h-[36px] !px-3.5 !text-xs"
              >
                Check Diana Juror 1
              </button>
              <button
                type="button"
                onClick={() => {
                  const dead = "0x000000000000000000000000000000000000dEaD";
                  setProbeEvm(dead);
                  setProbeQor("");
                  void handleProbeDianaKey(dead, "");
                }}
                className="btn-pill btn-chassis !min-h-[36px] !px-3.5 !text-xs"
              >
                Check Unregistered 0x…dEaD
              </button>
            </div>

            <div className="mt-3 flex flex-col gap-2.5">
              <div>
                <label
                  htmlFor="probe-evm"
                  className="mb-1 block text-xs font-semibold text-[var(--ink-primary)]"
                >
                  EVM Address (0x…)
                </label>
                <input
                  id="probe-evm"
                  type="text"
                  spellCheck={false}
                  autoComplete="off"
                  value={probeEvm}
                  onChange={(e) => setProbeEvm(e.target.value)}
                  className="docket-input font-mono-docket text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="probe-qor"
                  className="mb-1 block text-xs font-semibold text-[var(--ink-primary)]"
                >
                  Cosmos Address (qor1… for ML-KEM-1024 lookup)
                </label>
                <input
                  id="probe-qor"
                  type="text"
                  spellCheck={false}
                  autoComplete="off"
                  value={probeQor}
                  onChange={(e) => setProbeQor(e.target.value)}
                  placeholder="qor1…"
                  className="docket-input font-mono-docket text-xs"
                />
              </div>

              <button
                type="button"
                disabled={probing}
                onClick={() => void handleProbeDianaKey()}
                className="btn-pill btn-chassis w-full text-sm"
              >
                <MagnifyingGlass size={16} weight="bold" aria-hidden="true" />
                {probing ? "Querying Diana…" : "Check 0x…0a02 & KEM Registry"}
              </button>
            </div>

            {probeResult ? (
              <div className="display-bay font-mono-docket mt-3.5 text-xs" aria-live="polite">
                {probeResult.error ? (
                  <p className="m-0 text-[var(--display-persimmon)]">{probeResult.error}</p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--ink-bay-muted)]">ELIGIBILITY:</span>
                      <span
                        className={
                          probeResult.registered && probeResult.possessionProven
                            ? "font-bold text-[var(--display-teal)]"
                            : "font-bold text-[var(--display-persimmon)]"
                        }
                      >
                        {probeResult.registered && probeResult.possessionProven
                          ? "ADMITTED (PoP VERIFIED)"
                          : "REFUSED (NoPqcKey / Unproven)"}
                      </span>
                    </div>
                    <div>
                      0x0a02: registered={String(probeResult.registered)} · algo={probeResult.algorithmId} · pk={probeResult.pkBytes} B · pop={String(probeResult.possessionProven)}
                    </div>
                    <div>
                      KEM REGISTRY: found={String(probeResult.kemFound)} ({probeResult.kemAlgorithm})
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}

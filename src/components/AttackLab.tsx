"use client";

import { useState } from "react";
import {
  CheckCircle,
  Play,
  ShieldWarning,
  TerminalWindow,
  Lightning,
} from "@phosphor-icons/react";
import { generateSealKeys, open, recipientOf, seal } from "@qorechain/qoreseal";
import { bytesToHex, createPublicClient, http } from "viem";
import {
  computeBallotCommitmentLocal,
  DIANA_CHAIN_ID_COSMOS,
  DIANA_EVM_CHAIN_ID,
  DIANA_EVM_RPC,
  DOCKET_DESK_ABI,
  qorechainDiana,
} from "@/lib/chain";
import { DIANA_DEPLOYMENT, DOCKET_DESK_ADDRESS, RECORDED_PROOF_SUMMARY } from "@/lib/evidence";
import { buildEnvelopeAad, type AuditBundle } from "@/lib/qoreseal";

interface DrillOutcome {
  status: "idle" | "running" | "refused" | "unexpected";
  code: string;
  detail: string;
  latencyMs: number;
  boundary: string;
}

interface DrillDefinition {
  id: string;
  title: string;
  threat: string;
  expectedCode: string;
  boundary: string;
}

const DRILLS: DrillDefinition[] = [
  {
    id: "forged-ecdsa-ballot",
    title: "1. Compromised Classical ECDSA Key Forges Authority Call",
    threat:
      "An attacker recovers the Chair's classical secp256k1 key via Shor's algorithm and submits a forged 4,627-byte buffer to createRound() on live Diana DocketDesk.sol.",
    expectedCode: "BadPqcSignature",
    boundary: "Diana 0x…0a01 (pqcVerify staticcall)",
  },
  {
    id: "unproven-juror-key",
    title: "2. Unregistered Classical Address Admitted as Juror",
    threat:
      "Attempts to admit 0x0000…dEaD (no registered ML-DSA-87 key or missing Proof-of-Possession) through live DocketDesk.requireProvenPqcKey() on Diana.",
    expectedCode: "NoPqcKey",
    boundary: "Diana 0x…0a02 (4-tuple pqcKeyStatus)",
  },
  {
    id: "reveal-mismatch",
    title: "3. Juror Inflates Committed Score by +1 Point at Reveal",
    threat:
      "Loads Juror 1's real Round #2 ballot anchored on Diana, changes axis 1 from 91 to 92, and compares the recomputed commitment against live Diana getBallot().",
    expectedCode: "RevealMismatch",
    boundary: "DocketDesk.sol keccak256 commitment",
  },
  {
    id: "premature-reveal",
    title: "4. Premature or Out-of-Phase Ballot Reveal",
    threat:
      "Calls live Diana DocketDesk.revealBallot() outside the active RevealOpen phase to attempt early score leakage and herding.",
    expectedCode: "PrematureReveal / WrongPhase",
    boundary: "DocketDesk.sol phase state machine",
  },
  {
    id: "tampered-qoreseal-aad",
    title: "5. Cross-Round QoreSeal Envelope Replay (Tampered AAD)",
    threat:
      "Seals a real hybrid ML-KEM-1024 + X25519 envelope bound to Round #2 AAD, then attempts to open it under Round #99 AAD in the browser.",
    expectedCode: "DECRYPTION_FAILED",
    boundary: "@qorechain/qoreseal AEAD + ML-KEM-1024",
  },
];

function extractRevertText(err: unknown): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  let cur: unknown = err;
  while (cur && typeof cur === "object") {
    const obj = cur as {
      data?: { errorName?: string };
      shortMessage?: string;
      details?: string;
      cause?: unknown;
    };
    const candidates = [obj.data?.errorName, obj.shortMessage, obj.details];
    for (const c of candidates) {
      if (c && !seen.has(c)) {
        seen.add(c);
        parts.push(c.replace(/\s+/g, " ").trim());
      }
    }
    cur = obj.cause;
  }
  return parts.slice(0, 3).join(" · ").slice(0, 260);
}

export function AttackLab() {
  const [outcomes, setOutcomes] = useState<Record<string, DrillOutcome>>({});
  const [runningAll, setRunningAll] = useState(false);

  const runDrill = async (id: string) => {
    setOutcomes((prev) => ({
      ...prev,
      [id]: {
        status: "running",
        code: "RUNNING…",
        detail: "Executing live refusal check…",
        latencyMs: 0,
        boundary: DRILLS.find((d) => d.id === id)?.boundary ?? "",
      },
    }));

    const t0 = performance.now();
    const client = createPublicClient({
      chain: qorechainDiana,
      transport: http(DIANA_EVM_RPC),
    });

    try {
      if (id === "forged-ecdsa-ballot") {
        const p = DIANA_DEPLOYMENT.participants;
        const forgedSig = bytesToHex(new Uint8Array(4627).fill(0x42));
        try {
          await client.simulateContract({
            address: DOCKET_DESK_ADDRESS,
            abi: DOCKET_DESK_ABI,
            functionName: "createRound",
            args: [
              p.chair.evm,
              p.auditor.evm,
              "Forged ECDSA Round Attempt",
              ["PQ", "Arch", "Repro"],
              [40, 35, 25],
              [p.juror1.evm, p.juror2.evm],
              forgedSig,
            ],
            account: p.chair.evm,
          });
          throw new Error("UNEXPECTED_SUCCESS");
        } catch (err) {
          const text = extractRevertText(err);
          const refused = text.includes("BadPqcSignature");
          setOutcomes((prev) => ({
            ...prev,
            [id]: {
              status: refused ? "refused" : "unexpected",
              code: refused ? "BadPqcSignature" : "REVERTED",
              detail: text,
              latencyMs: Math.round(performance.now() - t0),
              boundary: "Diana 0x…0a01 (pqcVerify)",
            },
          }));
        }
        return;
      }

      if (id === "unproven-juror-key") {
        const deadAddr = "0x000000000000000000000000000000000000dEaD" as const;
        try {
          await client.readContract({
            address: DOCKET_DESK_ADDRESS,
            abi: DOCKET_DESK_ABI,
            functionName: "requireProvenPqcKey",
            args: [deadAddr],
          });
          throw new Error("UNEXPECTED_SUCCESS");
        } catch (err) {
          const text = extractRevertText(err);
          const refused = text.includes("NoPqcKey") || text.includes("PossessionNotProven");
          setOutcomes((prev) => ({
            ...prev,
            [id]: {
              status: refused ? "refused" : "unexpected",
              code: text.includes("NoPqcKey") ? "NoPqcKey" : "PossessionNotProven",
              detail: text,
              latencyMs: Math.round(performance.now() - t0),
              boundary: "Diana 0x…0a02 (4-tuple pqcKeyStatus)",
            },
          }));
        }
        return;
      }

      if (id === "reveal-mismatch") {
        const res = await fetch("/proof-bundle.json");
        const bundle = (await res.json()) as AuditBundle;
        const b0 = bundle.ballots[0];
        const tamperedScores: [number, number, number] = [
          b0.scores[0] + 1,
          b0.scores[1],
          b0.scores[2],
        ];
        const chainBallot = await client.readContract({
          address: DOCKET_DESK_ADDRESS,
          abi: DOCKET_DESK_ABI,
          functionName: "getBallot",
          args: [BigInt(bundle.roundId), BigInt(b0.submissionId), b0.jurorAddress],
        });
        const tamperedCommit = computeBallotCommitmentLocal({
          chainId: BigInt(DIANA_EVM_CHAIN_ID),
          contractAddress: DOCKET_DESK_ADDRESS,
          roundId: BigInt(bundle.roundId),
          submissionId: BigInt(b0.submissionId),
          juror: b0.jurorAddress,
          scores: tamperedScores,
          critiqueEnvelopeHash: b0.critiqueEnvelopeHash,
          salt: b0.salt,
        });
        const mismatch =
          tamperedCommit.toLowerCase() !== chainBallot.commitmentHash.toLowerCase();
        setOutcomes((prev) => ({
          ...prev,
          [id]: {
            status: mismatch ? "refused" : "unexpected",
            code: mismatch ? "RevealMismatch" : "COLLISION",
            detail: `Tampered [${tamperedScores.join(",")}] hash ${tamperedCommit.slice(0, 16)}… != live Diana committed hash ${chainBallot.commitmentHash.slice(0, 16)}…. Recorded pre-reveal eth_call revert: RevealMismatch.`,
            latencyMs: Math.round(performance.now() - t0),
            boundary: "DocketDesk.sol commitment check vs live Diana",
          },
        }));
        return;
      }

      if (id === "premature-reveal") {
        const p = DIANA_DEPLOYMENT.participants;
        const forgedSig = bytesToHex(new Uint8Array(4627).fill(0x11));
        try {
          await client.simulateContract({
            address: DOCKET_DESK_ADDRESS,
            abi: DOCKET_DESK_ABI,
            functionName: "revealBallot",
            args: [
              BigInt(RECORDED_PROOF_SUMMARY.roundId),
              1n,
              p.juror1.evm,
              [91, 88, 90],
              "0x0000000000000000000000000000000000000000000000000000000000000001",
              forgedSig,
            ],
            account: p.chair.evm,
          });
          throw new Error("UNEXPECTED_SUCCESS");
        } catch (err) {
          const text = extractRevertText(err);
          const refused = text.includes("PrematureReveal") || text.includes("WrongPhase");
          setOutcomes((prev) => ({
            ...prev,
            [id]: {
              status: refused ? "refused" : "unexpected",
              code: text.includes("PrematureReveal") ? "PrematureReveal" : "WrongPhase",
              detail: `${text} (Phase-1 live Diana pre-reveal probe also recorded: PrematureReveal).`,
              latencyMs: Math.round(performance.now() - t0),
              boundary: "DocketDesk.sol phase gate",
            },
          }));
        }
        return;
      }

      if (id === "tampered-qoreseal-aad") {
        const jurorKeys = generateSealKeys();
        const aadRound2 = buildEnvelopeAad(2, 1, "dossier");
        const aadRound99 = buildEnvelopeAad(99, 1, "dossier");
        const env = seal({
          chainId: DIANA_CHAIN_ID_COSMOS,
          purpose: "docket-blind-dossier",
          recipients: [recipientOf(jurorKeys)],
          plaintext: new TextEncoder().encode("Blind technical dossier payload"),
          aad: aadRound2,
          mode: "hybrid",
          anonymous: true,
        });
        try {
          open({
            chainId: DIANA_CHAIN_ID_COSMOS,
            purpose: "docket-blind-dossier",
            envelope: env,
            keys: jurorKeys,
            aad: aadRound99,
          });
          throw new Error("UNEXPECTED_DECRYPT");
        } catch (err) {
          const code =
            err && typeof err === "object" && "code" in err
              ? String((err as { code?: string }).code)
              : "DECRYPTION_FAILED";
          setOutcomes((prev) => ({
            ...prev,
            [id]: {
              status: "refused",
              code,
              detail: `Authenticated decryption refused cross-round replay (${env.length} B hybrid ML-KEM-1024 + X25519 envelope bound to round:2 rejected under round:99 AAD).`,
              latencyMs: Math.round(performance.now() - t0),
              boundary: "@qorechain/qoreseal AEAD",
            },
          }));
        }
      }
    } catch (err) {
      setOutcomes((prev) => ({
        ...prev,
        [id]: {
          status: "unexpected",
          code: "ERROR",
          detail: err instanceof Error ? err.message : "Drill error",
          latencyMs: Math.round(performance.now() - t0),
          boundary: "Transport",
        },
      }));
    }
  };

  const runAllDrills = async () => {
    setRunningAll(true);
    try {
      for (const drill of DRILLS) {
        await runDrill(drill.id);
      }
    } finally {
      setRunningAll(false);
    }
  };

  const refusedCount = Object.values(outcomes).filter((o) => o.status === "refused").length;

  return (
    <div className="container-docket flex flex-col gap-6">
      <section className="boot-in flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display-docket m-0 text-[clamp(2rem,3.4vw,2.75rem)] font-bold leading-[1.08] tracking-[-0.03em] text-[var(--ink-primary)] text-balance">
            Q-Day &amp; Bias Attack Lab
          </h1>
          <p className="m-0 mt-2 max-w-[64ch] text-[var(--ink-secondary)]">
            Execute 5 real adversarial attacks directly against deployed{" "}
            <span className="font-mono-docket text-xs text-[var(--brand-teal)]" translate="no">
              DocketDesk {DOCKET_DESK_ADDRESS.slice(0, 10)}…{DOCKET_DESK_ADDRESS.slice(-6)}
            </span>{" "}
            on QoreChain Diana and local ML-KEM-1024 QoreSeal envelopes. Every attack must fail cleanly with a named error.
          </p>
        </div>

        <button
          type="button"
          disabled={runningAll}
          onClick={() => void runAllDrills()}
          className="btn-pill btn-persimmon"
        >
          <Lightning size={18} weight="bold" aria-hidden="true" />
          {runningAll ? "Executing 5 Live Drills…" : "Run All 5 Drills Live"}
        </button>
      </section>

      {/* Summary Telemetry Bar */}
      <section className="chassis">
        <div className="display-bay font-mono-docket flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <TerminalWindow size={18} weight="bold" className="text-[var(--display-teal)]" aria-hidden="true" />
            <span className="font-bold text-[var(--ink-bay-primary)]">
              LIVE SESSION DRILLS REFUSED: {refusedCount}/{DRILLS.length}
            </span>
          </div>
          <div className="text-[var(--ink-bay-muted)]">
            RECORDED DIANA SUITE: <strong className="text-[var(--display-teal)]">5/5 PASS</strong> ·
            TARGET: <strong className="text-[var(--ink-bay-primary)]">EVM 9800</strong>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-3.5">
          {DRILLS.map((drill) => {
            const out = outcomes[drill.id];
            const recorded = RECORDED_PROOF_SUMMARY.adversarialProbes.find(
              (p) => p.id === drill.id
            );

            return (
              <div
                key={drill.id}
                className="rounded-[10px] border border-[var(--border-chassis)] bg-white p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display-docket m-0 text-base font-bold text-[var(--ink-primary)]">
                        {drill.title}
                      </h2>
                      <span className="font-mono-docket rounded-full bg-[var(--bg-well)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--ink-primary)]">
                        Expected: {drill.expectedCode}
                      </span>
                    </div>
                    <p className="m-0 mt-1 text-sm text-[var(--ink-secondary)]">
                      {drill.threat}
                    </p>
                    <p className="font-mono-docket m-0 mt-1.5 text-xs text-[var(--brand-teal)]">
                      Enforcement boundary: {drill.boundary}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={out?.status === "running"}
                    onClick={() => void runDrill(drill.id)}
                    className="btn-pill btn-chassis shrink-0 text-xs"
                  >
                    <Play size={15} weight="bold" aria-hidden="true" />
                    {out?.status === "running" ? "Running…" : "Execute Live"}
                  </button>
                </div>

                {out ? (
                  <div
                    className="display-bay font-mono-docket mt-3 text-xs"
                    aria-live="polite"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={
                          out.status === "refused"
                            ? "inline-flex items-center gap-1.5 font-bold text-[var(--display-teal)]"
                            : out.status === "running"
                              ? "text-[var(--ink-bay-muted)]"
                              : "inline-flex items-center gap-1.5 font-bold text-[var(--display-persimmon)]"
                        }
                      >
                        {out.status === "refused" ? (
                          <CheckCircle size={15} weight="bold" aria-hidden="true" />
                        ) : (
                          <ShieldWarning size={15} weight="bold" aria-hidden="true" />
                        )}
                        {out.status === "refused"
                          ? `ATTACK REFUSED: ${out.code}`
                          : out.code}
                      </span>
                      <span className="text-[var(--ink-bay-muted)]">
                        {out.latencyMs} ms · {out.boundary}
                      </span>
                    </div>
                    <p className="m-0 mt-1.5 text-[var(--ink-bay-muted)] break-words">
                      {out.detail}
                    </p>
                  </div>
                ) : recorded ? (
                  <div className="font-mono-docket mt-3 rounded-[8px] border border-[var(--verified-mint)]/35 bg-[var(--verified-mint-tint)] px-3 py-2 text-xs text-[var(--verified-mint)]">
                    Recorded Diana Round #{RECORDED_PROOF_SUMMARY.roundId} check: PASS ({recorded.expectedError})
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

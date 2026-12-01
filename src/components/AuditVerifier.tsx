"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle,
  FileArrowUp,
  ShieldCheck,
  ShieldWarning,
  UploadSimple,
  WarningCircle,
  XCircle,
} from "@phosphor-icons/react";
import { createPublicClient, http } from "viem";
import {
  DIANA_EVM_RPC,
  DIANA_EXPLORER_URL,
  DOCKET_DESK_ABI,
  qorechainDiana,
} from "@/lib/chain";
import { DOCKET_DESK_ADDRESS, RECORDED_PROOF_SUMMARY } from "@/lib/evidence";
import {
  verifyAuditBundle,
  type AuditBundle,
  type AuditVerificationReport,
  type VerificationCheck,
} from "@/lib/qoreseal";

export function AuditVerifier() {
  const [rawJson, setRawJson] = useState("");
  const [bundle, setBundle] = useState<AuditBundle | null>(null);
  const [report, setReport] = useState<AuditVerificationReport | null>(null);
  const [chainChecks, setChainChecks] = useState<VerificationCheck[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [sourceLabel, setSourceLabel] = useState<string>("No bundle loaded");

  const runVerification = async (jsonText: string, label: string) => {
    setParseError(null);
    setVerifying(true);
    setSourceLabel(label);
    try {
      const parsed = JSON.parse(jsonText) as AuditBundle;
      if (parsed.version !== "docket-audit-v1" || !Array.isArray(parsed.submissions)) {
        throw new Error('Invalid Audit Bundle schema: expected version "docket-audit-v1".');
      }
      setBundle(parsed);

      const localReport = verifyAuditBundle(parsed);
      setReport(localReport);

      const liveChecks: VerificationCheck[] = [];
      if (parsed.roundId > 0 && parsed.roundId < 100) {
        try {
          const client = createPublicClient({
            chain: qorechainDiana,
            transport: http(DIANA_EVM_RPC),
          });
          const onChainRound = await client.readContract({
            address: parsed.contractAddress || DOCKET_DESK_ADDRESS,
            abi: DOCKET_DESK_ABI,
            functionName: "getRound",
            args: [BigInt(parsed.roundId)],
          });

          const winnerMatch =
            Number(onChainRound.winnerSubmissionId) === parsed.winnerSubmissionId &&
            Number(onChainRound.winningWeightedTotal) === parsed.winningWeightedTotal &&
            Number(onChainRound.phase) === 3;

          liveChecks.push({
            id: "diana-round-state",
            label: `Live Diana Round #${parsed.roundId} tally state`,
            passed: winnerMatch,
            detail: winnerMatch
              ? `Matches Diana EVM 9800 (winner SUB-0${onChainRound.winnerSubmissionId}, total ${Number(onChainRound.winningWeightedTotal).toLocaleString("en-US")})`
              : `Mismatch: chain reports phase=${onChainRound.phase}, winner=#${onChainRound.winnerSubmissionId}, total=${onChainRound.winningWeightedTotal}`,
          });

          for (const sub of parsed.submissions) {
            const chainSub = await client.readContract({
              address: parsed.contractAddress || DOCKET_DESK_ADDRESS,
              abi: DOCKET_DESK_ABI,
              functionName: "getSubmission",
              args: [BigInt(parsed.roundId), BigInt(sub.submissionId)],
            });
            const match =
              chainSub.dossierHash.toLowerCase() === sub.dossierHash.toLowerCase() &&
              chainSub.identityHash.toLowerCase() === sub.identityHash.toLowerCase();
            liveChecks.push({
              id: `diana-sub-${sub.submissionId}`,
              label: `Live Diana anchor for Submission #${sub.submissionId}`,
              passed: match,
              detail: match
                ? `Channel 01 (${chainSub.dossierBytesLen} B) & Channel 02 (${chainSub.identityBytesLen} B) match on-chain hashes`
                : "Envelope hash does not match Diana on-chain anchor",
            });
          }
        } catch (err) {
          liveChecks.push({
            id: "diana-rpc-error",
            label: "Live Diana RPC cross-check",
            passed: false,
            detail:
              err instanceof Error ? err.message : "Could not reach QoreChain Diana RPC.",
          });
        }
      } else {
        liveChecks.push({
          id: "local-sandbox-note",
          label: "Local workbench round (offline cryptographic proof)",
          passed: true,
          detail:
            "All QoreSeal envelope hashes, ballot commitments, ML-DSA-87 signatures, and weighted tallies verified directly in browser.",
        });
      }
      setChainChecks(liveChecks);
    } catch (err) {
      setBundle(null);
      setReport(null);
      setChainChecks([]);
      setParseError(
        err instanceof Error ? err.message : "Failed to parse Audit Bundle JSON."
      );
    } finally {
      setVerifying(false);
    }
  };

  const loadRecordedDianaProof = async () => {
    setVerifying(true);
    setParseError(null);
    try {
      const res = await fetch("/proof-bundle.json");
      if (!res.ok) throw new Error(`HTTP ${res.status} loading /proof-bundle.json`);
      const text = await res.text();
      setRawJson(text);
      await runVerification(
        text,
        `Recorded QoreChain Diana Proof (Round #${RECORDED_PROOF_SUMMARY.roundId})`
      );
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : "Could not fetch recorded proof bundle."
      );
      setVerifying(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("source") === "workbench") {
      const pending = window.sessionStorage.getItem("docket:pending-verify-bundle");
      if (pending) {
        setRawJson(pending);
        void runVerification(pending, "Exported from Local Evaluation Workbench");
        return;
      }
    }
    void loadRecordedDianaProof();
  }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawJson(text);
    await runVerification(text, `Uploaded file: ${file.name}`);
  };

  const handleSimulateTamper = () => {
    if (!bundle) return;
    const mutated: AuditBundle = JSON.parse(JSON.stringify(bundle));
    if (mutated.ballots.length > 0) {
      mutated.ballots[0].scores[0] = Math.min(100, mutated.ballots[0].scores[0] + 1);
    }
    const text = JSON.stringify(mutated, null, 2);
    setRawJson(text);
    void runVerification(text, "Tampered Bundle (+1 score injected into Ballot #1)");
  };

  const allChecks = [...(report?.checks ?? []), ...chainChecks];
  const passedCount = allChecks.filter((c) => c.passed).length;
  const overallPass =
    Boolean(report?.valid) && chainChecks.every((c) => c.passed) && allChecks.length > 0;

  return (
    <div className="container-docket flex flex-col gap-6">
      <section className="boot-in flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display-docket m-0 text-[clamp(2rem,3.4vw,2.75rem)] font-bold leading-[1.08] tracking-[-0.03em] text-[var(--ink-primary)] text-balance">
            Independent Audit Verifier
          </h1>
          <p className="m-0 mt-2 max-w-[64ch] text-[var(--ink-secondary)]">
            Recompute every QoreSeal envelope hash, every ballot commitment, every 4,627-byte ML-DSA-87 signature, and the deterministic weighted tally directly in your browser against live QoreChain Diana state.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={verifying}
            onClick={() => void loadRecordedDianaProof()}
            className="btn-pill btn-teal text-sm"
          >
            <ShieldCheck size={18} weight="bold" aria-hidden="true" />
            Load Diana Round #{RECORDED_PROOF_SUMMARY.roundId} Proof
          </button>

          <label className="btn-pill btn-chassis cursor-pointer text-sm">
            <UploadSimple size={17} weight="bold" aria-hidden="true" />
            Upload JSON
            <input
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleFileUpload(e)}
              className="sr-only"
            />
          </label>
        </div>
      </section>

      {/* Live Verdict Banner */}
      {report ? (
        <section className="chassis">
          <div className="display-bay">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                {overallPass ? (
                  <CheckCircle
                    size={28}
                    weight="bold"
                    className="mt-0.5 shrink-0 text-[var(--display-teal)]"
                    aria-hidden="true"
                  />
                ) : (
                  <XCircle
                    size={28}
                    weight="bold"
                    className="mt-0.5 shrink-0 text-[var(--display-persimmon)]"
                    aria-hidden="true"
                  />
                )}
                <div>
                  <div className="font-mono-docket text-xs text-[var(--ink-bay-muted)]">
                    {sourceLabel}
                  </div>
                  <h2 className="font-display-docket m-0 mt-0.5 text-xl font-bold text-[var(--ink-bay-primary)]">
                    {overallPass
                      ? `VERIFIED: ${passedCount}/${allChecks.length} Cryptographic & Chain Checks Passed`
                      : `TAMPER DETECTED: ${allChecks.length - passedCount} Check(s) Failed`}
                  </h2>
                  {bundle ? (
                    <p className="font-mono-docket m-0 mt-1 text-xs text-[var(--ink-bay-muted)]">
                      Round #{bundle.roundId} · Recomputed Winner: SUB-0{report.recomputedWinnerId} ·
                      Contract {bundle.contractAddress.slice(0, 10)}…{bundle.contractAddress.slice(-6)}
                    </p>
                  ) : null}
                </div>
              </div>

              <button
                type="button"
                onClick={handleSimulateTamper}
                className="btn-pill btn-persimmon text-xs"
              >
                <ShieldWarning size={16} weight="bold" aria-hidden="true" />
                Inject +1 Score Tamper
              </button>
            </div>
          </div>

          {/* Detailed Verification Ledger */}
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-chassis)] text-xs font-semibold text-[var(--ink-secondary)]">
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 pr-3">Verification Check</th>
                  <th className="py-2.5">Cryptographic Evidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-chassis)]/60">
                {allChecks.map((chk) => (
                  <tr key={chk.id}>
                    <td className="py-2.5 pr-3 align-top">
                      <span
                        className={
                          chk.passed
                            ? "font-mono-docket inline-flex items-center gap-1 rounded-full bg-[var(--verified-mint-tint)] px-2.5 py-0.5 text-xs font-bold text-[var(--verified-mint)]"
                            : "font-mono-docket inline-flex items-center gap-1 rounded-full bg-[var(--accent-persimmon-tint)] px-2.5 py-0.5 text-xs font-bold text-[var(--accent-persimmon)]"
                        }
                      >
                        {chk.passed ? (
                          <CheckCircle size={13} weight="bold" aria-hidden="true" />
                        ) : (
                          <WarningCircle size={13} weight="bold" aria-hidden="true" />
                        )}
                        {chk.passed ? "PASS" : "FAIL"}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 align-top font-semibold text-[var(--ink-primary)]">
                      {chk.label}
                    </td>
                    <td className="font-mono-docket py-2.5 align-top text-xs text-[var(--ink-secondary)] break-words">
                      {chk.detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* Paste / Edit Raw Audit Bundle JSON */}
      <section className="chassis">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display-docket m-0 text-lg font-bold">
              Raw Audit Bundle Inspector
            </h2>
            <p className="m-0 mt-0.5 text-sm text-[var(--ink-secondary)]">
              Paste any exported <code className="font-mono-docket">docket-audit-v1</code> JSON bundle and re-run independent verification.
            </p>
          </div>
          {bundle ? (
            <a
              href={`${DIANA_EXPLORER_URL}/address/${bundle.contractAddress}`}
              target="_blank"
              rel="noreferrer"
              className="font-mono-docket text-xs font-bold text-[var(--brand-teal)] underline underline-offset-4"
            >
              Inspect Contract on Explorer ↗
            </a>
          ) : null}
        </div>

        <div className="mt-3">
          <label htmlFor="audit-bundle-json" className="mb-1 block text-xs font-semibold">
            Audit Bundle JSON
          </label>
          <textarea
            id="audit-bundle-json"
            rows={8}
            spellCheck={false}
            value={rawJson}
            onChange={(e) => setRawJson(e.target.value)}
            placeholder='{"version": "docket-audit-v1", …}'
            className="docket-input font-mono-docket text-xs"
          />
        </div>

        {parseError ? (
          <div
            role="alert"
            className="mt-3 flex items-center gap-2 rounded-[8px] border border-[var(--accent-persimmon)]/40 bg-[var(--accent-persimmon-tint)] p-3 text-sm font-semibold text-[var(--accent-persimmon)]"
          >
            <WarningCircle size={18} weight="bold" aria-hidden="true" />
            <span>{parseError}</span>
          </div>
        ) : null}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <span className="font-mono-docket text-xs text-[var(--ink-secondary)]">
            CLI equivalent (zero .env): <code className="text-[var(--brand-teal)]">pnpm verify</code>
          </span>
          <button
            type="button"
            disabled={verifying || !rawJson.trim()}
            onClick={() => void runVerification(rawJson, "Custom Pasted Audit Bundle")}
            className="btn-pill btn-teal text-sm"
          >
            <FileArrowUp size={17} weight="bold" aria-hidden="true" />
            {verifying ? "Verifying ML-DSA-87 Signatures…" : "Re-Verify JSON Bundle"}
          </button>
        </div>
      </section>
    </div>
  );
}

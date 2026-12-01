"use client";

import { useState } from "react";
import { LockSimple, LockSimpleOpen, ArrowsClockwise } from "@phosphor-icons/react";
import { generateSealKeys, recipientOf } from "@qorechain/qoreseal";
import { mldsa87 } from "@qorechain/pqc";
import { bytesToHex, keccak256, stringToHex } from "viem";
import { sealDualSubmission } from "@/lib/qoreseal";

interface LiveSealSnapshot {
  dossierBytesLen: number;
  identityBytesLen: number;
  dossierHash: string;
  identityHash: string;
  dossierPrefix: string;
  identityPrefix: string;
  mldsaSigBytes: number;
  mldsaSigPrefix: string;
  sealedAtMs: number;
}

const DEMO_DOSSIER = {
  title: "Lattice Mesh Relay for Blind Committee Messaging",
  summary:
    "Stateless store-and-forward relay wrapping committee payloads inside ML-KEM-1024 + X25519 hybrid envelopes.",
  methodology:
    "Separates anonymous technical dossiers from chair-custodied author records before jurors begin scoring.",
  budgetOrScope: "12 weeks, MIT licensed, reproducible CLI verifier on QoreChain Diana.",
};

const DEMO_IDENTITY = {
  authorName: "Nadia Osei",
  organization: "Meridian Cryptography Lab",
  contactOrHandle: "nadia@meridian.example",
  applicantQorAddress: "qor1kdldv4nlxarj40cq6qavk6s588f4dsrd9uppdq",
};

const DRAFT_DOSSIER_BYTES = new TextEncoder().encode(JSON.stringify(DEMO_DOSSIER)).length;
const DRAFT_IDENTITY_BYTES = new TextEncoder().encode(JSON.stringify(DEMO_IDENTITY)).length;

function computeRealClientSeal(): LiveSealSnapshot {
  const t0 = performance.now();
  const juror1 = generateSealKeys();
  const juror2 = generateSealKeys();
  const juror3 = generateSealKeys();
  const chair = generateSealKeys();
  const auditor = generateSealKeys();

  const sealed = sealDualSubmission({
    roundId: 1,
    submissionId: 1,
    dossier: DEMO_DOSSIER,
    identity: DEMO_IDENTITY,
    jurorRecipients: [
      recipientOf(juror1),
      recipientOf(juror2),
      recipientOf(juror3),
      recipientOf(auditor),
    ],
    custodyRecipients: [recipientOf(chair), recipientOf(auditor)],
  });

  const pqcPair = mldsa87.keygen();
  const digest = keccak256(stringToHex(`${sealed.dossierHash}:${sealed.identityHash}`));
  const sig = mldsa87.sign(
    pqcPair.secretKey,
    new Uint8Array(
      digest
        .slice(2)
        .match(/.{1,2}/g)!
        .map((b) => parseInt(b, 16))
    )
  );
  const sigHex = bytesToHex(sig);
  const elapsed = Math.max(1, Math.round(performance.now() - t0));

  return {
    dossierBytesLen: sealed.dossierBytesLen,
    identityBytesLen: sealed.identityBytesLen,
    dossierHash: sealed.dossierHash,
    identityHash: sealed.identityHash,
    dossierPrefix: sealed.dossierEnvelopeText.slice(0, 38),
    identityPrefix: sealed.identityEnvelopeText.slice(0, 38),
    mldsaSigBytes: sig.length,
    mldsaSigPrefix: sigHex.slice(0, 26),
    sealedAtMs: elapsed,
  };
}

export function DualChannelConsole() {
  const [locked, setLocked] = useState(false);
  const [snapshot, setSnapshot] = useState<LiveSealSnapshot | null>(null);
  const [busy, setBusy] = useState(false);

  const handleToggleLock = () => {
    if (locked) {
      setLocked(false);
      return;
    }
    if (snapshot) {
      setLocked(true);
      return;
    }
    setBusy(true);
    window.setTimeout(() => {
      try {
        const result = computeRealClientSeal();
        setSnapshot(result);
        setLocked(true);
      } finally {
        setBusy(false);
      }
    }, 10);
  };

  const handleReseal = () => {
    setBusy(true);
    window.setTimeout(() => {
      try {
        const result = computeRealClientSeal();
        setSnapshot(result);
        setLocked(true);
      } finally {
        setBusy(false);
      }
    }, 10);
  };

  const ch1Bytes = locked && snapshot ? snapshot.dossierBytesLen : DRAFT_DOSSIER_BYTES;
  const ch2Bytes = locked && snapshot ? snapshot.identityBytesLen : DRAFT_IDENTITY_BYTES;
  const ch1Scale = locked ? 0.88 : 0.16;
  const ch2Scale = locked ? 0.64 : 0.12;

  return (
    <section className="chassis boot-in" aria-label="Dual-Channel QoreSeal Instrument Console">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h2 className="font-display-docket m-0 text-xl font-bold tracking-[-0.02em] text-[var(--ink-primary)]">
            Dual-Channel QoreSeal Console
          </h2>
          <span className="font-mono-docket text-xs text-[var(--ink-secondary)]">
            ML-KEM-1024 + X25519 Hybrid · Real Browser Execution
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {locked && snapshot ? (
            <button
              type="button"
              onClick={handleReseal}
              disabled={busy}
              className="btn-pill btn-chassis text-xs"
              aria-label="Generate fresh ML-KEM-1024 keys and re-seal envelopes"
            >
              <ArrowsClockwise size={16} weight="bold" aria-hidden="true" />
              Re-Seal Fresh Keys
            </button>
          ) : null}

          <button
            type="button"
            role="switch"
            aria-checked={locked}
            disabled={busy}
            onClick={handleToggleLock}
            className="rocker-btn"
          >
            <span
              className={locked ? "rocker-track rocker-track-locked" : "rocker-track"}
              aria-hidden="true"
            >
              <span
                className={locked ? "rocker-thumb rocker-thumb-locked" : "rocker-thumb"}
              />
            </span>
            <span className="flex items-center gap-1.5">
              {locked ? (
                <LockSimple size={16} weight="bold" aria-hidden="true" />
              ) : (
                <LockSimpleOpen size={16} weight="bold" aria-hidden="true" />
              )}
              {busy
                ? "Sealing…"
                : locked
                  ? "QoreSeal Locked"
                  : "Plaintext Draft"}
            </span>
          </button>
        </div>
      </div>

      <div className="display-bay" aria-live="polite">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Channel 01: Juror Dossier */}
          <div className={locked ? "bay-panel bay-panel-teal flex min-w-0 flex-col gap-2.5" : "bay-panel flex min-w-0 flex-col gap-2.5"}>
            <div className="font-mono-docket flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[var(--display-teal)]">CH-01 · JUROR DOSSIER</span>
              <span className={locked ? "text-[var(--display-teal)]" : "text-[var(--ink-bay-muted)]"}>
                {locked ? "SEALED · 3 JURORS + AUDITOR" : "UNSEALED · DRAFT BUFFER"}
              </span>
            </div>

            <h3 className="font-display-docket m-0 text-lg font-semibold text-[var(--ink-bay-primary)]">
              {locked
                ? "Anonymous Technical Envelope (No Author Metadata)"
                : DEMO_DOSSIER.title}
            </h3>

            <p className="m-0 text-sm text-[var(--ink-bay-muted)] [overflow-wrap:anywhere]">
              {locked
                ? "Sealed with anonymous=true and AAD docket-v1|qorechain-diana|round:1|sub:1|dossier. Jurors decrypt technical claims without seeing author or lab names."
                : DEMO_DOSSIER.summary}
            </p>

            <div className="meter-track" aria-hidden="true">
              <div
                className="meter-fill bg-[var(--display-teal)]"
                style={{ transform: `scaleX(${ch1Scale})` }}
              />
            </div>

            <div className="font-mono-docket border-t border-[var(--border-bay)] pt-2 text-xs text-[var(--ink-bay-primary)] break-all">
              {locked && snapshot ? (
                <>
                  <div>
                    SIZE: {ch1Bytes.toLocaleString("en-US")} B · HASH:{" "}
                    {snapshot.dossierHash.slice(0, 18)}…{snapshot.dossierHash.slice(-8)}
                  </div>
                  <div className="mt-1 text-[var(--ink-bay-muted)]">
                    WIRE: {snapshot.dossierPrefix}…
                  </div>
                </>
              ) : (
                <div>
                  DRAFT: {ch1Bytes.toLocaleString("en-US")} B JSON · Flip rocker to run live @qorechain/qoreseal in browser
                </div>
              )}
            </div>
          </div>

          {/* Channel 02: Identity Custody */}
          <div className={locked ? "bay-panel bay-panel-persimmon flex min-w-0 flex-col gap-2.5" : "bay-panel flex min-w-0 flex-col gap-2.5"}>
            <div className="font-mono-docket flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-[var(--display-persimmon)]">CH-02 · IDENTITY CUSTODY</span>
              <span className={locked ? "text-[var(--display-persimmon)]" : "text-[var(--ink-bay-muted)]"}>
                {locked ? "ISOLATED · CHAIR + AUDITOR ONLY" : "EXPOSED · AUTHOR VISIBLE"}
              </span>
            </div>

            <h3 className="font-display-docket m-0 text-lg font-semibold text-[var(--ink-bay-primary)]">
              {locked
                ? "Chair-Only Identity Vault (Juror Decryption Refused)"
                : `${DEMO_IDENTITY.authorName} · ${DEMO_IDENTITY.organization}`}
            </h3>

            <p className="m-0 text-sm text-[var(--ink-bay-muted)] [overflow-wrap:anywhere]">
              {locked
                ? "Juror ML-KEM-1024 keys are refused with NOT_A_RECIPIENT on this envelope. DocketDesk.sol blocks unseal receipts until deterministic tally finalizes."
                : `Contact: ${DEMO_IDENTITY.contactOrHandle} · Applicant: ${DEMO_IDENTITY.applicantQorAddress}`}
            </p>

            <div className="meter-track" aria-hidden="true">
              <div
                className="meter-fill bg-[var(--display-persimmon)]"
                style={{ transform: `scaleX(${ch2Scale})` }}
              />
            </div>

            <div className="font-mono-docket border-t border-[var(--border-bay)] pt-2 text-xs text-[var(--ink-bay-primary)] break-all">
              {locked && snapshot ? (
                <>
                  <div>
                    SIZE: {ch2Bytes.toLocaleString("en-US")} B · HASH:{" "}
                    {snapshot.identityHash.slice(0, 18)}…{snapshot.identityHash.slice(-8)}
                  </div>
                  <div className="mt-1 text-[var(--ink-bay-muted)]">
                    WIRE: {snapshot.identityPrefix}…
                  </div>
                </>
              ) : (
                <div>
                  DRAFT: {ch2Bytes.toLocaleString("en-US")} B JSON · Author attribution leaks bias until isolated
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="font-mono-docket mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-bay)] pt-3 text-xs text-[var(--ink-bay-muted)]">
          <div>
            {locked && snapshot ? (
              <>
                <strong className="text-[var(--ink-bay-primary)]">ML-DSA-87 LOCK:</strong>{" "}
                {snapshot.mldsaSigBytes.toLocaleString("en-US")} B signature ({snapshot.mldsaSigPrefix}…) computed in {snapshot.sealedAtMs} ms
              </>
            ) : (
              <>
                <strong className="text-[var(--ink-bay-primary)]">STANDBY:</strong> Toggle the physical rocker to generate ephemeral ML-KEM-1024 + ML-DSA-87 keys and seal both channels locally.
              </>
            )}
          </div>
          <div>
            PRECOMPILES: <strong className="text-[var(--ink-bay-primary)]">0x…0a01</strong> ·{" "}
            <strong className="text-[var(--ink-bay-primary)]">0x…0a02</strong>
          </div>
        </div>
      </div>
    </section>
  );
}

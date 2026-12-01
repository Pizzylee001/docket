import Link from "next/link";
import { ArrowRight, ShieldCheck } from "@phosphor-icons/react/dist/ssr";
import { DualChannelConsole } from "@/components/DualChannelConsole";
import { OverviewBento } from "@/components/OverviewBento";

export default function HomePage() {
  return (
    <div className="container-docket">
      {/* Compact Asymmetric Instrument Header Row */}
      <section className="boot-in mb-6 grid grid-cols-1 items-end gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:gap-6">
        <div>
          <h1 className="font-display-docket m-0 text-[clamp(2.1rem,3.7vw,3.1rem)] font-bold leading-[1.06] tracking-[-0.03em] text-[var(--ink-primary)] text-balance">
            Post-quantum double-blind evaluations, tallied on QoreChain.
          </h1>
          <p className="m-0 mt-2.5 max-w-[60ch] text-[1.03125rem] text-[var(--ink-secondary)] text-pretty">
            Applicants seal technical dossiers to jurors and author identities separately to the chair using ML-KEM-1024 QoreSeal. Jurors commit ML-DSA-87 rubric ballots before anyone can peek, and DocketDesk tallies verifiable verdicts on Diana.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Link href="/rounds" className="btn-pill btn-teal">
            Open Evaluation Desk
            <ArrowRight size={18} weight="bold" aria-hidden="true" />
          </Link>
          <Link href="/verify" className="btn-pill btn-chassis">
            <ShieldCheck size={18} weight="bold" aria-hidden="true" />
            Verify Audit Bundle
          </Link>
        </div>
      </section>

      {/* Signature Surface: Full-Width Dual-Channel QoreSeal Console */}
      <DualChannelConsole />

      {/* 3-Cell Asymmetric Instrument Bento */}
      <OverviewBento />
    </div>
  );
}

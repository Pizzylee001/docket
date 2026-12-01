import Link from "next/link";
import { DIANA_EXPLORER_URL } from "@/lib/chain";

interface SiteFooterProps {
  contractAddress: string;
}

export function SiteFooter({ contractAddress }: SiteFooterProps) {
  return (
    <footer className="mt-auto border-t border-[var(--border-chassis)] bg-[var(--bg-surface)] py-5 text-sm text-[var(--ink-secondary)]">
      <div className="container-docket flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="font-display-docket text-[var(--ink-primary)]" translate="no">
            Docket
          </strong>
          <span>Post-quantum double-blind evaluation instrument on QoreChain Diana.</span>
        </div>
        <div className="font-mono-docket flex flex-wrap items-center gap-4 text-xs">
          <a
            href={`${DIANA_EXPLORER_URL}/address/${contractAddress}`}
            target="_blank"
            rel="noreferrer"
            className="text-[var(--brand-teal)] underline underline-offset-4 hover:text-[var(--brand-teal-hover)]"
            translate="no"
          >
            DocketDesk {contractAddress.slice(0, 8)}…{contractAddress.slice(-6)}
          </a>
          <Link href="/verify" className="hover:text-[var(--ink-primary)]">
            Zero-Trust Verifier
          </Link>
          <Link href="/lab" className="hover:text-[var(--ink-primary)]">
            Attack Lab
          </Link>
          <span>MIT License</span>
        </div>
      </div>
    </footer>
  );
}

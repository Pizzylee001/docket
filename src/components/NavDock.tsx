"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { List, X } from "@phosphor-icons/react";

const NAV_ITEMS = [
  { href: "/", label: "Overview" },
  { href: "/rounds", label: "Rounds" },
  { href: "/verify", label: "Verify" },
  { href: "/lab", label: "Attack Lab" },
];

function isActiveRoute(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function NavDock() {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  return (
    <header className="dock-header">
      <div className="container-docket dock-inner">
        <Link href="/" className="brand-plate" translate="no">
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9.5" stroke="#0A5E68" strokeWidth="2.2" />
            <circle cx="12" cy="12" r="4.5" stroke="#C43E1C" strokeWidth="2.2" />
            <circle cx="12" cy="12" r="1.5" fill="#14191F" />
          </svg>
          <span>Docket</span>
        </Link>

        <nav className="nav-trough" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const active = isActiveRoute(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className="keycap-link"
                aria-current={active ? "page" : undefined}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <span className="net-pill" translate="no" aria-label="Connected network QoreChain Diana EVM 9800">
            <span className="net-led" aria-hidden="true" />
            Diana 9800
          </span>
          <button
            type="button"
            className="menu-btn"
            aria-label={drawerOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={drawerOpen}
            aria-controls="mobile-nav-drawer"
            onClick={() => setDrawerOpen((prev) => !prev)}
          >
            {drawerOpen ? (
              <X size={20} weight="bold" aria-hidden="true" />
            ) : (
              <List size={20} weight="bold" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {drawerOpen ? (
        <nav
          id="mobile-nav-drawer"
          aria-label="Mobile navigation"
          className="fixed inset-x-0 bottom-0 top-[69px] z-50 flex flex-col gap-2 border-t border-[var(--border-chassis)] bg-[var(--bg-surface)] p-4 overscroll-contain md:hidden"
        >
          {NAV_ITEMS.map((item) => {
            const active = isActiveRoute(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={() => setDrawerOpen(false)}
                className={
                  active
                    ? "flex min-h-12 items-center rounded-[8px] bg-[var(--bg-canvas)] px-4 font-semibold text-[var(--brand-teal)]"
                    : "flex min-h-12 items-center rounded-[8px] px-4 font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-canvas)]/60"
                }
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      ) : null}
    </header>
  );
}

import type { Metadata, Viewport } from "next";
import { Outfit, Plus_Jakarta_Sans, Space_Mono } from "next/font/google";
import "./globals.css";
import { NavDock } from "@/components/NavDock";
import { SiteFooter } from "@/components/SiteFooter";
import { DOCKET_DESK_ADDRESS } from "@/lib/evidence";

const outfit = Outfit({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-outfit",
  display: "swap",
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-jakarta",
  display: "swap",
});

const spaceMono = Space_Mono({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-space-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Docket: Post-Quantum Double-Blind Evaluation Desk on QoreChain",
  description:
    "Seal proposals to jurors and author identities separately to the chair with ML-KEM-1024 QoreSeal, commit ML-DSA-87 rubric ballots on QoreChain Diana, and verify deterministic tallies.",
};

export const viewport: Viewport = {
  themeColor: "#DFE3E8",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${outfit.variable} ${jakarta.variable} ${spaceMono.variable}`}
    >
      <body>
        <div className="anodized-grain" aria-hidden="true" />
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <div className="app-shell">
          <NavDock />
          <main id="main-content" className="flex-1 py-7 pb-14">
            {children}
          </main>
          <SiteFooter contractAddress={DOCKET_DESK_ADDRESS} />
        </div>
      </body>
    </html>
  );
}

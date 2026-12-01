---
project: Docket
surface_mode: Operate (machined precision cryptographic instrument workbench with live dual-channel QoreSeal console on /)
design_read: "Reading this as: a multi-page post-quantum double-blind evaluation instrument for grant chairs, editors, and competition judges, in a Machined Hardware-Instrument (Anodized Pewter, Petrol Teal & Signal Persimmon) style, dial ENERGY 3 / RHYTHM 2 / MOTION 2 (01 dials: VARIANCE 7 / MOTION 6 / DENSITY 6)."
tokens:
  colors:
    bgCanvas: "#DFE3E8"
    bgSurface: "#F5F7F9"
    bgRecessedWell: "#CFD6DF"
    bgDisplayBay: "#181D23"
    bgDisplayPanel: "#222932"
    inkPrimary: "#14191F"
    inkSecondary: "#47525E"
    inkDisplayPrimary: "#EBF0F4"
    inkDisplayMuted: "#9BA7B4"
    brandTeal: "#0A5E68"
    brandTealHover: "#074951"
    displayTeal: "#5CD1DB"
    verifiedMint: "#0B6B53"
    accentPersimmon: "#C43E1C"
    accentPersimmonHover: "#9F3014"
    displayPersimmon: "#F48C72"
    borderChassis: "#BCC5D0"
    borderDisplay: "#323C48"
    focusRing: "#0A5E68"
  typography:
    display:
      fontFamily: "Outfit"
      fontWeight: "700"
      letterSpacing: "-0.03em"
      lineHeight: "1.06"
    heading:
      fontFamily: "Outfit"
      fontWeight: "600"
      letterSpacing: "-0.02em"
      lineHeight: "1.2"
    body:
      fontFamily: "Plus Jakarta Sans"
      fontWeight: "400"
      fontSize: "16px"
      lineHeight: "1.55"
    mono:
      fontFamily: "Space Mono"
      fontWeight: "400"
      fontSize: "13px"
      lineHeight: "1.45"
  radii:
    chassis: "16px"
    bay: "10px"
    input: "8px"
    pillControl: "999px"
  elevation:
    chassisLift: "0 1px 0 rgba(255, 255, 255, 0.85) inset, 0 12px 28px -12px rgba(20, 25, 31, 0.16)"
    wellRecess: "inset 0 2px 5px rgba(20, 25, 31, 0.11), 0 1px 0 rgba(255, 255, 255, 0.8)"
    keycapRaised: "0 1px 2px rgba(20, 25, 31, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.9)"
  motion:
    easeOut: "cubic-bezier(0.23, 1, 0.32, 1)"
    microMs: 130
    rockerMs: 220
    meterMs: 280
    entranceMs: 260
    staggerMs: 45
---

# Docket Design System Specification (`DESIGN.md`, Precision Instrument Direction)

**Source trace:** Rotated completely away from both prior directions (archival cobalt-editorial and botanical forest-vault). Grounded in Lee's brief (`Docket`, double-blind evaluation instrument), `01-ui-ux-design.md` (*Tactile Digital* + *Bento Box Grid* + *Startup Bold / Friendly SaaS* `Outfit` + `Plus Jakarta Sans` + `Space Mono` catalog pairings, concentric radii, and documented shape lock), `08-anti-slop-filter.md` (R-01 to R-38), and `09-graphics-motion.md` (compulsory graphic, motion, depth, and rendered proof bar).

## 1. Visual Theme & Atmosphere

- **Design Read:** Reading this as a multi-page post-quantum double-blind evaluation instrument for grant chairs, editors, and competition judges, in a Machined Hardware-Instrument (Anodized Pewter, Petrol Teal & Signal Persimmon) style, dial `ENERGY 3 / RHYTHM 2 / MOTION 2` (`01` dials: `VARIANCE 7 / MOTION 6 / DENSITY 6`).
- **Surface Mode:** `Operate`. Bright daylight brushed-pewter workspace housing high-contrast recessed dark-slate cryptographic monitor bays where encrypted envelopes and live Diana proofs execute.
- **Theme rationale (`R-21`):** Industrial precision instrument ergonomics separate human reading surfaces (high-legibility matte white/pewter) from live cryptographic telemetry bays (recessed dark anodized slate) without turning the whole application into a dark dashboard shell. No decorative theme toggle is shipped (`R-34`).
- **Background treatment (compulsory, non-flat):**
  1. Anodized Pewter canvas `#DFE3E8` layered with a directional brushed-studio linear sheen (`linear-gradient(155deg, rgba(255, 255, 255, 0.55) 0%, rgba(223, 227, 232, 0) 42%, rgba(10, 94, 104, 0.06) 100%)`) and a soft radial top-center light falloff (`radial-gradient(ellipse 70% 40% at 50% 0%, rgba(255, 255, 255, 0.72), transparent 70%)`).
  2. Micro-bead anodized aluminum surface texture via inline SVG fine-grain filter at `2.2%` opacity (no blueprint grids, dot patterns, or stripes per `R-07`).
  3. Recessed dark-anodized cryptographic display bay (`#181D23` with `inset 0 2px 6px rgba(0,0,0,0.45)`) framed inside a `16px` machined chassis bezel.
- **Reference sweep (`09` Step 1):**
  - *Bento Box Grid (`01` Style Catalog):* Adopted asymmetric 3-cell modular layout strictly matched to 3 real content modules (`cell count == content count`, zero filler cells); rejected soft generic Apple-card sameness.
  - *Tactile Digital (`01` Style Catalog):* Adopted physical rocker switch and raised keycap affordances with concentric radii (`16px` chassis -> `10px` bay -> `8px` inputs, `999px` pill controls); rejected playful jelly bounce or glossy pastel chrome.
  - *Ollama / Vercel precision (`01` Reference Brand Worlds):* Adopted unadorned technical accuracy inside the cryptographic bay; rejected monochrome sterility.

## 2. Color Palette & Roles

Strictly 2 core colors (`brandTeal`, `verifiedMint`) + 1 deliberate accent (`accentPersimmon`) + anodized pewter/slate neutrals (`R-29`). Every text pair exceeds WCAG AA 4.5:1 (`R-25`).

| Semantic Role | Token | Hex | Contrast & Purpose |
|---|---|---|---|
| Canvas background | `--bg-canvas` | `#DFE3E8` | Layered brushed anodized pewter page ground |
| Machined chassis surface | `--bg-surface` | `#F5F7F9` | Primary instrument panels, ledger, forms |
| Recessed control well | `--bg-recessed-well` | `#CFD6DF` | Segmented nav track, rocker switch housing |
| Cryptographic display bay | `--bg-display-bay` | `#181D23` | Recessed OLED-like monitor housing strictly for live envelope & byte telemetry |
| Primary ink (chassis) | `--ink-primary` | `#14191F` | Headings, prose, active table values (16.4:1 on `#F5F7F9`) |
| Secondary ink (chassis) | `--ink-secondary` | `#47525E` | Helper labels, metadata, timestamps (7.1:1 on `#F5F7F9`) |
| Primary ink (display bay) | `--ink-display-primary` | `#EBF0F4` | Byte readouts and labels inside `#181D23` bay (14.7:1) |
| Core 1: Petrol Teal | `--brand-teal` | `#0A5E68` | Primary actions, active focus ring, Channel 01 Juror Vault (`#5CD1DB` inside dark bay, 10.1:1) |
| Core 2: Verified Mint-Spruce | `--verified-mint` | `#0B6B53` | Confirmed `pqcVerify` / `possessionProven` checks and verified tallies (6.4:1 on `#F5F7F9`) |
| Accent: Signal Persimmon | `--accent-persimmon` | `#C43E1C` | Single deliberate accent: physical Seal rocker button, Channel 02 Identity Custody lock, refused attacks (`#F48C72` inside dark bay, 7.4:1) |
| Chassis border | `--border-chassis` | `#BCC5D0` | Crisp 1px anodized panel seams |

## 3. Typography Rules

- **Source (`01` Typography Catalog):** `Outfit` (600/700, from *Startup Bold / Bauhaus Geometric*) + `Plus Jakarta Sans` (400/500/600, from *Friendly SaaS*) + `Space Mono` (400/700, from *Brutalist Raw*, used strictly for hex digests, `qor1...`/`0x...` addresses, and byte-meter gauges per `R-06`).
- **Production font loading (`next/font/google` in `src/app/layout.tsx`, never `<link>` in production):**
  ```ts
  import { Outfit, Plus_Jakarta_Sans, Space_Mono } from "next/font/google";
  const outfit = Outfit({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-display", display: "swap" });
  const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-body", display: "swap" });
  const spaceMono = Space_Mono({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-mono", display: "swap" });
  ```

| Role | Family | Size (Desktop / Mobile) | Weight | Line Height | Tracking | Notes |
|---|---|---|---|---|---|---|
| Display H1 | `Outfit` | `clamp(2.15rem, 3.8vw, 3.15rem)` | 700 | 1.06 | `-0.03em` | `text-wrap: balance`, max 2 lines desktop |
| Section H2 | `Outfit` | `1.5rem / 1.3rem` | 700 | 1.18 | `-0.02em` | Sentence case, zero eyebrows above |
| Module H3 | `Outfit` | `1.125rem` | 600 | 1.25 | `-0.015em` | Sentence case |
| Body | `Plus Jakarta Sans` | `1rem` (16px min) | 400 | 1.55 | `0` | `max-width: 65ch`, `text-wrap: pretty` |
| Control / Label | `Plus Jakarta Sans` | `0.875rem` | 600 | 1.3 | `0` | Visible label above inputs, sentence case |
| Telemetry / Hashes | `Space Mono` | `0.8125rem` | 400 / 700 | 1.45 | `0` | `font-variant-numeric: tabular-nums`, `overflow-wrap: anywhere` |

## 4. Component Stylings

- **Segmented Keycap Navigation Dock (`height: 72px`, sticky):** Left machined brand module (`Docket` with geometric concentric-ring SVG mark) + center **recessed pewter track** (`999px` pill trough, `--well-recess`) holding the 4 real route links (`Overview`, `Rounds`, `Verify`, `Attack Lab`) where the active route lifts as a raised chalk-white physical keycap (`--keycap-raised`) with Petrol Teal text + right `Diana 9800` solid readout pill. Collapses cleanly below `820px` into a single-row bar + Escape-closable drawer (`44x44px` trigger).
- **Documented Shape Lock (`01` Consistency Lock):** Chassis containers `16px`, concentric inner bays `10px` (`16px - 6px` padding), form inputs `8px`, primary/secondary action buttons & rocker controls `999px` pill.
- **Primary Pill Button (Petrol Teal):** `#0A5E68` fill, `#F5F7F9` text, `999px` radius, `min-height: 44px`, padding `0 20px`, `:active` `scale(0.97)` (`130ms`), `:focus-visible` `2px solid #0A5E68` with `2px` offset.
- **Physical Seal Rocker Switch (Signal Persimmon Accent):** Recessed pill housing inside the Cryptographic Instrument Bay with a sliding machined thumb (`translateX`, `220ms`, `cubic-bezier(0.23, 1, 0.32, 1)`) switching between `Plaintext Draft` and `QoreSeal Locked`.
- **Asymmetric 3-Cell Instrument Bento (below the Console Bay on `/`):**
  - Cell 1 (2/3 width): **Live Diana Evaluation Rounds** list with segmented Sample / Empty / Error state controls and direct route action.
  - Cell 2 (1/3 width top): **Precompile Readiness Module** displaying verified `0x...0a01` (`pqcVerify`) and `0x...0a02` (`pqcKeyStatus` 4-tuple) contract interface specs.
  - Cell 3 (1/3 width bottom): **Audit & Attack Lab Entry** providing direct keyboard-accessible launch into `/verify` and `/lab`.
- **Form Fields:** Visible `<label>` above `<input>` / `<textarea>`, `min-height: 44px`, `8px` radius, `1px solid #BCC5D0`, focused `border-color: #0A5E68` + focus ring, persistent helper text below, inline error in `#C43E1C` connected via `aria-describedby`.

## 5. Layout Principles & Route Inventory

- **Container:** `max-width: 1200px`, horizontal gutters `18px` mobile / `32px` desktop, `8px` spacing scale.
- **Structural Fingerprint (`01` Section C, completely distinct from both earlier directions):**
  - Heading placement: compact asymmetric top header row directly crowning a full-width machined cryptographic instrument chassis.
  - Body composition: full-width Machined Instrument Console Bay -> 3-cell Asymmetric Instrument Bento (`8fr / 4fr`, strictly 3 cells for 3 real roles) -> compact single-row hardware spec footer.
  - Divider language: recessed aluminum panel seams + `1px` specular highlights (zero double rules, zero broadsheet hairlines).
  - Button voice: tactile pill controls (`999px`) and recessed physical rocker switches.
  - Image/visual treatment: live recessed dark-anodized Cryptographic Telemetry Console with dual-channel byte gauges (no fake screenshots or stock art).
  - Reveal pattern: smooth horizontal rocker slide + animated byte-gauge bar fills (`transform: scaleX(...)` only, zero layout reflow).
- **Route Set (4 real pages with working navigation):**
  1. `/` (**Instrument Console & Live Rounds Bento**): Compact header + interactive Dual-Channel QoreSeal Instrument Console + 3-cell Asymmetric Bento (Live Rounds Register, Precompile Spec Monitor, Verify/Attack Lab dock).
  2. `/rounds` & `/rounds/[id]` (**Evaluation Workbench**): Create round (with live `0x...0a02` `possessionProven` + KEM registry checks), submit dual-envelope blinded dossier, decrypt as juror, commit ML-DSA-87 rubric scores, reveal & tally on chain, unseal winner identity, and export Audit Bundle JSON.
  3. `/verify` (**Independent Audit Verifier**): Drop/paste any Audit Bundle JSON or load a Diana round ID to recompute SHA-256 commitments, ML-DSA-87 signatures, and weighted scores directly against Diana.
  4. `/lab` (**Q-Day & Bias Attack Lab**): Live `eth_call` refusal drills against deployed `DocketDesk.sol` and QoreSeal envelopes (leaked ECDSA ballot, +1 score reveal tamper, premature reveal, unproven juror key, tampered AAD).

## 6. Depth & Elevation

- **Machined hardware elevation (`09` Binding Depth Rules):** Outer chassis panels lift subtly from the brushed pewter canvas using a `1px` top specular highlight + soft directional base shadow (`--chassis-lift`); interactive tracks and the dark cryptographic display bay carve *inward* using `--well-recess`. Every depth value maps to a real physical layer (bezel vs bay vs raised keycap).
- **3D / Shader:** `None` for WebGL 3D (dimensional presence comes from machined bezel lighting, recessed dark-slate telemetry bay, and tactile keycap depth, keeping mobile performance instant and battery-safe).

## 7. Do's and Don'ts (Product Avoid List)

- **DO** keep the dark-anodized `#181D23` surface strictly inside the recessed Cryptographic Instrument Bay and proof readouts so the overall workspace stays bright, calm brushed pewter.
- **DO** display real QoreChain Diana addresses, real byte lengths, and named Solidity/QoreSeal refusal codes.
- **DO NOT** use serif display fonts, cobalt/forest/purple palettes, hard Neubrutalist offset shadows, em dashes, eyebrows/kickers above headings, glowing neon halos, 3-equal-card feature rows, 4-column footers, or `transition: all`.

## 8. Responsive Behavior

- **Breakpoints:** `375px`, `768px`, `1024px`, `1440px`.
- **Collapse rules:**
  - `<820px`: Segmented center keycap track hides into a `44x44px` menu toggle + Escape-closable drawer, keeping brand + `Diana 9800` + menu button on one clean 64px bar.
  - `<860px`: Dual-channel cryptographic display bay stacks Channel 01 above Channel 02 cleanly; 3-cell Asymmetric Bento collapses cleanly to single column with zero horizontal overflow.

## 9. Signature, Motion & Depth

- **Signature moment:** **Physical Seal Rocker & Dual-Channel Byte Gauge** inside the dark-anodized Instrument Bay. Flipping the tactile rocker from `Plaintext Draft` to `QoreSeal Locked` slides the persimmon switch across its machined track (`220ms`), expands two hardware-calibrated `scaleX` byte-allocation bars (`3,443 B` Juror Dossier in petrol cyan, `1,728 B` Chair Identity Custody in signal persimmon, plus `4,627 B` ML-DSA-87 signature lock), and transitions the readout from draft exposure to isolated dual-envelope ciphertext.
- **Motion tier:** Standard (`MOTION 2` / `01` Motion `6`). Load entrance `260ms` staggered `45ms` from `scale(0.97) + translateY(8px)`. Rocker & byte bars animate `transform` and `opacity` only (`cubic-bezier(0.23, 1, 0.32, 1)`). Zero animation on high-frequency keyboard navigation.
- **Reduced motion fallback:** `@media (prefers-reduced-motion: reduce)` disables all transforms/slides/meter transitions and renders instant state swaps with complete numeric and label clarity.

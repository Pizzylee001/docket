# AI Usage Disclosure (`AI_USAGE.md`)

This document records how AI tooling assisted in researching, designing, implementing, and verifying **Docket** for **Build Before Q-Day: The QoreChain Developer Fest**.

## Human Ownership & Decisions

Lee directed every product decision, approved the scope, chose the project name (`Docket`), rejected two earlier visual directions before approving the Machined Precision Instrument design system (`DESIGN.md`), funded the throwaway Diana testnet deployer account (`qor1umhvr658n4sxddrupjw3k4n0x35cdg7uawa79e`), verified secrets before repository publication, and recorded the demo walkthrough.

## AI Tools & Workflows Used

- **Agentic coding partner (Antigravity / Gemini):**
  - **Pre-build feasibility probing:** Wrote and executed live probes against `https://api-testnet.qore.host` and `https://evm-testnet.qore.host` before any UI or contract code existed. This surfaced an undocumented ABI delta: live Diana `0x...0a02` (`pqcKeyStatus`) returns a 4-tuple including `bool possessionProven`, whereas `@qorechain/evm@0.14.0` declared a 3-tuple. `DocketDesk.sol` and `src/lib/chain.ts` decode the verified 4-tuple directly.
  - **Smart contract & crypto core:** Authored [`DocketDesk.sol`](contracts/DocketDesk.sol), [`IQorePQC.sol`](contracts/interfaces/IQorePQC.sol), [`MockQorePQC.sol`](contracts/mocks/MockQorePQC.sol), [`src/lib/chain.ts`](src/lib/chain.ts), [`src/lib/qoreseal.ts`](src/lib/qoreseal.ts), Hardhat contract tests (including a 25-iteration fuzz test and 4 adversarial attack tests), and Vitest real ML-KEM-1024 / ML-DSA-87 tests.
  - **Live Diana deployment & verification automation:** Built [`scripts/diana-rest.mjs`](scripts/diana-rest.mjs), [`scripts/deploy-diana.mjs`](scripts/deploy-diana.mjs), [`scripts/live-proof.mjs`](scripts/live-proof.mjs), and the zero-`.env` [`scripts/verify.mjs`](scripts/verify.mjs) CLI verifier.
  - **Design & Frontend:** Iterated three distinct visual directions, verified the approved preview in headless Chromium across desktop (`1440px`) and mobile (`375px`), and built all 4 Next.js App Router pages (`/`, `/rounds`, `/rounds/[id]`, `/verify`, `/lab`) plus the CORS-safe `/api/lcd` proxy.

## Verification Discipline

Every claim made by the AI agent was verified directly against fresh tool output:

- **Contracts:** `pnpm run test:contracts` (5/5 passing, Hardhat + viem).
- **Cryptography:** `pnpm run test:crypto` (2/2 passing, Vitest running real NIST ML-KEM-1024 + X25519 and ML-DSA-87).
- **Live Testnet:** `pnpm run deploy:diana`, `pnpm run live-proof`, and `pnpm verify` (31/31 checks passing against live QoreChain Diana EVM `9800` at `0xcae1a5a1597abe49d0e5d3303f13aed59aeafc9c`).
- **Frontend:** `pnpm run typecheck`, `pnpm run build`, and headless Chromium Playwright checks across `1440px`, `1024px`, `768px`, and `375px` viewports on all 4 routes.

## What AI Did Not Fabricate

No transaction hashes, block numbers, signature bytes, or precompile responses were simulated or mocked in production routes or docs. All recorded proofs in [`public/proof-bundle.json`](public/proof-bundle.json) and [`docs/EVIDENCE.md`](docs/EVIDENCE.md) came directly from live QoreChain Diana broadcasts and precompile staticcalls.

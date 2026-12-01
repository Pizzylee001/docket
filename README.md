# Docket

**Post-quantum double-blind evaluation desk and sealed-ballot ledger on QoreChain Diana (`qorechain-diana`, EVM chain ID `9800`).**

![Docket Dual-Channel QoreSeal Console](public/docket-cover-1600x900.png)

[![License: MIT](https://img.shields.io/badge/License-MIT-0A5E68.svg)](LICENSE)
[![Live App: Vercel](https://img.shields.io/badge/Live%20App-docket--red--mu.vercel.app-0A5E68.svg)](https://docket-red-mu.vercel.app)
[![Network: QoreChain Diana](https://img.shields.io/badge/QoreChain-Diana%20EVM%209800-0B6B53.svg)](https://explore.qore.network/address/0xcae1a5a1597abe49d0e5d3303f13aed59aeafc9c)
[![Verifier: 31/31 PASS](https://img.shields.io/badge/pnpm%20verify-31%2F31%20PASS-0B6B53.svg)](docs/EVIDENCE.md)

**Live Deployment:** [https://docket-red-mu.vercel.app](https://docket-red-mu.vercel.app)

## Overview

Grant committees, journal editors, and competition panels rely on double-blind peer review to stop institutional bias and herding. Standard review portals break that guarantee in two ways: a central database holds author identities alongside proposals in plaintext, and classical ECDSA keys cannot survive a post-quantum forgery attack.

Docket fixes both failures on **QoreChain Diana**:

1. **Dual-Channel Post-Quantum Sealing (`@qorechain/qoreseal`):** Each applicant seals two separate hybrid **ML-KEM-1024 + X25519** envelopes in the browser with round-bound AAD:
   - **Channel 01 (Juror Dossier):** Sealed with `anonymous: true` to `[juror1, juror2, juror3, auditor]`. Holds only technical claims, methodology, and scope.
   - **Channel 02 (Identity Custody):** Sealed strictly to `[chair, auditor]`. Juror ML-KEM-1024 keys are refused with `NOT_A_RECIPIENT`.
2. **ML-DSA-87 Precompile Enforcement (`DocketDesk.sol`):** Every authority action on chain verifies a 4,627-byte NIST FIPS 204 ML-DSA-87 signature through `0x...0a01` (`pqcVerify`) against a registered 2,592-byte public key with `possessionProven == true` from the 4-tuple `0x...0a02` (`pqcKeyStatus`) precompile. Compromised classical ECDSA keys hold zero authority.
3. **Anti-Herding Commit-Reveal Ballots & Deterministic Tally:** Jurors commit `keccak256` score commitments plus QoreSeal-encrypted critiques during `CommitOpen`, reveal during `RevealOpen`, and let `DocketDesk.sol` compute the weighted winner deterministically. Chair identity unsealing unlocks only after the tally finalizes.
4. **Zero-Trust Verification:** Any third party can export a `docket-audit-v1` JSON bundle and re-verify every ciphertext hash, ballot commitment, ML-DSA-87 commit/reveal signature, and weighted total directly against live QoreChain Diana state in the browser (`/verify`) or via CLI (`pnpm verify`).

## Architecture & Cryptographic Flow

```mermaid
flowchart LR
    A["Applicant Browser"] -->|"CH-01 ML-KEM-1024 (anonymous=true)"| J["Jurors 1..3 + Auditor"]
    A -->|"CH-02 ML-KEM-1024 (Chair Custody)"| C["Chair + Auditor"]
    A -->|"keccak256 hashes + ML-DSA-87 sig"| D["DocketDesk.sol (Diana EVM 9800)"]
    J -->|"Decrypt CH-01 only, commit ballot + ML-DSA-87 sig"| D
    D -->|"staticcall 0x...0a02 (4-tuple possessionProven)"| P2["PQC Key Status Precompile"]
    D -->|"staticcall 0x...0a01 (pqcVerify 4,627 B sig)"| P1["ML-DSA-87 Verify Precompile"]
    D -->|"Deterministic Tally -> Winner"| U["Chair Unseals Winner CH-02 Only"]
    U -->|"Audit Bundle JSON"| V["Zero-Trust Verifier (/verify & pnpm verify)"]
```

## Live QoreChain Diana Proof (Verified 31/31)

Every contract call, PQC/KEM key registration, QoreSeal ciphertext anchor, ML-DSA-87 ballot signature, and adversarial refusal check ran live on **QoreChain Diana**:

| Artifact | Live Diana Value |
| :--- | :--- |
| **Network** | `qorechain-diana` (EVM chain ID `9800`) |
| **Contract (`DocketDesk`)** | [`0xcae1a5a1597abe49d0e5d3303f13aed59aeafc9c`](https://explore.qore.network/address/0xcae1a5a1597abe49d0e5d3303f13aed59aeafc9c) (block `11093803`) |
| **Deploy Transaction** | [`0x27041c15b34e63331f8ba0635eb82a137c0c18f71c61901375ebe0b2dfccea1f`](https://explore.qore.network/tx/0x27041c15b34e63331f8ba0635eb82a137c0c18f71c61901375ebe0b2dfccea1f) |
| **Target-Scoped EVM Window** | `991C23160628151E2001CBF373185335C62DF243654ACEBE0DD7B6227C28163D` (`allowedTargets: [DocketDesk]`) |
| **Chair / Deployer (`qor1`)** | `qor1umhvr658n4sxddrupjw3k4n0x35cdg7uawa79e` (`0xe6EEC1Ea879D6066b47c0c9D1b566f346986a3DC`) |
| **Registered Committee** | 7 identities (`chair`, `auditor`, `juror1..3`, `applicant1..2`), all registered with ML-DSA-87 PoP + ML-KEM-1024 |
| **Recorded Proof Round** | Round `#2`: 2 dual-sealed proposals (`7,199 B` / `3,564 B` and `7,177 B` / `3,566 B`), 6 ML-DSA-87 commits & reveals, Winner `SUB-01` (`26,930` weighted pts) |
| **Full Proof Ledger** | [`docs/EVIDENCE.md`](docs/EVIDENCE.md), [`docs/deployment.json`](docs/deployment.json), [`public/proof-bundle.json`](public/proof-bundle.json) |

## Zero-`.env` Verification

Run independent verification against live QoreChain Diana with zero API keys, zero wallet setup, and zero `.env` files:

```bash
pnpm install
pnpm verify
```

`pnpm verify` connects directly to `https://evm-testnet.qore.host` and `https://api-testnet.qore.host`, confirms `DocketDesk` bytecode, queries `0x...0a02` (`possessionProven == true`) and `/qorechain/pqc/v1/kem/{address}` for all 7 participants, recomputes all QoreSeal envelope hashes, verifies all 6 ballot commitments and 12 ML-DSA-87 commit/reveal signatures locally, and confirms the deterministic winner matches Diana state (`31/31 PASS`, `0 failures`).

## Application Routes

| Route | Purpose |
| :--- | :--- |
| **`/`** | **Overview & Dual-Channel QoreSeal Console:** Interactive physical Seal rocker executing real browser `@qorechain/qoreseal` hybrid ML-KEM-1024 + X25519 sealing and ML-DSA-87 signing, live Diana evaluation rounds register, and live `0x...0a01` / `0x...0a02` precompile monitor. |
| **`/rounds`** | **Evaluation Rounds Directory & Key Gate:** Browse live Diana rounds, check any `0x...` / `qor1...` address against live Diana `0x...0a02` (`possessionProven`) and ML-KEM-1024 registry via `/api/lcd`, connect QoreX when present, or create a local interactive PQ round. |
| **`/rounds/[id]`** | **Double-Blind Workbench:** Inspect live Diana rounds (`/rounds/2`) with full ballot ledgers and explorer links, or execute all 4 phases interactively (`Applicant` -> `Juror 1..3` -> `Chair`) with real in-browser QoreSeal isolation and Audit Bundle JSON export. |
| **`/verify`** | **Independent Zero-Trust Audit Verifier:** Load Diana Round `#2`, upload/paste any `docket-audit-v1` JSON bundle, cross-check against live Diana state, or click **Inject +1 Score Tamper** to confirm commitment and ML-DSA-87 failure detection. |
| **`/lab`** | **Q-Day & Bias Attack Lab:** Execute 5 live adversarial drills directly against deployed `DocketDesk.sol` on Diana and local QoreSeal envelopes, inspecting exact refusal codes and latency. |

## Interface Screenshots

### 1. Overview & Live Dual-Channel QoreSeal Console (`/`)

Real browser-side `@qorechain/qoreseal` hybrid ML-KEM-1024 + X25519 sealing (`7,100 B` Juror Dossier vs `3,564 B` Chair Identity Custody) and `4,627 B` ML-DSA-87 signing above live Diana rounds and `0x...0a02` `possessionProven` telemetry.

![Overview and Dual-Channel QoreSeal Console](docs/screenshots/01-overview-console.png)

### 2. Evaluation Rounds Workbench & Live `0x...0a02` Key Gate (`/rounds`)

Inspect live rounds settled on QoreChain Diana, launch an interactive browser PQ round, or probe any `0x...` / `qor1...` address against Diana `0x...0a02` and `/qorechain/pqc/v1/kem/{address}`.

![Evaluation Rounds Workbench](docs/screenshots/02-rounds-workbench.png)

### 3. Live QoreChain Diana Round `#2` Ledger (`/rounds/2`)

Anchored dual-channel QoreSeal ciphertext sizes and hashes, deterministic on-chain winner (`Submission #1`, `26,930` weighted points), post-tally winner identity unseal receipt, and all 6 ML-DSA-87 revealed ballots.

![Live Diana Round 2 Ledger](docs/screenshots/03-diana-round-2.png)

### 4. Independent Zero-Trust Audit Verifier (`/verify`)

Recomputes every envelope `keccak256` hash, ballot commitment, 4,627-byte ML-DSA-87 commit/reveal signature, and deterministic tally against live Diana state, with a 1-click **Inject +1 Score Tamper** verification drill.

![Independent Audit Verifier](docs/screenshots/04-audit-verifier.png)

### 5. Q-Day & Bias Attack Lab (`/lab`)

Live execution of all 5 adversarial refusal drills (`BadPqcSignature`, `NoPqcKey`, `RevealMismatch`, `WrongPhase` / `PrematureReveal`, and QoreSeal `DECRYPTION_FAILED`) against deployed `DocketDesk.sol` on Diana EVM `9800`.

![Q-Day and Bias Attack Lab](docs/screenshots/05-attack-lab.png)

## Adversarial Refusal Matrix

| Drill | Attack Vector | Enforcement Boundary | Observed Refusal |
| :--- | :--- | :--- | :--- |
| **1** | Compromised classical ECDSA key forges `createRound` | Diana `0x...0a01` (`pqcVerify`) | `BadPqcSignature` |
| **2** | Unregistered classical address `0x...dEaD` admitted | Diana `0x...0a02` (`pqcKeyStatus` 4-tuple) | `NoPqcKey` |
| **3** | Juror inflates committed score by `+1` at reveal | `DocketDesk.sol` commitment hash | `RevealMismatch` |
| **4** | Ballot revealed outside active `RevealOpen` window | `DocketDesk.sol` phase state machine | `PrematureReveal` / `WrongPhase` |
| **5** | Cross-round QoreSeal envelope replay (tampered AAD) | `@qorechain/qoreseal` hybrid AEAD | `DECRYPTION_FAILED` |

## Local Development & Test Suite

Requirements: Node.js 22+ and `pnpm` 10+.

```bash
pnpm install
pnpm run compile:contracts   # Compile DocketDesk.sol (Solidity 0.8.28, viaIR)
pnpm run test                # Hardhat contract suite (5/5, incl. 25x fuzz) + Vitest real PQ crypto (2/2)
pnpm run typecheck           # Strict TypeScript check
pnpm run build               # Production Next.js 15 build
pnpm run dev                 # Run local dev server at http://localhost:3000
```

## Project Structure

```text
contracts/
  DocketDesk.sol                 # ML-DSA-87 + 4-tuple 0x0a02 gated double-blind ledger
  interfaces/IQorePQC.sol        # Live Diana 0x0a01 & 4-tuple 0x0a02 precompile interfaces
  mocks/MockQorePQC.sol          # Local Hardhat mock mirroring Diana 4-tuple precompile behavior
scripts/
  keygen-diana.mjs               # Generates throwaway Diana accounts into gitignored ops/
  diana-rest.mjs                 # HTTPS REST native-lane hybrid signer (EthNativeSigner)
  deploy-diana.mjs               # Registers 7 PQC+KEM identities, deploys DocketDesk, scopes EVM window
  live-proof.mjs                 # Executes live 3-juror round + 5 adversarial probes on Diana
  verify.mjs                     # Zero-.env CLI verifier (pnpm verify)
src/
  app/                           # Next.js App Router pages (/, /rounds, /rounds/[id], /verify, /lab, /api/lcd)
  components/                    # Machined Precision Instrument UI modules
  lib/                           # chain.ts, qoreseal.ts, evidence.ts, storage.ts
test/
  contracts/DocketDesk.test.cjs  # Hardhat lifecycle, attack refusal, and fuzz tests
  crypto/qoreseal.test.ts        # Vitest real ML-KEM-1024 + X25519 + ML-DSA-87 tests
docs/
  deployment.json                # Public Diana contract & participant registration manifest
  EVIDENCE.md                    # Complete live Diana transaction and probe ledger
```

## QoreChain Packages & Credits

Docket builds on the official QoreChain packages published on npm:

- `@qorechain/qoreseal` (`^0.1.0`): Dual-channel hybrid ML-KEM-1024 + X25519 envelope encryption with round-bound AAD.
- `@qorechain/pqc` (`^0.2.3`): NIST FIPS 204 ML-DSA-87 (`mldsa87`) signing and independent verification.
- `@qorechain/sdk` (`^0.14.0`): Unified account derivation, `EthNativeSigner`, `signProofOfPossession`, `msg.pqc.registerPqcKeyV2`, `msg.pqc.registerKemKey`, and `openEvmWindowMsg`.
- `@qorechain/evm` (`^0.14.0`) and `@qorechain/qorex-types` (`^0.1.0`): EVM authorization window validation and QoreX typing.
- Live Diana EVM precompiles: `0x0000000000000000000000000000000000000a01` (`pqcVerify`) and `0x0000000000000000000000000000000000000a02` (`pqcKeyStatus` 4-tuple).

## Security & AI Disclosure

- Threat boundaries, precompile checks, and honest residual risks are documented in [`SECURITY.md`](SECURITY.md).
- AI-assisted development workflow and verification discipline are disclosed in [`AI_USAGE.md`](AI_USAGE.md).
- Visual design tokens and responsive specification are documented in [`DESIGN.md`](DESIGN.md).

## License

This project is licensed under the **MIT License**. See [`LICENSE`](LICENSE) for full terms.

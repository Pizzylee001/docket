# Security Model & Threat Boundaries

Docket protects double-blind evaluations against classical key compromise (Q-Day), premature score herding, institutional attribution bias, and envelope replay.

## Cryptographic Primitives & On-Chain Enforcement

1. **Zero Authority for Classical ECDSA Keys (`DocketDesk.sol` + `0x...0a01` + `0x...0a02`):**
   - `DocketDesk.sol` never relies on `msg.sender` to authorize round creation, proposal anchoring, phase transitions, ballot commits, ballot reveals, tally finalization, or identity unsealing.
   - Every authority function verifies a 4,627-byte ML-DSA-87 signature through `0x0000000000000000000000000000000000000a01` (`pqcVerify`) against the 2,592-byte public key returned by `0x0000000000000000000000000000000000000a02` (`pqcKeyStatus`).
   - `requireProvenPqcKey` decodes the 4-tuple `(bool registered, uint8 algorithmId, bytes pubkey, bool possessionProven)` and reverts with `NoPqcKey` or `PossessionNotProven` unless `algorithmId == 1` and `possessionProven == true`.
   - Every signed digest binds `block.chainid`, `address(this)`, round ID, action parameters, and a monotonic per-signer `nonces[signer]` counter to block replay across chains, contracts, and calls.

2. **Target-Scoped EVM Authorization Window (`MsgOpenEVMWindow`):**
   - After deploying `DocketDesk.sol` on QoreChain Diana, the chair account closed its deployment window and opened a target-scoped EVM window restricted exclusively to `allowedTargets: [0xcae1a5a1597abe49d0e5d3303f13aed59aeafc9c]`.

3. **Dual-Channel Post-Quantum Isolation (`@qorechain/qoreseal`):**
   - **Channel 01 (Juror Dossier):** Sealed in `hybrid` mode (`ML-KEM-1024 + X25519`) with `anonymous: true` to `[juror1, juror2, juror3, auditor]` and AAD `docket-v1|qorechain-diana|round:<id>|sub:<id>|dossier`. Contains zero author names, organizations, or contact handles.
   - **Channel 02 (Identity Custody):** Sealed in `hybrid` mode strictly to `[chair, auditor]` with AAD `docket-v1|qorechain-diana|round:<id>|sub:<id>|identity`. Juror keys are refused with `NOT_A_RECIPIENT` on Channel 02 (and tampered AAD throws `DECRYPTION_FAILED`).
   - **Channel 03 (Juror Critiques):** Sealed to `[applicant, chair, auditor]` with AAD `docket-v1|qorechain-diana|round:<id>|sub:<id>|critique`, keeping reviewer comments confidential while anchoring `keccak256` hashes inside each ballot commitment.

4. **Anti-Herding Commit-Reveal Ballots:**
   - During `CommitOpen`, jurors anchor `keccak256(abi.encode("docket-v1:ballot", chainId, contract, roundId, submissionId, juror, s0, s1, s2, critiqueHash, salt))`.
   - Calling `revealBallot` before `RevealOpen` reverts with `PrematureReveal`.
   - Altering any score by even 1 point at reveal reverts with `RevealMismatch`.

## Honest Residual Risks & Out-of-Scope Boundaries

- **Chair collusion before tally:** The chair holds a Channel 02 decryption key so winning identities can be unsealed after tallying. A malicious chair could decrypt Channel 02 off chain before tallying and leak author identities to jurors out of band. Adding multi-party threshold decryption across an auditor quorum removes single-party custody in a future release.
- **Metadata & writing style:** QoreSeal hides author names and addresses inside Channel 01, but an applicant who writes identifying URLs or self-citations inside the technical summary reveals themselves through prose.
- **Browser sandbox key storage:** Interactive rounds created on `/rounds` store ephemeral demonstration ML-DSA-87 and ML-KEM-1024 keys in browser `localStorage` so evaluators can test the full workflow without installing a wallet. Production committees should keep secret keys in hardware or QoreX custody and never export secret keys into browser storage.
- **Testnet scope:** Docket targets `qorechain-diana` (EVM `9800`) because Diana activates `0x...0a01` and `0x...0a02`. Do not fund testnet deployment accounts with mainnet assets.

## Secret Hygiene

- Throwaway Diana deployment keys live exclusively in gitignored `ops/diana-accounts.json` (`mode 0600`) and are never committed or shipped in client bundles.
- The browser proxy `/api/lcd/[...path]` enforces a strict read-only path allowlist against `https://api-testnet.qore.host`.

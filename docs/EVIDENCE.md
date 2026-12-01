# Docket Live Verification Evidence (QoreChain Diana)

Every contract call, key registration, QoreSeal envelope hash, ML-DSA-87 ballot signature, and adversarial refusal listed below was executed live on **QoreChain Diana** (`qorechain-diana`, EVM chain ID `9800`).

## Deployed Contract and Precompiles

- **Contract:** `DocketDesk` at [`0xcae1a5a1597abe49d0e5d3303f13aed59aeafc9c`](https://explore.qore.network/address/0xcae1a5a1597abe49d0e5d3303f13aed59aeafc9c)
- **Deploy Transaction:** [`0x27041c15b34e63331f8ba0635eb82a137c0c18f71c61901375ebe0b2dfccea1f`](https://explore.qore.network/tx/0x27041c15b34e63331f8ba0635eb82a137c0c18f71c61901375ebe0b2dfccea1f) (block 11093803)
- **Target-Scoped EVM Window Transaction:** `991C23160628151E2001CBF373185335C62DF243654ACEBE0DD7B6227C28163D`
- **ML-DSA-87 Verify Precompile:** `0x0000000000000000000000000000000000000a01`
- **PQC Key Status Precompile (4-tuple with `possessionProven`):** `0x0000000000000000000000000000000000000a02`

## Registered Diana Evaluation Identities (ML-DSA-87 PoP + ML-KEM-1024)

| Role | Cosmos Address (`qor1...`) | EVM Address (`0x...`) | On-Chain Keys |
| :--- | :--- | :--- | :--- |
| chair | `qor1umhvr658n4sxddrupjw3k4n0x35cdg7uawa79e` | `0xe6EEC1Ea879D6066b47c0c9D1b566f346986a3DC` | ML-DSA-87 (PoP) + ML-KEM-1024 |
| auditor | `qor1z3v0yspxqlh63lman5elad5kdpxhesngtke82h` | `0x1458f2402607eFA8ff7d9d33FEB696684d7Cc268` | ML-DSA-87 (PoP) + ML-KEM-1024 |
| juror1 | `qor1w4r2pkrhnkccaqaveqnz2p92krjcdke8dvme3l` | `0x7546a0d8779dB18e83aCc8262504aAB0E586Db27` | ML-DSA-87 (PoP) + ML-KEM-1024 |
| juror2 | `qor1zzy67d6zgdun5xn7ks3gkw8zfcqhkxc9fj2jq0` | `0x1089Af374243793a1a7EB4228b38E24e017b1b05` | ML-DSA-87 (PoP) + ML-KEM-1024 |
| juror3 | `qor1s9dp0q743v98su6a7z8cy7eszj8yazhqhas62g` | `0x815a1783d58b0a78735dF08f827b30148E4E8AE0` | ML-DSA-87 (PoP) + ML-KEM-1024 |
| applicant1 | `qor1kdldv4nlxarj40cq6qavk6s588f4dsrd9uppdq` | `0xB37ED6567F37472abF00d03AcB6a1439D356C06d` | ML-DSA-87 (PoP) + ML-KEM-1024 |
| applicant2 | `qor1ynfh452de2fn4ul46kf38quy9rsvezmfywk5g5` | `0x24d37AD14dcA933Af3f5d59313838428e0cc8B69` | ML-DSA-87 (PoP) + ML-KEM-1024 |

## Live End-to-End Round #2 Transactions

- **Round Title:** QoreChain Post-Quantum Privacy Grants: Cycle 01
- **Deterministic On-Chain Winner:** Submission #1 (Nadia Osei, Meridian Cryptography Lab)
- **Winning Weighted Total:** 26930 (across 3 jurors, rubric weights 40 / 35 / 25)
- **Full Machine-Verifiable Audit Bundle:** `public/proof-bundle.json`

| Step | Diana Block | Transaction |
| :--- | :--- | :--- |
| `createRound` | 11093898 | [`0x9258dfd522...959bbe54`](https://explore.qore.network/tx/0x9258dfd522846d71e8ccd29d784a982a3ee43679506517bb7b3c2b7c959bbe54) |
| `submitProposal:1` | 11093901 | [`0x89ebd82f1a...95f7ab1e`](https://explore.qore.network/tx/0x89ebd82f1a2effa1a73bdf082fbcc5eef0af7eb0d45c4e8683e5075295f7ab1e) |
| `submitProposal:2` | 11093902 | [`0x0448d58477...8dc592e2`](https://explore.qore.network/tx/0x0448d584771bb72164dcd73bf688acfde3cbc8a5c3cc1eac224a3e418dc592e2) |
| `advancePhase:CommitOpen` | 11093903 | [`0x25df5d8f4e...068453dd`](https://explore.qore.network/tx/0x25df5d8f4e54a20c8719f227b110e90304c488537dfcc8eb0c76aea0068453dd) |
| `commitBallot:sub1:juror1` | 11093904 | [`0x7353af5311...8fb6eeff`](https://explore.qore.network/tx/0x7353af531178d6c85ba6947dd3ad8e8ed43d7135fc37baed90f8125e8fb6eeff) |
| `commitBallot:sub1:juror2` | 11093905 | [`0x3a1fcc06c3...16dadbfc`](https://explore.qore.network/tx/0x3a1fcc06c36cf9a6caa2babc00c2f60b4ff2c1a71469c7001da15d1316dadbfc) |
| `commitBallot:sub1:juror3` | 11093906 | [`0x0987633a38...40b69db5`](https://explore.qore.network/tx/0x0987633a38824ab75ef7f5ba6d508c0678e9028a1f36ce11f4399b2840b69db5) |
| `commitBallot:sub2:juror1` | 11093907 | [`0x5a9932d597...605cec9b`](https://explore.qore.network/tx/0x5a9932d5971b650e8112c45d8e268e44701c24f9add69b7e7aa1175e605cec9b) |
| `commitBallot:sub2:juror2` | 11093908 | [`0x90237c5dce...148955a5`](https://explore.qore.network/tx/0x90237c5dce7db1d010ecfa1e36b68baa855ef9589b8a81c541786e28148955a5) |
| `commitBallot:sub2:juror3` | 11093909 | [`0x3e1fb36ba2...6847c87f`](https://explore.qore.network/tx/0x3e1fb36ba2509cd8ccc563c2eca12cfe07e22aa52bed7cb5f1f10d676847c87f) |
| `advancePhase:RevealOpen` | 11093910 | [`0x84f8a38b14...0fa1c3d6`](https://explore.qore.network/tx/0x84f8a38b1452fa18104d7b98f78df33e54ae2ed3d9d2f7832f1e083d0fa1c3d6) |
| `revealBallot:sub1:juror1` | 11093911 | [`0x4d456f84f3...ff97e973`](https://explore.qore.network/tx/0x4d456f84f35e97a617c3ab237d9bf71ed562be2379f7c80d42cd872eff97e973) |
| `revealBallot:sub1:juror2` | 11093912 | [`0x272969b144...1d677d78`](https://explore.qore.network/tx/0x272969b14467307f4e8518b03e60be73af1fba3bd465e8e78de0caa01d677d78) |
| `revealBallot:sub1:juror3` | 11093913 | [`0x0eb5944160...a81ec0fb`](https://explore.qore.network/tx/0x0eb5944160b10bc6e49d325ae321497d5a9b71a5b896af71d0824d49a81ec0fb) |
| `revealBallot:sub2:juror1` | 11093914 | [`0xc2bbd058c8...2515fd14`](https://explore.qore.network/tx/0xc2bbd058c8e613ea82b1a4a5c9d1565e78875e135177825d809eb30d2515fd14) |
| `revealBallot:sub2:juror2` | 11093915 | [`0xe38a8ccb69...a3844040`](https://explore.qore.network/tx/0xe38a8ccb69e97e1bcc3bcbdc8f33958e011ace80528d02a86b89e7eea3844040) |
| `revealBallot:sub2:juror3` | 11093916 | [`0x5bf7ed5c34...ec07475a`](https://explore.qore.network/tx/0x5bf7ed5c349fc15277831cde08093b20aa1b803a7abecca3a18bfb1eec07475a) |
| `finalizeTally` | 11093917 | [`0xf21922188f...10634ef9`](https://explore.qore.network/tx/0xf21922188fcebdebaa564812fc2f793a5b85f11f97285a2b50561b5c10634ef9) |
| `recordIdentityUnseal:sub1` | 11093918 | [`0xc3804642e9...0a8bec11`](https://explore.qore.network/tx/0xc3804642e927a106207278f0ae2873380df2d68d528e50eb37b20bad0a8bec11) |

## Live Adversarial Refusal Checks

| Probe ID | Attack Simulated | Expected Refusal | Result |
| :--- | :--- | :--- | :--- |
| `premature-reveal` | Premature Ballot Reveal During Commit Phase | `PrematureReveal` | PASS |
| `reveal-mismatch` | Post-Commit +1 Score Inflation Tamper | `RevealMismatch` | PASS |
| `forged-ecdsa-ballot` | Leaked Classical ECDSA Key Forged Authority Call | `BadPqcSignature` | PASS |
| `unproven-juror-key` | Classical Address Without Registered PoP ML-DSA-87 Key | `NoPqcKey` | PASS |
| `tampered-qoreseal-aad` | Cross-Round QoreSeal Envelope Replay (Tampered AAD) | `DECRYPTION_FAILED` | PASS |

## Independent Reproduction (Zero `.env` Required)

```bash
pnpm install
pnpm verify
```

import fs from "node:fs";
import path from "node:path";
import { deriveUnifiedAccount, generateMnemonic } from "@qorechain/sdk";
import { generateSealKeys } from "@qorechain/qoreseal";

const OUT_PATH = path.resolve("ops/diana-accounts.json");

if (fs.existsSync(OUT_PATH)) {
  const existing = JSON.parse(fs.readFileSync(OUT_PATH, "utf8"));
  console.log("Existing throwaway Diana accounts found (public addresses only):");
  for (const [role, acct] of Object.entries(existing)) {
    console.log(`  ${role.padEnd(11)} ${acct.cosmos}  |  ${acct.evm}`);
  }
  process.exit(0);
}

fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });

const roles = ["chair", "auditor", "juror1", "juror2", "juror3", "applicant1", "applicant2"];
const out = {};

for (const role of roles) {
  const mnemonic = generateMnemonic();
  const unified = await deriveUnifiedAccount(mnemonic, 0);
  const sealKeys = generateSealKeys();
  out[role] = {
    role,
    cosmos: unified.cosmos,
    evm: unified.evm,
    mnemonic,
    privateKey: unified.privateKey,
    publicKey: unified.publicKey,
    pqcPublicKeyHex: Buffer.from(unified.pqc.publicKey).toString("hex"),
    pqcSecretKeyHex: Buffer.from(unified.pqc.secretKey).toString("hex"),
    sealSeedHex: Buffer.from(sealKeys.seed).toString("hex"),
    mlkemPublicKeyHex: Buffer.from(sealKeys.mlkemPublicKey).toString("hex"),
    x25519PublicKeyHex: Buffer.from(sealKeys.x25519PublicKey).toString("hex"),
  };
}

fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2), { mode: 0o600 });

console.log("Generated fresh throwaway Diana testnet accounts in ops/diana-accounts.json (gitignored).");
console.log("Public addresses only:");
for (const [role, acct] of Object.entries(out)) {
  console.log(`  ${role.padEnd(11)} ${acct.cosmos}  |  ${acct.evm}`);
}

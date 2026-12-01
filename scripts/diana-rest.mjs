import fs from "node:fs";
import path from "node:path";
import {
  AlgorithmDilithium5,
  EthNativeSigner,
  KEM_ALGORITHM_ML_KEM_1024,
  closeEvmWindowMsg,
  deriveUnifiedAccount,
  fetchEvmWindow,
  msg,
  openEvmWindowMsg,
  signProofOfPossession,
} from "@qorechain/sdk";
import { sealKeysFromSeed } from "@qorechain/qoreseal";

export const DIANA_CHAIN_ID = "qorechain-diana";
export const DIANA_EVM_CHAIN_ID = 9800;
export const DIANA_REST = "https://api-testnet.qore.host";
export const DIANA_EVM_RPC = "https://evm-testnet.qore.host";
export const DIANA_EXPLORER = "https://explore.qore.network";

export const PQC_VERIFY_PRECOMPILE = "0x0000000000000000000000000000000000000a01";
export const PQC_KEY_STATUS_PRECOMPILE = "0x0000000000000000000000000000000000000a02";

export const ACCOUNTS_PATH = path.resolve("ops/diana-accounts.json");
export const DEPLOYMENT_PATH = path.resolve("docs/deployment.json");
export const PROOF_BUNDLE_PATH = path.resolve("public/proof-bundle.json");

export async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function loadDianaAccounts() {
  if (!fs.existsSync(ACCOUNTS_PATH)) {
    throw new Error(
      `Missing ${ACCOUNTS_PATH}. Run "node scripts/keygen-diana.mjs" first.`
    );
  }
  const raw = JSON.parse(fs.readFileSync(ACCOUNTS_PATH, "utf8"));
  const hydrated = {};
  for (const [role, entry] of Object.entries(raw)) {
    const unified = await deriveUnifiedAccount(entry.mnemonic, 0);
    const seed = new Uint8Array(Buffer.from(entry.sealSeedHex, "hex"));
    const sealKeys = sealKeysFromSeed(seed);
    hydrated[role] = {
      role,
      cosmos: unified.cosmos,
      evm: unified.evm,
      unified,
      sealKeys,
      mlkemPublicKeyHex: entry.mlkemPublicKeyHex,
      x25519PublicKeyHex: entry.x25519PublicKeyHex,
    };
  }
  return hydrated;
}

export async function fetchJson(url, init) {
  const res = await fetch(url, init);
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${res.status} from ${url}: ${text.slice(0, 240)}`);
  }
  if (!res.ok) {
    const msgText = json?.message || text.slice(0, 240);
    const err = new Error(`HTTP ${res.status} from ${url}: ${msgText}`);
    err.status = res.status;
    err.body = json;
    throw err;
  }
  return json;
}

export async function getBalanceUqor(cosmosAddress) {
  const data = await fetchJson(
    `${DIANA_REST}/cosmos/bank/v1beta1/balances/${cosmosAddress}`
  );
  const uqor = (data.balances || []).find((b) => b.denom === "uqor");
  return BigInt(uqor?.amount || "0");
}

export async function getAccountNumbers(cosmosAddress) {
  const data = await fetchJson(
    `${DIANA_REST}/cosmos/auth/v1beta1/accounts/${cosmosAddress}`
  );
  const acct = data.account?.base_account || data.account;
  if (!acct) {
    throw new Error(`Account ${cosmosAddress} not found on ${DIANA_CHAIN_ID}`);
  }
  return {
    accountNumber: BigInt(acct.account_number || "0"),
    sequence: BigInt(acct.sequence || "0"),
  };
}

export async function getPqcAccount(cosmosAddress) {
  try {
    return await fetchJson(
      `${DIANA_REST}/qorechain/pqc/v1/account/${cosmosAddress}`
    );
  } catch (err) {
    if (err.status === 404) return { found: false };
    throw err;
  }
}

export async function getKemKey(cosmosAddress) {
  try {
    return await fetchJson(
      `${DIANA_REST}/qorechain/pqc/v1/kem/${cosmosAddress}`
    );
  } catch (err) {
    if (err.status === 404) return { found: false };
    throw err;
  }
}

export async function waitForNativeTx(txHash, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const data = await fetchJson(
        `${DIANA_REST}/cosmos/tx/v1beta1/txs/${txHash}`
      );
      if (data?.tx_response) {
        return data.tx_response;
      }
    } catch (err) {
      if (err.status !== 404 && err.status !== 400) {
        throw err;
      }
    }
    await sleep(1500);
  }
  throw new Error(`Timed out waiting for native tx ${txHash}`);
}

export function createRestTransport() {
  return {
    async broadcastTx(txRawBytes) {
      const txBytesB64 = Buffer.from(txRawBytes).toString("base64");
      const res = await fetchJson(`${DIANA_REST}/cosmos/tx/v1beta1/txs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tx_bytes: txBytesB64,
          mode: "BROADCAST_MODE_SYNC",
        }),
      });
      const check = res.tx_response;
      if (!check) {
        throw new Error(`Unexpected broadcast response: ${JSON.stringify(res)}`);
      }
      if (check.code && Number(check.code) !== 0) {
        return {
          transactionHash: check.txhash,
          code: Number(check.code),
          codespace: check.codespace,
          height: 0,
          gasUsed: BigInt(check.gas_used || "0"),
          gasWanted: BigInt(check.gas_wanted || "0"),
          rawLog: check.raw_log || "",
        };
      }
      const confirmed = await waitForNativeTx(check.txhash);
      return {
        transactionHash: confirmed.txhash,
        code: Number(confirmed.code || 0),
        codespace: confirmed.codespace || "",
        height: Number(confirmed.height || 0),
        gasUsed: BigInt(confirmed.gas_used || "0"),
        gasWanted: BigInt(confirmed.gas_wanted || "0"),
        rawLog: confirmed.raw_log || "",
      };
    },
  };
}

export async function broadcastNativeTx({
  account,
  messages,
  signMode = "hybrid",
  gas = 450000,
  memo = "",
}) {
  const { accountNumber, sequence } = await getAccountNumbers(account.cosmos);
  const feeAmount = String(Math.ceil(Number(gas) * 0.2));
  const signer = new EthNativeSigner(account.unified, {
    signMode,
    rest: DIANA_REST,
  });
  const transport = createRestTransport();
  return signer.signAndBroadcast(transport, {
    chainId: DIANA_CHAIN_ID,
    accountNumber,
    sequence,
    messages,
    fee: {
      amount: [{ denom: "uqor", amount: feeAmount }],
      gas: String(gas),
    },
    memo,
  });
}

export async function ensurePqcAndKemRegistered(account) {
  const results = {
    pqcTxHash: null,
    kemTxHash: null,
    alreadyRegisteredPqc: false,
    alreadyRegisteredKem: false,
  };

  const pqcStatus = await getPqcAccount(account.cosmos);
  if (pqcStatus?.found && pqcStatus?.account?.possession_proven) {
    results.alreadyRegisteredPqc = true;
  } else {
    const proof = signProofOfPossession({
      chainId: DIANA_CHAIN_ID,
      account: account.cosmos,
      algorithmId: AlgorithmDilithium5,
      keypair: account.unified.pqc,
    });
    const regMsg = msg.pqc.registerPqcKeyV2({
      sender: account.cosmos,
      publicKey: account.unified.pqc.publicKey,
      algorithmId: AlgorithmDilithium5,
      ecdsaPubkey: new Uint8Array(0),
      keyType: "hybrid",
      proofOfPossession: proof,
    });
    const res = await broadcastNativeTx({
      account,
      messages: [regMsg],
      signMode: "classical",
      gas: 500000,
      memo: `docket:register-pqc:${account.role}`,
    });
    results.pqcTxHash = res.transactionHash;
  }

  const kemStatus = await getKemKey(account.cosmos);
  if (kemStatus?.found && kemStatus?.key?.public_key) {
    results.alreadyRegisteredKem = true;
  } else {
    const kemMsg = msg.pqc.registerKemKey({
      sender: account.cosmos,
      algorithmId: KEM_ALGORITHM_ML_KEM_1024,
      publicKey: account.sealKeys.mlkemPublicKey,
    });
    const res = await broadcastNativeTx({
      account,
      messages: [kemMsg],
      signMode: "hybrid",
      gas: 500000,
      memo: `docket:register-kem:${account.role}`,
    });
    results.kemTxHash = res.transactionHash;
  }

  return results;
}

export async function sendQor({ fromAccount, toCosmos, amountUqor, memo = "" }) {
  const sendMsg = msg.bank.send({
    fromAddress: fromAccount.cosmos,
    toAddress: toCosmos,
    amount: [{ denom: "uqor", amount: String(amountUqor) }],
  });
  return broadcastNativeTx({
    account: fromAccount,
    messages: [sendMsg],
    signMode: "hybrid",
    gas: 350000,
    memo,
  });
}

export async function openChairEvmWindow({
  chairAccount,
  blocks = 2000,
  maxTxs = 120,
  maxValueUqor = "15000000",
  allowedTargets,
  memo = "docket:open-evm-window",
}) {
  const existing = await fetchEvmWindow({
    rest: DIANA_REST,
    address: chairAccount.cosmos,
  });
  if (existing?.found) {
    const closeMsg = closeEvmWindowMsg(chairAccount.cosmos);
    await broadcastNativeTx({
      account: chairAccount,
      messages: [closeMsg],
      signMode: "hybrid",
      gas: 350000,
      memo: "docket:close-prior-evm-window",
    });
  }

  const params = {
    sender: chairAccount.cosmos,
    blocks,
    maxTxs,
    maxValue: String(maxValueUqor),
  };
  if (allowedTargets && allowedTargets.length > 0) {
    params.allowedTargets = allowedTargets;
  }
  const openMsg = openEvmWindowMsg(params);
  return broadcastNativeTx({
    account: chairAccount,
    messages: [openMsg],
    signMode: "hybrid",
    gas: 400000,
    memo,
  });
}

import fs from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, defineChain, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  DEPLOYMENT_PATH,
  DIANA_CHAIN_ID,
  DIANA_EVM_CHAIN_ID,
  DIANA_EVM_RPC,
  DIANA_EXPLORER,
  DIANA_REST,
  PQC_KEY_STATUS_PRECOMPILE,
  PQC_VERIFY_PRECOMPILE,
  ensurePqcAndKemRegistered,
  getBalanceUqor,
  loadDianaAccounts,
  openChairEvmWindow,
  sendQor,
  sleep,
} from "./diana-rest.mjs";

const ARTIFACT_PATH = path.resolve(
  "artifacts/contracts/DocketDesk.sol/DocketDesk.json"
);

const PQC_KEY_STATUS_ABI = [
  {
    type: "function",
    name: "pqcKeyStatus",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [
      { name: "registered", type: "bool" },
      { name: "algorithmId", type: "uint8" },
      { name: "pubkey", type: "bytes" },
      { name: "possessionProven", type: "bool" },
    ],
  },
];

const dianaChain = defineChain({
  id: DIANA_EVM_CHAIN_ID,
  name: "QoreChain Diana Testnet",
  nativeCurrency: { name: "Test QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: [DIANA_EVM_RPC] } },
  testnet: true,
});

function toHexKey(privateKey) {
  if (typeof privateKey === "string") {
    return privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`;
  }
  return `0x${Buffer.from(privateKey).toString("hex")}`;
}

async function main() {
  if (!fs.existsSync(ARTIFACT_PATH)) {
    throw new Error(
      `Missing compiled contract at ${ARTIFACT_PATH}. Run "pnpm run compile:contracts" first.`
    );
  }
  const artifact = JSON.parse(fs.readFileSync(ARTIFACT_PATH, "utf8"));
  const accounts = await loadDianaAccounts();
  const chair = accounts.chair;

  console.log(`Checking Diana testnet balance for chair ${chair.cosmos} (${chair.evm})...`);
  const chairBalance = await getBalanceUqor(chair.cosmos);
  console.log(`Chair balance: ${Number(chairBalance) / 1e6} QOR (${chairBalance} uqor)`);

  const MIN_CHAIR_UQOR = 8_000_000n; // 8 QOR
  if (chairBalance < MIN_CHAIR_UQOR) {
    console.error("\nInsufficient testnet QOR to deploy and register all 7 evaluation roles.");
    console.error(`Please fund chair address with >= 10 test QOR on qorechain-diana:`);
    console.error(`  Cosmos (qor1): ${chair.cosmos}`);
    console.error(`  EVM    (0x)  : ${chair.evm}`);
    console.error(`  Faucet       : https://dashboard.qorechain.io/faucet`);
    process.exit(1);
  }

  const registrations = {};

  console.log("\n1. Registering chair ML-DSA-87 (PoP) + ML-KEM-1024 keys...");
  registrations.chair = await ensurePqcAndKemRegistered(chair);
  console.log("   chair:", registrations.chair);

  const otherRoles = [
    "auditor",
    "juror1",
    "juror2",
    "juror3",
    "applicant1",
    "applicant2",
  ];

  console.log("\n2. Funding and registering auditor, 3 jurors, and 2 applicants...");
  for (const role of otherRoles) {
    const acct = accounts[role];
    const bal = await getBalanceUqor(acct.cosmos);
    let fundTxHash = null;
    if (bal < 500_000n) {
      const sendRes = await sendQor({
        fromAccount: chair,
        toCosmos: acct.cosmos,
        amountUqor: 1_000_000n,
        memo: `docket:fund:${role}`,
      });
      fundTxHash = sendRes.transactionHash;
      await sleep(1200);
    }
    const reg = await ensurePqcAndKemRegistered(acct);
    registrations[role] = { fundTxHash, ...reg };
    console.log(`   ${role.padEnd(10)} ${acct.cosmos} -> PQC+KEM ready`);
  }

  const publicClient = createPublicClient({
    chain: dianaChain,
    transport: http(DIANA_EVM_RPC),
  });

  console.log("\n3. Verifying all 7 accounts via Diana 0x...0a02 pqcKeyStatus(address)...");
  for (const [role, acct] of Object.entries(accounts)) {
    const [registered, algorithmId, pubkey, possessionProven] =
      await publicClient.readContract({
        address: PQC_KEY_STATUS_PRECOMPILE,
        abi: PQC_KEY_STATUS_ABI,
        functionName: "pqcKeyStatus",
        args: [acct.evm],
      });
    const pkBytes = (pubkey.length - 2) / 2;
    if (!registered || algorithmId !== 1 || !possessionProven || pkBytes !== 2592) {
      throw new Error(
        `Role ${role} (${acct.evm}) failed 0x0a02 check: registered=${registered} algo=${algorithmId} pop=${possessionProven} pkBytes=${pkBytes}`
      );
    }
    console.log(
      `   ${role.padEnd(10)} registered=${registered} algo=${algorithmId} pk=${pkBytes}B pop=${possessionProven}`
    );
  }

  console.log("\n4. Opening hybrid-signed EVM deployment window for chair...");
  const deployWindowTx = await openChairEvmWindow({
    chairAccount: chair,
    blocks: 300,
    maxTxs: 10,
    maxValueUqor: "8000000",
    memo: "docket:open-deploy-window",
  });
  console.log(`   deployment window tx: ${deployWindowTx.transactionHash}`);
  await sleep(1500);

  const viemAccount = privateKeyToAccount(toHexKey(chair.unified.privateKey));
  const walletClient = createWalletClient({
    account: viemAccount,
    chain: dianaChain,
    transport: http(DIANA_EVM_RPC),
  });

  const nonce = await publicClient.getTransactionCount({ address: chair.evm });
  console.log(`\n5. Deploying DocketDesk.sol (chair EVM nonce=${nonce})...`);
  const deployHash = await walletClient.deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode,
    args: [PQC_VERIFY_PRECOMPILE, PQC_KEY_STATUS_PRECOMPILE],
    nonce,
  });
  const receipt = await publicClient.waitForTransactionReceipt({
    hash: deployHash,
    timeout: 60_000,
  });
  if (receipt.status !== "success" || !receipt.contractAddress) {
    throw new Error(`DocketDesk deployment failed: tx ${deployHash}`);
  }
  const contractAddress = receipt.contractAddress;
  console.log(`   DocketDesk deployed at ${contractAddress} (block ${receipt.blockNumber})`);

  console.log("\n6. Replacing deployment window with target-scoped EVM window...");
  const scopedWindowTx = await openChairEvmWindow({
    chairAccount: chair,
    blocks: 4000,
    maxTxs: 120,
    maxValueUqor: "12000000",
    allowedTargets: [contractAddress],
    memo: "docket:open-scoped-docketdesk-window",
  });
  console.log(`   scoped window tx: ${scopedWindowTx.transactionHash}`);

  const manifest = {
    network: {
      cosmosChainId: DIANA_CHAIN_ID,
      evmChainId: DIANA_EVM_CHAIN_ID,
      restApi: DIANA_REST,
      evmRpc: DIANA_EVM_RPC,
      explorer: DIANA_EXPLORER,
    },
    precompiles: {
      pqcVerify: PQC_VERIFY_PRECOMPILE,
      pqcKeyStatus: PQC_KEY_STATUS_PRECOMPILE,
    },
    contract: {
      name: "DocketDesk",
      address: contractAddress,
      deployTxHash: deployHash,
      deployBlockNumber: Number(receipt.blockNumber),
      deployWindowTxHash: deployWindowTx.transactionHash,
      scopedWindowTxHash: scopedWindowTx.transactionHash,
      deployedAt: new Date().toISOString(),
    },
    participants: Object.fromEntries(
      Object.entries(accounts).map(([role, acct]) => [
        role,
        {
          role,
          cosmos: acct.cosmos,
          evm: acct.evm,
          mlkemPublicKeyHex: acct.mlkemPublicKeyHex,
          x25519PublicKeyHex: acct.x25519PublicKeyHex,
          pqcPublicKeyHex: Buffer.from(acct.unified.pqc.publicKey).toString("hex"),
          registration: registrations[role],
        },
      ])
    ),
  };

  fs.mkdirSync(path.dirname(DEPLOYMENT_PATH), { recursive: true });
  fs.writeFileSync(DEPLOYMENT_PATH, JSON.stringify(manifest, null, 2));
  console.log(`\nSaved public deployment manifest to ${DEPLOYMENT_PATH}.`);
}

main().catch((err) => {
  console.error("\nDeploy failed:", err);
  process.exit(1);
});

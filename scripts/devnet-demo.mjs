#!/usr/bin/env node
// Laired live Solana Devnet demo: initialize protocol, create a 3-asset on-chain ETF,
// mint shares, partially redeem shares, and verify exact 1:1 vault backing on-chain.
//
// Usage: node scripts/devnet-demo.mjs [--out docs/devnet-demo-result.json]
// Signer: .keys/devnet-deployer.json (never committed).

import { createRequire } from "node:module";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sdkRequire = createRequire(path.join(ROOT, "sdk", "package.json"));
const {
  Connection,
  Keypair,
  Transaction,
  sendAndConfirmTransaction,
  LAMPORTS_PER_SOL,
} = sdkRequire("@solana/web3.js");
const {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  getAccount,
  getMint,
} = sdkRequire("@solana/spl-token");
const {
  LairedClient,
  deriveProtocolConfigPda,
  deriveEtfPda,
  deriveEtfMintPda,
  deriveVaultPda,
  parseTransactionEvents,
  verifyBasketBacking,
  LAIRED_PROGRAM_ID,
} = require(path.join(ROOT, "sdk", "dist", "index.js"));

const RPC_URL = process.env.SOLANA_DEVNET_RPC || "https://api.devnet.solana.com";
const EXPLORER = "https://explorer.solana.com";
const txLink = (s) => `${EXPLORER}/tx/${s}?cluster=devnet`;
const addrLink = (a) => `${EXPLORER}/address/${a}?cluster=devnet`;

const ETF_ID = 1n;
const ETF_NAME = "Laired Devnet 3-Asset ETF";
const ETF_SYMBOL = "LRD3";
const MINT_FEE_BPS = 25;
const COMPONENTS = [
  { label: "Component A", decimals: 6, unitsPerShare: 1_000_000n, supply: 100_000_000n * 1_000_000n },
  { label: "Component B", decimals: 8, unitsPerShare: 100_000_000n, supply: 100_000_000n * 100_000_000n },
  { label: "Component C", decimals: 9, unitsPerShare: 1_000_000_000n, supply: 100_000_000n * 1_000_000_000n },
];
const MINT_SHARES = 10_000_000n; // 10.000000 whole shares (6 decimals)
const REDEEM_SHARES = 4_000_000n; // 4.000000 whole shares

const outIdx = process.argv.indexOf("--out");
const RESUME = process.argv.includes("--resume");
const OUT = outIdx > -1 ? path.resolve(process.argv[outIdx + 1]) : null;

const connection = new Connection(RPC_URL, "confirmed");
const deployer = Keypair.fromSecretKey(
  Uint8Array.from(JSON.parse(readFileSync(path.join(ROOT, ".keys", "devnet-deployer.json"), "utf8")))
);
const treasuryPath = path.join(ROOT, ".keys", "devnet-treasury.json");
if (!existsSync(treasuryPath)) {
  writeFileSync(treasuryPath, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
}
const treasury = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(treasuryPath, "utf8"))));
const client = LairedClient.readOnly(connection);
const result = { rpc: RPC_URL, programId: LAIRED_PROGRAM_ID.toBase58(), deployer: deployer.publicKey.toBase58(), txs: {}, accounts: {}, checks: {} };

function log(...a) { console.log(...a); }

async function sendIx(ixs, label) {
  const tx = new Transaction();
  for (const ix of ixs) tx.add(ix);
  const sig = await sendAndConfirmTransaction(connection, tx, [deployer], { commitment: "confirmed" });
  log(`${label}: ${sig}`);
  return sig;
}
async function sendTx(tx, label) {
  const sig = await sendAndConfirmTransaction(connection, tx, [deployer], { commitment: "confirmed" });
  log(`${label}: ${sig}`);
  return sig;
}

async function decodedEvents(sig) {
  for (let i = 0; i < 10; i++) {
    const ev = await parseTransactionEvents(connection, sig);
    if (ev.length) return ev.map((e) => ({ name: e.name, data: JSON.parse(JSON.stringify(e.data, (_, v) => (typeof v === "bigint" ? v.toString() : v?.toBase58 ? v.toBase58() : v))) }));
    await new Promise((r) => setTimeout(r, 1500));
  }
  return [];
}

function jsonSafe(o) {
  return JSON.parse(JSON.stringify(o, (_, v) => (typeof v === "bigint" ? v.toString() : v?.toBase58 ? v.toBase58() : v)));
}

async function backingSnapshot(label) {
  const etf = await client.fetchEtf(ETF_ID);
  const report = await client.fetchVaultBalances(etf);
  const ok = verifyBasketBacking(
    report.vaults.map((v) => v.balance),
    etf.totalShares,
    etf.components.map((c) => c.unitsPerShare)
  );
  const mintInfo = await getMint(connection, etf.etfMint);
  const exact = report.isExact && mintInfo.supply === etf.totalShares;
  log(`\n[${label}] totalShares=${etf.totalShares} etfMint.supply=${mintInfo.supply}`);
  for (const v of report.vaults) {
    log(`  vault ${v.vault.toBase58()} balance=${v.balance} required=${v.requiredBalance} exact=${v.isExact}`);
  }
  log(`  verifyBasketBacking=${ok} exact1to1=${exact}`);
  if (!ok || !exact) throw new Error(`Backing check failed at ${label}`);
  return { totalShares: etf.totalShares.toString(), etfMintSupply: mintInfo.supply.toString(), verifyBasketBacking: ok, exact1to1: exact, vaults: jsonSafe(report.vaults) };
}

async function main() {
  log(`RPC ${RPC_URL}`);
  log(`Program ${LAIRED_PROGRAM_ID.toBase58()}`);
  log(`Deployer ${deployer.publicKey.toBase58()} balance ${(await connection.getBalance(deployer.publicKey)) / LAMPORTS_PER_SOL} SOL`);

  const [protocolConfig] = deriveProtocolConfigPda();
  result.accounts.protocolConfig = protocolConfig.toBase58();

  // 1. initialize_protocol
  if (await connection.getAccountInfo(protocolConfig)) {
    const cfg = await client.fetchProtocolConfig();
    log(`Protocol already initialized. authority=${cfg.authority.toBase58()} treasury=${cfg.treasury.toBase58()}`);
    result.txs.initializeProtocol = null;
  } else {
    const ix = await client.buildInitializeProtocolIx({ authority: deployer.publicKey, treasury: treasury.publicKey, maxMintFeeBps: 100 });
    result.txs.initializeProtocol = await sendIx([ix], "initialize_protocol");
    result.events = result.events || {};
    result.events.initializeProtocol = await decodedEvents(result.txs.initializeProtocol);
  }
  let cfg = await client.fetchProtocolConfig();
  if (cfg.treasury.equals(deployer.publicKey)) {
    // Treasury must differ from the demo user: mint_shares requires distinct user and treasury ETF share accounts.
    result.txs.updateTreasury = await sendIx([await client.buildUpdateProtocolConfigIx({ authority: deployer.publicKey, newTreasury: treasury.publicKey })], "update_protocol_config (treasury)");
    cfg = await client.fetchProtocolConfig();
  }
  if (!cfg.treasury.equals(treasury.publicKey)) throw new Error(`Unexpected treasury ${cfg.treasury.toBase58()}`);
  result.accounts.treasury = cfg.treasury.toBase58();

  // 2. component mints
  const [etfPda] = deriveEtfPda(ETF_ID);
  if (await connection.getAccountInfo(etfPda)) {
    if (!RESUME) throw new Error(`ETF id ${ETF_ID} already exists at ${etfPda.toBase58()}; rerun with --resume or pick another id.`);
  }
  result.accounts.components = [];
  const existingEtf = await connection.getAccountInfo(etfPda);
  if (existingEtf && RESUME) {
    const e = await client.fetchEtf(ETF_ID);
    e.components.forEach((comp, i) => { COMPONENTS[i].mint = comp.mint; COMPONENTS[i].vault = comp.vault; result.accounts.components.push({ label: COMPONENTS[i].label, decimals: comp.decimals, unitsPerShare: comp.unitsPerShare.toString(), mint: comp.mint.toBase58(), vault: comp.vault.toBase58() }); });
    for (const c of COMPONENTS) {
      const ata = (await getOrCreateAssociatedTokenAccount(connection, deployer, c.mint, deployer.publicKey)).address;
      const bal = (await getAccount(connection, ata)).amount;
      const need = MINT_SHARES * c.unitsPerShare;
      if (bal < need) {
        await mintTo(connection, deployer, c.mint, ata, deployer, c.supply - bal > 0n ? c.supply - bal : need - bal);
        log(`Topped up ${c.label} deployer balance from ${bal} to ${(await getAccount(connection, ata)).amount}`);
      }
    }
    log(`Resuming existing ETF ${etfPda.toBase58()} with ${e.componentCount} components, finalized=${e.finalized}, totalShares=${e.totalShares}`);
  } else for (const c of COMPONENTS) {
    const mint = await createMint(connection, deployer, deployer.publicKey, null, c.decimals);
    const ata = (await getOrCreateAssociatedTokenAccount(connection, deployer, mint, deployer.publicKey)).address;
    await mintTo(connection, deployer, mint, ata, deployer, c.supply);
    const [vault] = deriveVaultPda(etfPda, mint);
    c.mint = mint;
    c.ata = ata;
    c.vault = vault;
    result.accounts.components.push({ label: c.label, decimals: c.decimals, unitsPerShare: c.unitsPerShare.toString(), mint: mint.toBase58(), vault: vault.toBase58(), deployerAta: ata.toBase58() });
    log(`Created ${c.label} mint ${mint.toBase58()} (${c.decimals} decimals), vault PDA ${vault.toBase58()}`);
  }

  // 3. create / add components / finalize
  if (!(existingEtf && RESUME)) {
  result.txs.createEtf = await sendIx([await client.buildCreateEtfIx({ creator: deployer.publicKey, etfId: ETF_ID, name: ETF_NAME, symbol: ETF_SYMBOL, mintFeeBps: MINT_FEE_BPS })], "create_etf");
  result.txs.addComponent = [];
  for (const c of COMPONENTS) {
    result.txs.addComponent.push(await sendIx([await client.buildAddComponentIx({ creator: deployer.publicKey, etfId: ETF_ID, componentMint: c.mint, unitsPerShare: c.unitsPerShare })], `add_component ${c.label}`));
  }
  result.txs.finalizeEtf = await sendIx([await client.buildFinalizeEtfIx({ creator: deployer.publicKey, etfId: ETF_ID })], "finalize_etf");
  }
  const [etfMint] = deriveEtfMintPda(etfPda);
  result.accounts.etf = etfPda.toBase58();
  result.accounts.etfMint = etfMint.toBase58();

  // 4. mint_shares
  let etf = await client.fetchEtf(ETF_ID);
  const builtMint = await client.buildMintTransaction({ user: deployer.publicKey, etf, shares: MINT_SHARES });
  log(`mint quote: ${JSON.stringify(jsonSafe(builtMint.quote))}`);
  result.txs.mintShares = await sendTx(builtMint.transaction, "mint_shares");
  const mintEvents = await decodedEvents(result.txs.mintShares);
  log(`mint events: ${JSON.stringify(mintEvents)}`);
  const sm = mintEvents.find((e) => e.name === "SharesMinted");
  if (!sm) throw new Error("SharesMinted event not found");
  result.events = result.events || {};
  result.events.mintShares = mintEvents;
  result.checks.afterMint = await backingSnapshot("after mint");

  // 5. partial redeem_shares
  etf = await client.fetchEtf(ETF_ID);
  const builtRedeem = await client.buildRedeemTransaction({ user: deployer.publicKey, etf, shares: REDEEM_SHARES });
  result.txs.redeemShares = await sendTx(builtRedeem.transaction, "redeem_shares");
  const redeemEvents = await decodedEvents(result.txs.redeemShares);
  log(`redeem events: ${JSON.stringify(redeemEvents)}`);
  const sr = redeemEvents.find((e) => e.name === "SharesRedeemed");
  if (!sr) throw new Error("SharesRedeemed event not found");
  result.events.redeemShares = redeemEvents;
  result.checks.afterRedeem = await backingSnapshot("after partial redeem");
  if (BigInt(result.checks.afterRedeem.totalShares) === 0n) throw new Error("No live TVL left");

  // 6. fetchAllEtfs
  const all = await client.fetchAllEtfs();
  const found = all.find((e) => e.address.equals(etfPda));
  if (!found) throw new Error("fetchAllEtfs did not return the demo ETF");
  log(`\nfetchAllEtfs returned ${all.length} ETF(s); demo ETF found: ${found.symbol} "${found.name}" finalized=${found.finalized} totalShares=${found.totalShares}`);
  result.checks.fetchAllEtfs = { count: all.length, found: true, etf: jsonSafe(found) };

  result.finalDeployerBalanceSol = (await connection.getBalance(deployer.publicKey)) / LAMPORTS_PER_SOL;
  log(`Deployer balance after demo: ${result.finalDeployerBalanceSol} SOL`);

  log("\n=== Explorer links ===");
  for (const [k, v] of Object.entries(result.txs)) {
    if (Array.isArray(v)) v.forEach((s, i) => log(`${k}[${i}] ${txLink(s)}`));
    else if (v) log(`${k} ${txLink(v)}`);
  }
  log(`etf ${addrLink(etfPda.toBase58())}`);
  if (OUT) { writeFileSync(OUT, JSON.stringify(result, null, 2) + "\n"); log(`Wrote ${OUT}`); }
}

main().catch((e) => { console.error(e); process.exit(1); });

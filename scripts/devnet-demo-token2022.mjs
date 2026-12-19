#!/usr/bin/env node
// Laired live Solana Devnet Token-2022 demo (LRD22):
// Creates ETF #2 with 1 classic SPL Token component + 1 Token-2022 component
// carrying MetadataPointer + on-chain TokenMetadata extensions, finalizes it,
// mints 10 shares, partially redeems 3 shares (leaving 7.000000 circulating),
// and verifies exact 1:1 Proof-of-Reserve across both SPL and Token-2022 vaults.

import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sdkRequire = createRequire(path.join(ROOT, "sdk", "package.json"));

const {
  Connection,
  Keypair,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
  LAMPORTS_PER_SOL,
} = sdkRequire("@solana/web3.js");
const {
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TYPE_SIZE,
  LENGTH_SIZE,
  createInitializeMetadataPointerInstruction,
  createInitializeMintInstruction,
  createMint,
  getMint,
  getMintLen,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} = sdkRequire("@solana/spl-token");
const {
  createInitializeInstruction: createInitializeTokenMetadataInstruction,
  pack: packTokenMetadata,
} = sdkRequire("@solana/spl-token-metadata");
const {
  LairedClient,
  deriveEtfPda,
  deriveEtfMintPda,
  deriveVaultPda,
  verifyBasketBacking,
  LAIRED_PROGRAM_ID,
} = require(path.join(ROOT, "sdk", "dist", "index.js"));

const RPC_URL = process.env.SOLANA_DEVNET_RPC || "https://api.devnet.solana.com";
const ETF_ID = 2n;
const ETF_NAME = "Laired Devnet Mixed SPL + Token-2022 ETF";
const ETF_SYMBOL = "LRD22";
const MINT_FEE_BPS = 25;
const MINT_SHARES = 10_000_000n;   // 10.000000 shares
const REDEEM_SHARES = 3_000_000n;  // 3.000000 shares -> 7.000000 circulating

const connection = new Connection(RPC_URL, "confirmed");
const deployer = Keypair.fromSecretKey(
  Uint8Array.from(JSON.parse(readFileSync(path.join(ROOT, ".keys", "devnet-deployer.json"), "utf8")))
);
const client = LairedClient.readOnly(connection, LAIRED_PROGRAM_ID);

async function createToken2022MetadataMint({ decimals, name, symbol, uri }) {
  const mintKeypair = Keypair.generate();
  const metadata = {
    mint: mintKeypair.publicKey,
    name,
    symbol,
    uri,
    additionalMetadata: [["standard", "Token-2022"]],
  };
  const mintLen = getMintLen([ExtensionType.MetadataPointer]);
  const metadataLen = TYPE_SIZE + LENGTH_SIZE + packTokenMetadata(metadata).length;
  const lamports = await connection.getMinimumBalanceForRentExemption(mintLen + metadataLen);

  const tx = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: deployer.publicKey,
      newAccountPubkey: mintKeypair.publicKey,
      space: mintLen,
      lamports,
      programId: TOKEN_2022_PROGRAM_ID,
    }),
    createInitializeMetadataPointerInstruction(
      mintKeypair.publicKey,
      deployer.publicKey,
      mintKeypair.publicKey,
      TOKEN_2022_PROGRAM_ID
    ),
    createInitializeMintInstruction(
      mintKeypair.publicKey,
      decimals,
      deployer.publicKey,
      null,
      TOKEN_2022_PROGRAM_ID
    ),
    createInitializeTokenMetadataInstruction({
      programId: TOKEN_2022_PROGRAM_ID,
      mint: mintKeypair.publicKey,
      metadata: mintKeypair.publicKey,
      mintAuthority: deployer.publicKey,
      updateAuthority: deployer.publicKey,
      name: metadata.name,
      symbol: metadata.symbol,
      uri: metadata.uri,
    })
  );

  const sig = await sendAndConfirmTransaction(connection, tx, [deployer, mintKeypair], {
    commitment: "confirmed",
  });
  return { mint: mintKeypair.publicKey, sig };
}

async function main() {
  const [etfPda] = deriveEtfPda(ETF_ID, LAIRED_PROGRAM_ID);
  const [etfMintPda] = deriveEtfMintPda(etfPda, LAIRED_PROGRAM_ID);
  if (await connection.getAccountInfo(etfPda)) {
    throw new Error(`ETF #${ETF_ID} already exists at ${etfPda.toBase58()}`);
  }

  console.log(`RPC: ${RPC_URL}`);
  console.log(`Program: ${LAIRED_PROGRAM_ID.toBase58()}`);
  console.log(`Deployer: ${deployer.publicKey.toBase58()} (${(await connection.getBalance(deployer.publicKey)) / LAMPORTS_PER_SOL} SOL)`);

  // 1. Create Component 0: Classic SPL Token (6 decimals)
  const splMint = await createMint(
    connection,
    deployer,
    deployer.publicKey,
    null,
    6,
    undefined,
    { commitment: "confirmed" },
    TOKEN_PROGRAM_ID
  );
  console.log(`Created SPL component mint: ${splMint.toBase58()}`);

  // 2. Create Component 1: Token-2022 mint with MetadataPointer + TokenMetadata (8 decimals)
  const { mint: t22Mint, sig: t22MintSig } = await createToken2022MetadataMint({
    decimals: 8,
    name: "Laired T22 Asset",
    symbol: "LT22",
    uri: "https://laired.xyz/metadata/lt22.json",
  });
  console.log(`Created Token-2022 component mint: ${t22Mint.toBase58()} (tx: ${t22MintSig})`);

  const UPS_SPL = 1_000_000n;       // 1.000000 SPL per raw share unit -> 1e6 * 1e6 = 1e12 per whole share? Wait: unitsPerShare=1_000_000n matches LRD3!
  const UPS_T22 = 100_000_000n;     // matches LRD3 convention

  // 3. Create ETF #2 (LRD22), add both components, finalize
  const { transactions, vaults } = await client.buildCreateEtfTransactions({
    creator: deployer.publicKey,
    etfId: ETF_ID,
    name: ETF_NAME,
    symbol: ETF_SYMBOL,
    mintFeeBps: MINT_FEE_BPS,
    components: [
      { componentMint: splMint, unitsPerShare: UPS_SPL, tokenProgram: TOKEN_PROGRAM_ID },
      { componentMint: t22Mint, unitsPerShare: UPS_T22, tokenProgram: TOKEN_2022_PROGRAM_ID },
    ],
    finalize: true,
  });

  const createTxs = [];
  const labels = ["create_etf", "add_component_0_spl", "add_component_1_t22", "finalize_etf"];
  for (let i = 0; i < transactions.length; i++) {
    const sig = await sendAndConfirmTransaction(connection, transactions[i], [deployer], {
      commitment: "confirmed",
    });
    console.log(`${labels[i] || `tx_${i}`}: ${sig}`);
    createTxs.push({ label: labels[i] || `tx_${i}`, sig });
  }

  const etf = await client.fetchEtf(ETF_ID);

  // 4. Mint component tokens to deployer ATAs (both SPL and Token-2022)
  const splAta = await getOrCreateAssociatedTokenAccount(
    connection,
    deployer,
    splMint,
    deployer.publicKey,
    false,
    "confirmed",
    undefined,
    TOKEN_PROGRAM_ID
  );
  const t22Ata = await getOrCreateAssociatedTokenAccount(
    connection,
    deployer,
    t22Mint,
    deployer.publicKey,
    false,
    "confirmed",
    undefined,
    TOKEN_2022_PROGRAM_ID
  );

  const mintSplSig = await mintTo(
    connection,
    deployer,
    splMint,
    splAta.address,
    deployer,
    MINT_SHARES * UPS_SPL,
    [],
    { commitment: "confirmed" },
    TOKEN_PROGRAM_ID
  );
  const mintT22Sig = await mintTo(
    connection,
    deployer,
    t22Mint,
    t22Ata.address,
    deployer,
    MINT_SHARES * UPS_T22,
    [],
    { commitment: "confirmed" },
    TOKEN_2022_PROGRAM_ID
  );
  console.log(`Funded deployer ATAs: spl=${mintSplSig}, t22=${mintT22Sig}`);

  // 5. Mint 10.000000 LRD22 shares
  const { transaction: mintTx, quote: mintQuote } = await client.buildMintTransaction({
    user: deployer.publicKey,
    etf,
    shares: MINT_SHARES,
  });
  const mintSharesSig = await sendAndConfirmTransaction(connection, mintTx, [deployer], {
    commitment: "confirmed",
  });
  console.log(`mint_shares (10.000000 LRD22): ${mintSharesSig}`);
  console.log(`  userShares=${mintQuote.userShares}, feeShares=${mintQuote.feeShares}`);

  // 6. Partially redeem 3.000000 LRD22 shares -> leaves 7.000000 circulating
  const etfAfterMint = await client.fetchEtf(ETF_ID);
  const { transaction: redeemTx } = await client.buildRedeemTransaction({
    user: deployer.publicKey,
    etf: etfAfterMint,
    shares: REDEEM_SHARES,
  });
  const redeemSharesSig = await sendAndConfirmTransaction(connection, redeemTx, [deployer], {
    commitment: "confirmed",
  });
  console.log(`redeem_shares (3.000000 LRD22): ${redeemSharesSig}`);

  // 7. Verify exact 1:1 backing on-chain
  const finalEtf = await client.fetchEtf(ETF_ID);
  const solvency = await client.fetchVaultBalances(finalEtf);
  const shareMintInfo = await getMint(connection, etfMintPda);
  const backingOk = verifyBasketBacking(
    solvency.vaults.map((v) => v.balance),
    finalEtf.totalShares,
    finalEtf.components.map((c) => c.unitsPerShare)
  );
  if (!backingOk || !solvency.isExact || shareMintInfo.supply !== finalEtf.totalShares) {
    throw new Error("Backing verification failed!");
  }

  const summary = {
    rpc: RPC_URL,
    programId: LAIRED_PROGRAM_ID.toBase58(),
    etfId: ETF_ID.toString(),
    symbol: ETF_SYMBOL,
    name: ETF_NAME,
    etfPda: etfPda.toBase58(),
    etfMintPda: etfMintPda.toBase58(),
    mintFeeBps: MINT_FEE_BPS,
    totalSharesRaw: finalEtf.totalShares.toString(),
    shareMintSupplyRaw: shareMintInfo.supply.toString(),
    components: [
      {
        index: 0,
        standard: "SPL",
        tokenProgram: TOKEN_PROGRAM_ID.toBase58(),
        mint: splMint.toBase58(),
        vault: vaults[0].toBase58(),
        decimals: 6,
        unitsPerShare: UPS_SPL.toString(),
        vaultBalanceRaw: solvency.vaults[0].balance.toString(),
        requiredBalanceRaw: solvency.vaults[0].requiredBalance.toString(),
        isExact: solvency.vaults[0].isExact,
      },
      {
        index: 1,
        standard: "Token-2022",
        extensions: ["MetadataPointer", "TokenMetadata"],
        tokenProgram: TOKEN_2022_PROGRAM_ID.toBase58(),
        mint: t22Mint.toBase58(),
        vault: vaults[1].toBase58(),
        decimals: 8,
        unitsPerShare: UPS_T22.toString(),
        vaultBalanceRaw: solvency.vaults[1].balance.toString(),
        requiredBalanceRaw: solvency.vaults[1].requiredBalance.toString(),
        isExact: solvency.vaults[1].isExact,
      },
    ],
    txs: {
      createT22Mint: t22MintSig,
      createSequence: createTxs,
      mintShares: mintSharesSig,
      redeemShares: redeemSharesSig,
    },
    exact1to1: solvency.isExact,
    isSolvent: solvency.isSolvent,
  };

  console.log("\n=== LRD22 SUMMARY ===");
  console.log(JSON.stringify(summary, null, 2));

  const outIdx = process.argv.indexOf("--out");
  if (outIdx > -1) {
    writeFileSync(path.resolve(process.argv[outIdx + 1]), JSON.stringify(summary, null, 2) + "\n");
  }
}

main().catch((err) => {
  console.error("LRD22 demo failed:", err);
  process.exit(1);
});

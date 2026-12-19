import assert from "node:assert/strict";
import { describe, it, before } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} = require("../sdk/node_modules/@solana/web3.js");
const {
  AccountState,
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createInitializeDefaultAccountStateInstruction,
  createInitializeMetadataPointerInstruction,
  createInitializeMintInstruction,
  createInitializeNonTransferableMintInstruction,
  createInitializePermanentDelegateInstruction,
  createInitializeTransferFeeConfigInstruction,
  createInitializeTransferHookInstruction,
  createMint,
  getAccount,
  getMintLen,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} = require("../sdk/node_modules/@solana/spl-token");
const {
  LairedClient,
  LAIRED_PROGRAM_ID,
  quoteMint,
  verifyBasketBacking,
} = require("../sdk/dist/index.js");
const { runProofOfReserveAudit } = require("../sdk/dist/cli.js");

const RPC_URL = process.env.LAIRED_RPC_URL ?? "http://127.0.0.1:18899";

async function airdrop(connection, pubkey, sol = 20) {
  const sig = await connection.requestAirdrop(pubkey, sol * LAMPORTS_PER_SOL);
  const latest = await connection.getLatestBlockhash("confirmed");
  await connection.confirmTransaction({ signature: sig, ...latest }, "confirmed");
}

async function sendIxs(connection, payer, signers, instructions) {
  const tx = new Transaction().add(...instructions);
  tx.feePayer = payer.publicKey;
  return sendAndConfirmTransaction(connection, tx, [payer, ...signers], {
    commitment: "confirmed",
  });
}

async function expectFail(fn, label) {
  let failed = false;
  let errMsg = "";
  try {
    await fn();
  } catch (err) {
    failed = true;
    errMsg = String(err?.message ?? err);
  }
  assert.equal(failed, true, `Expected failure for: ${label}`);
  return errMsg;
}

async function createToken2022MintWithExtensions({
  connection,
  payer,
  decimals,
  extensions,
  buildExtensionIxs,
  freezeAuthority = null,
}) {
  const mintKeypair = Keypair.generate();
  const mintLen = getMintLen(extensions);
  const lamports = await connection.getMinimumBalanceForRentExemption(mintLen);

  const ixs = [
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: mintKeypair.publicKey,
      space: mintLen,
      lamports,
      programId: TOKEN_2022_PROGRAM_ID,
    }),
    ...buildExtensionIxs(mintKeypair.publicKey),
    createInitializeMintInstruction(
      mintKeypair.publicKey,
      decimals,
      payer.publicKey,
      freezeAuthority,
      TOKEN_2022_PROGRAM_ID
    ),
  ];

  await sendIxs(connection, payer, [mintKeypair], ixs);
  return mintKeypair.publicKey;
}

describe("Laired Token-2022 SBF integration tests", () => {
  let connection;
  let client;
  let authority;
  let treasury;
  let creator;
  let user;

  before(async () => {
    connection = new Connection(RPC_URL, "confirmed");
    client = LairedClient.readOnly(connection, LAIRED_PROGRAM_ID);

    authority = Keypair.generate();
    treasury = Keypair.generate();
    creator = Keypair.generate();
    user = Keypair.generate();

    await Promise.all([
      airdrop(connection, authority.publicKey, 30),
      airdrop(connection, treasury.publicKey, 10),
      airdrop(connection, creator.publicKey, 30),
      airdrop(connection, user.publicKey, 30),
    ]);

    const initIx = await client.buildInitializeProtocolIx({
      authority: authority.publicKey,
      treasury: treasury.publicKey,
      maxMintFeeBps: 100,
    });
    await sendIxs(connection, authority, [], [initIx]);
  });

  it("1. creates, mints, audits (laired-verify), and unconditionally redeems a mixed SPL + Token-2022 on-chain ETF", async () => {
    // Component 0: classic SPL Token (6 decimals)
    const splMint = await createMint(
      connection,
      creator,
      creator.publicKey,
      null,
      6,
      undefined,
      { commitment: "confirmed" },
      TOKEN_PROGRAM_ID
    );

    // Component 1: plain Token-2022 mint (8 decimals)
    const t22PlainMint = await createMint(
      connection,
      creator,
      creator.publicKey,
      null,
      8,
      undefined,
      { commitment: "confirmed" },
      TOKEN_2022_PROGRAM_ID
    );

    // Component 2: Token-2022 mint with benign extensions (MetadataPointer + DefaultAccountState::Initialized)
    const t22MetaMint = await createToken2022MintWithExtensions({
      connection,
      payer: creator,
      decimals: 8,
      extensions: [ExtensionType.MetadataPointer, ExtensionType.DefaultAccountState],
      buildExtensionIxs: (mintPk) => [
        createInitializeMetadataPointerInstruction(
          mintPk,
          creator.publicKey,
          mintPk,
          TOKEN_2022_PROGRAM_ID
        ),
        createInitializeDefaultAccountStateInstruction(
          mintPk,
          AccountState.Initialized,
          TOKEN_2022_PROGRAM_ID
        ),
      ],
    });

    const UPS_SPL = 1_000n;
    const UPS_T22_PLAIN = 2_500n;
    const UPS_T22_META = 5_000n;
    const etfId = 100n;

    const { transactions } = await client.buildCreateEtfTransactions({
      creator: creator.publicKey,
      etfId,
      name: "Mixed SPL + Token-2022 ETF",
      symbol: "MIX22",
      mintFeeBps: 25,
      components: [
        { componentMint: splMint, unitsPerShare: UPS_SPL, tokenProgram: TOKEN_PROGRAM_ID },
        { componentMint: t22PlainMint, unitsPerShare: UPS_T22_PLAIN, tokenProgram: TOKEN_2022_PROGRAM_ID },
        { componentMint: t22MetaMint, unitsPerShare: UPS_T22_META, tokenProgram: TOKEN_2022_PROGRAM_ID },
      ],
      finalize: true,
    });

    for (const tx of transactions) {
      await sendAndConfirmTransaction(connection, tx, [creator], {
        commitment: "confirmed",
      });
    }

    const etf = await client.fetchEtf(etfId);
    assert.equal(etf.finalized, true);
    assert.equal(etf.componentCount, 3);

    // Fund user ATAs on both SPL Token and Token-2022
    const userSplAta = await getOrCreateAssociatedTokenAccount(
      connection,
      user,
      splMint,
      user.publicKey,
      false,
      "confirmed",
      undefined,
      TOKEN_PROGRAM_ID
    );
    const userT22PlainAta = await getOrCreateAssociatedTokenAccount(
      connection,
      user,
      t22PlainMint,
      user.publicKey,
      false,
      "confirmed",
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    const userT22MetaAta = await getOrCreateAssociatedTokenAccount(
      connection,
      user,
      t22MetaMint,
      user.publicKey,
      false,
      "confirmed",
      undefined,
      TOKEN_2022_PROGRAM_ID
    );

    const shares = 2_000_000n; // 2.000000 ETF shares
    await mintTo(connection, creator, splMint, userSplAta.address, creator, shares * UPS_SPL, [], undefined, TOKEN_PROGRAM_ID);
    await mintTo(connection, creator, t22PlainMint, userT22PlainAta.address, creator, shares * UPS_T22_PLAIN, [], undefined, TOKEN_2022_PROGRAM_ID);
    await mintTo(connection, creator, t22MetaMint, userT22MetaAta.address, creator, shares * UPS_T22_META, [], undefined, TOKEN_2022_PROGRAM_ID);

    // Mint shares using high-level buildMintTransaction (auto-detects SPL & Token-2022 vaults)
    const { transaction: mintTx, quote } = await client.buildMintTransaction({
      user: user.publicKey,
      etf,
      shares,
    });
    await sendAndConfirmTransaction(connection, mintTx, [user], {
      commitment: "confirmed",
    });

    const expectedQuote = quoteMint(shares, 25, etf.components);
    assert.equal(quote.userShares, expectedQuote.userShares);
    assert.equal(quote.feeShares, expectedQuote.feeShares);
    assert.equal(quote.userShares + quote.feeShares, shares);

    // Verify 1:1 solvency via SDK fetchVaultBalances
    const etfAfterMint = await client.fetchEtf(etfId);
    assert.equal(etfAfterMint.totalShares, shares);

    const solvency = await client.fetchVaultBalances(etfAfterMint);
    assert.equal(solvency.isSolvent, true);
    assert.equal(solvency.isExact, true);
    assert.equal(solvency.vaults[0].tokenProgram.toBase58(), TOKEN_PROGRAM_ID.toBase58());
    assert.equal(solvency.vaults[1].tokenProgram.toBase58(), TOKEN_2022_PROGRAM_ID.toBase58());
    assert.equal(solvency.vaults[2].tokenProgram.toBase58(), TOKEN_2022_PROGRAM_ID.toBase58());
    assert.equal(
      verifyBasketBacking(
        solvency.vaults.map((v) => v.balance),
        etfAfterMint.totalShares,
        [UPS_SPL, UPS_T22_PLAIN, UPS_T22_META]
      ),
      true
    );

    // Verify live Proof-of-Reserve CLI (laired-verify) reads mixed SPL + Token-2022 vaults cleanly
    const { report, exitCode } = await runProofOfReserveAudit({
      rpcUrl: RPC_URL,
      programId: LAIRED_PROGRAM_ID.toBase58(),
      json: true,
      help: false,
    });
    assert.equal(exitCode, 0);
    assert.equal(report.summary.allFinalizedSolvent, true);
    assert.equal(report.summary.allFinalizedExact, true);
    const auditedMix = report.etfs.find((e) => e.symbol === "MIX22");
    assert.ok(auditedMix);
    assert.equal(auditedMix.vaults[0].tokenStandard, "SPL");
    assert.equal(auditedMix.vaults[1].tokenStandard, "Token-2022");
    assert.equal(auditedMix.vaults[2].tokenStandard, "Token-2022");

    // Pause minting on this ETF and confirm unconditional redemption still succeeds!
    const pauseIx = await client.buildSetEtfMintPausedIx({
      caller: creator.publicKey,
      etfId,
      paused: true,
    });
    await sendIxs(connection, creator, [], [pauseIx]);

    // User redeems all userShares while paused
    const { transaction: userRedeemTx } = await client.buildRedeemTransaction({
      user: user.publicKey,
      etf: etfAfterMint,
      shares: quote.userShares,
    });
    await sendAndConfirmTransaction(connection, userRedeemTx, [user], {
      commitment: "confirmed",
    });

    // Treasury redeems all feeShares while paused (auto-creates Token-2022 ATAs!)
    const etfAfterUserRedeem = await client.fetchEtf(etfId);
    const { transaction: treasuryRedeemTx } = await client.buildRedeemTransaction({
      user: treasury.publicKey,
      etf: etfAfterUserRedeem,
      shares: quote.feeShares,
    });
    await sendAndConfirmTransaction(connection, treasuryRedeemTx, [treasury], {
      commitment: "confirmed",
    });

    // Confirm complete zero-dust unwind across all 3 SPL + Token-2022 custody vaults
    const etfFinal = await client.fetchEtf(etfId);
    assert.equal(etfFinal.totalShares, 0n);
    const finalSolvency = await client.fetchVaultBalances(etfFinal);
    assert.equal(finalSolvency.isExact, true);
    for (const v of finalSolvency.vaults) {
      assert.equal(v.balance, 0n);
    }

    // Confirm user received exact proportional underlying amounts back
    const userSplBal = (await getAccount(connection, userSplAta.address, "confirmed", TOKEN_PROGRAM_ID)).amount;
    const userT22PlainBal = (await getAccount(connection, userT22PlainAta.address, "confirmed", TOKEN_2022_PROGRAM_ID)).amount;
    const userT22MetaBal = (await getAccount(connection, userT22MetaAta.address, "confirmed", TOKEN_2022_PROGRAM_ID)).amount;
    assert.equal(userSplBal, quote.userShares * UPS_SPL);
    assert.equal(userT22PlainBal, quote.userShares * UPS_T22_PLAIN);
    assert.equal(userT22MetaBal, quote.userShares * UPS_T22_META);
  });

  it("2. rejects unsafe Token-2022 mints (TransferFeeConfig, PermanentDelegate, NonTransferable, TransferHook, DefaultFrozen)", async () => {
    const etfId = 101n;
    const createIx = await client.buildCreateEtfIx({
      creator: creator.publicKey,
      etfId,
      name: "Reject Unsafe T22 ETF",
      symbol: "NOPE22",
      mintFeeBps: 0,
    });
    await sendIxs(connection, creator, [], [createIx]);

    // 2a. TransferFeeConfig
    const feeMint = await createToken2022MintWithExtensions({
      connection,
      payer: creator,
      decimals: 6,
      extensions: [ExtensionType.TransferFeeConfig],
      buildExtensionIxs: (mintPk) => [
        createInitializeTransferFeeConfigInstruction(
          mintPk,
          creator.publicKey,
          creator.publicKey,
          100, // 1% fee
          1_000_000n,
          TOKEN_2022_PROGRAM_ID
        ),
      ],
    });
    await expectFail(async () => {
      const ix = await client.buildAddComponentIx({
        creator: creator.publicKey,
        etfId,
        componentMint: feeMint,
        unitsPerShare: 1_000n,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      });
      await sendIxs(connection, creator, [], [ix]);
    }, "Token-2022 mint with TransferFeeConfig");

    // 2b. PermanentDelegate
    const delegateMint = await createToken2022MintWithExtensions({
      connection,
      payer: creator,
      decimals: 6,
      extensions: [ExtensionType.PermanentDelegate],
      buildExtensionIxs: (mintPk) => [
        createInitializePermanentDelegateInstruction(
          mintPk,
          creator.publicKey,
          TOKEN_2022_PROGRAM_ID
        ),
      ],
    });
    await expectFail(async () => {
      const ix = await client.buildAddComponentIx({
        creator: creator.publicKey,
        etfId,
        componentMint: delegateMint,
        unitsPerShare: 1_000n,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      });
      await sendIxs(connection, creator, [], [ix]);
    }, "Token-2022 mint with PermanentDelegate");

    // 2c. NonTransferable
    const nonTransferableMint = await createToken2022MintWithExtensions({
      connection,
      payer: creator,
      decimals: 6,
      extensions: [ExtensionType.NonTransferable],
      buildExtensionIxs: (mintPk) => [
        createInitializeNonTransferableMintInstruction(
          mintPk,
          TOKEN_2022_PROGRAM_ID
        ),
      ],
    });
    await expectFail(async () => {
      const ix = await client.buildAddComponentIx({
        creator: creator.publicKey,
        etfId,
        componentMint: nonTransferableMint,
        unitsPerShare: 1_000n,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      });
      await sendIxs(connection, creator, [], [ix]);
    }, "Token-2022 mint with NonTransferable");

    // 2d. TransferHook
    const hookMint = await createToken2022MintWithExtensions({
      connection,
      payer: creator,
      decimals: 6,
      extensions: [ExtensionType.TransferHook],
      buildExtensionIxs: (mintPk) => [
        createInitializeTransferHookInstruction(
          mintPk,
          creator.publicKey,
          Keypair.generate().publicKey,
          TOKEN_2022_PROGRAM_ID
        ),
      ],
    });
    await expectFail(async () => {
      const ix = await client.buildAddComponentIx({
        creator: creator.publicKey,
        etfId,
        componentMint: hookMint,
        unitsPerShare: 1_000n,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      });
      await sendIxs(connection, creator, [], [ix]);
    }, "Token-2022 mint with TransferHook");

    // 2e. DefaultAccountState::Frozen
    const frozenMint = await createToken2022MintWithExtensions({
      connection,
      payer: creator,
      decimals: 6,
      freezeAuthority: creator.publicKey,
      extensions: [ExtensionType.DefaultAccountState],
      buildExtensionIxs: (mintPk) => [
        createInitializeDefaultAccountStateInstruction(
          mintPk,
          AccountState.Frozen,
          TOKEN_2022_PROGRAM_ID
        ),
      ],
    });
    await expectFail(async () => {
      const ix = await client.buildAddComponentIx({
        creator: creator.publicKey,
        etfId,
        componentMint: frozenMint,
        unitsPerShare: 1_000n,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      });
      await sendIxs(connection, creator, [], [ix]);
    }, "Token-2022 mint with DefaultAccountState::Frozen");

    // Basket must still have 0 components after all 5 rejections
    const etfAfter = await client.fetchEtf(etfId);
    assert.equal(etfAfter.componentCount, 0);
  });

  it("3. enforces Strict Trustless default vs opt-in Regulated RWA mode (PermanentDelegate, 0-bps TransferFeeConfig, and hard rejections)", async () => {
    // Mint A: Token-2022 with PermanentDelegate (Backed xStocks-style issuer control)
    const permDelMint = await createToken2022MintWithExtensions({
      connection,
      payer: creator,
      decimals: 8,
      extensions: [ExtensionType.PermanentDelegate],
      buildExtensionIxs: (mintPk) => [
        createInitializePermanentDelegateInstruction(
          mintPk,
          creator.publicKey,
          TOKEN_2022_PROGRAM_ID
        ),
      ],
    });

    // Mint B: Token-2022 with PermanentDelegate + 0-bps TransferFeeConfig (Paxos PAXG-style)
    const zeroFeeRwaMint = await createToken2022MintWithExtensions({
      connection,
      payer: creator,
      decimals: 6,
      extensions: [ExtensionType.PermanentDelegate, ExtensionType.TransferFeeConfig],
      buildExtensionIxs: (mintPk) => [
        createInitializePermanentDelegateInstruction(
          mintPk,
          creator.publicKey,
          TOKEN_2022_PROGRAM_ID
        ),
        createInitializeTransferFeeConfigInstruction(
          mintPk,
          creator.publicKey,
          creator.publicKey,
          0,
          0n,
          TOKEN_2022_PROGRAM_ID
        ),
      ],
    });

    // 3a. Strict Trustless basket (default allowIssuerControlled = false) MUST reject both
    const strictEtfId = 301n;
    const createStrictIx = await client.buildCreateEtfIx({
      creator: creator.publicKey,
      etfId: strictEtfId,
      name: "Strict Rejects RWA",
      symbol: "STRCT",
      mintFeeBps: 0,
    });
    await sendIxs(connection, creator, [], [createStrictIx]);
    const strictEtf = await client.fetchEtf(strictEtfId);
    assert.equal(strictEtf.allowIssuerControlled, false);

    await expectFail(async () => {
      const ix = await client.buildAddComponentIx({
        creator: creator.publicKey,
        etfId: strictEtfId,
        componentMint: permDelMint,
        unitsPerShare: 100n,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      });
      await sendIxs(connection, creator, [], [ix]);
    }, "Strict basket rejects PermanentDelegate");

    await expectFail(async () => {
      const ix = await client.buildAddComponentIx({
        creator: creator.publicKey,
        etfId: strictEtfId,
        componentMint: zeroFeeRwaMint,
        unitsPerShare: 100n,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      });
      await sendIxs(connection, creator, [], [ix]);
    }, "Strict basket rejects 0-bps TransferFeeConfig + PermanentDelegate");

    // 3b. Opt-in Regulated RWA basket (allowIssuerControlled = true)
    const rwaEtfId = 302n;
    const createRwaIx = await client.buildCreateEtfIx({
      creator: creator.publicKey,
      etfId: rwaEtfId,
      name: "Regulated RWA Basket",
      symbol: "RWAE",
      mintFeeBps: 10,
      allowIssuerControlled: true,
    });
    const createRwaSig = await sendIxs(connection, creator, [], [createRwaIx]);
    const rwaEvents = await client.parseTransactionEvents(createRwaSig);
    const createdEvt = rwaEvents.find((e) => e.name === "EtfCreated");
    assert.ok(createdEvt, "Expected EtfCreated event");
    assert.equal(createdEvt.data.allowIssuerControlled, true);

    const rwaEtfBefore = await client.fetchEtf(rwaEtfId);
    assert.equal(rwaEtfBefore.allowIssuerControlled, true);

    // 3c. Regulated RWA basket MUST STILL reject non-zero TransferFeeConfig (50 bps)
    const nonzeroFeeMint = await createToken2022MintWithExtensions({
      connection,
      payer: creator,
      decimals: 6,
      extensions: [ExtensionType.PermanentDelegate, ExtensionType.TransferFeeConfig],
      buildExtensionIxs: (mintPk) => [
        createInitializePermanentDelegateInstruction(
          mintPk,
          creator.publicKey,
          TOKEN_2022_PROGRAM_ID
        ),
        createInitializeTransferFeeConfigInstruction(
          mintPk,
          creator.publicKey,
          creator.publicKey,
          50,
          1_000_000n,
          TOKEN_2022_PROGRAM_ID
        ),
      ],
    });
    await expectFail(async () => {
      const ix = await client.buildAddComponentIx({
        creator: creator.publicKey,
        etfId: rwaEtfId,
        componentMint: nonzeroFeeMint,
        unitsPerShare: 100n,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      });
      await sendIxs(connection, creator, [], [ix]);
    }, "Regulated RWA basket still rejects non-zero TransferFeeConfig");

    // 3d. Regulated RWA basket MUST STILL reject active TransferHook (programId != null)
    const activeHookMint = await createToken2022MintWithExtensions({
      connection,
      payer: creator,
      decimals: 6,
      extensions: [ExtensionType.TransferHook],
      buildExtensionIxs: (mintPk) => [
        createInitializeTransferHookInstruction(
          mintPk,
          creator.publicKey,
          Keypair.generate().publicKey,
          TOKEN_2022_PROGRAM_ID
        ),
      ],
    });
    await expectFail(async () => {
      const ix = await client.buildAddComponentIx({
        creator: creator.publicKey,
        etfId: rwaEtfId,
        componentMint: activeHookMint,
        unitsPerShare: 100n,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      });
      await sendIxs(connection, creator, [], [ix]);
    }, "Regulated RWA basket still rejects active TransferHook");

    // 3e. Regulated RWA basket MUST STILL reject NonTransferable
    const ntMint = await createToken2022MintWithExtensions({
      connection,
      payer: creator,
      decimals: 6,
      extensions: [ExtensionType.NonTransferable],
      buildExtensionIxs: (mintPk) => [
        createInitializeNonTransferableMintInstruction(mintPk, TOKEN_2022_PROGRAM_ID),
      ],
    });
    await expectFail(async () => {
      const ix = await client.buildAddComponentIx({
        creator: creator.publicKey,
        etfId: rwaEtfId,
        componentMint: ntMint,
        unitsPerShare: 100n,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      });
      await sendIxs(connection, creator, [], [ix]);
    }, "Regulated RWA basket still rejects NonTransferable");

    // 3f. Regulated RWA basket ACCEPTS both PermanentDelegate and 0-bps TransferFeeConfig + PermanentDelegate
    const addA = await client.buildAddComponentIx({
      creator: creator.publicKey,
      etfId: rwaEtfId,
      componentMint: permDelMint,
      unitsPerShare: 250n,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
    });
    const addB = await client.buildAddComponentIx({
      creator: creator.publicKey,
      etfId: rwaEtfId,
      componentMint: zeroFeeRwaMint,
      unitsPerShare: 500n,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
    });
    const finIx = await client.buildFinalizeEtfIx({
      creator: creator.publicKey,
      etfId: rwaEtfId,
    });
    await sendIxs(connection, creator, [], [addA, addB, finIx]);

    const rwaEtf = await client.fetchEtf(rwaEtfId);
    assert.equal(rwaEtf.finalized, true);
    assert.equal(rwaEtf.componentCount, 2);

    // Fund user with both Regulated RWA tokens
    const userAtaA = await getOrCreateAssociatedTokenAccount(
      connection,
      user,
      permDelMint,
      user.publicKey,
      false,
      "confirmed",
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    const userAtaB = await getOrCreateAssociatedTokenAccount(
      connection,
      user,
      zeroFeeRwaMint,
      user.publicKey,
      false,
      "confirmed",
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    await mintTo(
      connection,
      creator,
      permDelMint,
      userAtaA.address,
      creator,
      1_000_000_000n,
      [],
      undefined,
      TOKEN_2022_PROGRAM_ID
    );
    await mintTo(
      connection,
      creator,
      zeroFeeRwaMint,
      userAtaB.address,
      creator,
      2_000_000_000n,
      [],
      undefined,
      TOKEN_2022_PROGRAM_ID
    );

    // Mint 1,000,000 raw shares (1.000000 RWAE) via transfer_checked
    const sharesToMint = 1_000_000n;
    const builtMint = await client.buildMintTransaction({
      user: user.publicKey,
      etf: rwaEtf,
      shares: sharesToMint,
      treasury: treasury.publicKey,
    });
    await sendAndConfirmTransaction(connection, builtMint.transaction, [user], {
      commitment: "confirmed",
    });

    // Verify exact 1:1 vault backing
    const rwaEtfAfterMint = await client.fetchEtf(rwaEtfId);
    assert.equal(rwaEtfAfterMint.totalShares, sharesToMint);
    const solvency = await client.fetchVaultBalances(rwaEtfAfterMint);
    assert.equal(solvency.isSolvent, true);
    assert.equal(solvency.isExact, true);
    assert.equal(solvency.vaults[0].balance, sharesToMint * 250n);
    assert.equal(solvency.vaults[1].balance, sharesToMint * 500n);

    // Redeem user's shares 1:1 back out of custody vaults
    const expectedQuote = quoteMint(sharesToMint, rwaEtf.mintFeeBps, rwaEtf.components);
    const builtRedeem = await client.buildRedeemTransaction({
      user: user.publicKey,
      etf: rwaEtfAfterMint,
      shares: expectedQuote.userShares,
    });
    await sendAndConfirmTransaction(connection, builtRedeem.transaction, [user], {
      commitment: "confirmed",
    });

    const rwaEtfAfterRedeem = await client.fetchEtf(rwaEtfId);
    assert.equal(rwaEtfAfterRedeem.totalShares, expectedQuote.feeShares);
    const solvencyAfterRedeem = await client.fetchVaultBalances(rwaEtfAfterRedeem);
    assert.equal(solvencyAfterRedeem.isExact, true);
    assert.equal(solvencyAfterRedeem.isSolvent, true);
  });
});

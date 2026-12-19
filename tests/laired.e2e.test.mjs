import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  Transaction,
  sendAndConfirmTransaction,
} = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@coral-xyz/anchor");
const {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  getAccount,
} = require("@solana/spl-token");

const {
  LairedClient,
  LAIRED_PROGRAM_ID,
  deriveEtfPda,
  deriveEtfMintPda,
  deriveVaultPda,
  quoteMint,
  quoteRedeem,
  verifyBasketBacking,
} = require("../sdk/dist/index.js");

const RPC_URL = process.env.LAIRED_RPC_URL || "http://127.0.0.1:18899";

async function airdrop(connection, pubkey, sol = 10) {
  const sig = await connection.requestAirdrop(pubkey, sol * LAMPORTS_PER_SOL);
  await connection.confirmTransaction(sig, "confirmed");
}

async function sendIx(connection, ix, signers) {
  const tx = new Transaction().add(ix);
  return sendAndConfirmTransaction(connection, tx, signers, {
    commitment: "confirmed",
    skipPreflight: false,
  });
}

async function expectTxFail(fn, label) {
  let failed = false;
  try {
    await fn();
  } catch (err) {
    failed = true;
  }
  assert.equal(failed, true, `Expected transaction to fail: ${label}`);
}

describe("Laired SBF End-to-End Integration Tests", () => {
  const connection = new Connection(RPC_URL, "confirmed");
  const authority = Keypair.generate();
  const treasury = Keypair.generate();
  const creator = Keypair.generate();
  const user = Keypair.generate();
  const attacker = Keypair.generate();

  let client;
  let mintA, mintB, mintC;
  let userAtaA, userAtaB, userAtaC;

  // Component weights (raw base units per 1 raw ETF share unit):
  // 1 whole UI ETF share = 10^6 raw share units
  const UPS_A = 10n;  // 6 dec
  const UPS_B = 100n; // 9 dec
  const UPS_C = 25n;  // 6 dec

  before(async () => {
    await Promise.all([
      airdrop(connection, authority.publicKey, 10),
      airdrop(connection, treasury.publicKey, 5),
      airdrop(connection, creator.publicKey, 10),
      airdrop(connection, user.publicKey, 10),
      airdrop(connection, attacker.publicKey, 5),
    ]);

    const provider = new AnchorProvider(
      connection,
      new Wallet(authority),
      { commitment: "confirmed" }
    );
    client = new LairedClient(provider, LAIRED_PROGRAM_ID);

    // Create 3 SPL component mints
    mintA = await createMint(connection, authority, authority.publicKey, null, 6);
    mintB = await createMint(connection, authority, authority.publicKey, null, 9);
    mintC = await createMint(connection, authority, authority.publicKey, null, 6);

    // Fund user ATAs for all 3 components
    userAtaA = (await getOrCreateAssociatedTokenAccount(connection, user, mintA, user.publicKey)).address;
    userAtaB = (await getOrCreateAssociatedTokenAccount(connection, user, mintB, user.publicKey)).address;
    userAtaC = (await getOrCreateAssociatedTokenAccount(connection, user, mintC, user.publicKey)).address;

    await mintTo(connection, authority, mintA, userAtaA, authority, 10_000_000_000n);
    await mintTo(connection, authority, mintB, userAtaB, authority, 100_000_000_000n);
    await mintTo(connection, authority, mintC, userAtaC, authority, 25_000_000_000n);
  });

  it("1. initializes ProtocolConfig and rejects max_mint_fee_bps > 100", async () => {
    const badIx = await client.buildInitializeProtocolIx({
      authority: authority.publicKey,
      treasury: treasury.publicKey,
      maxMintFeeBps: 101,
    });
    await expectTxFail(
      () => sendIx(connection, badIx, [authority]),
      "initialize_protocol with fee > 100 bps"
    );

    const okIx = await client.buildInitializeProtocolIx({
      authority: authority.publicKey,
      treasury: treasury.publicKey,
      maxMintFeeBps: 100,
    });
    await sendIx(connection, okIx, [authority]);

    const cfg = await client.fetchProtocolConfig();
    assert.equal(cfg.authority.toBase58(), authority.publicKey.toBase58());
    assert.equal(cfg.treasury.toBase58(), treasury.publicKey.toBase58());
    assert.equal(cfg.maxMintFeeBps, 100);
    assert.equal(cfg.globalMintPaused, false);
    assert.equal(cfg.etfCount, 0n);
  });

  it("2. creates 3-asset ETF #0 (0 bps fee), enforces creation invariants, and finalizes", async () => {
    // Reject fee > protocol max
    const badFeeIx = await client.buildCreateEtfIx({
      creator: creator.publicKey,
      etfId: 0n,
      name: "Bad Fee ETF",
      symbol: "BAD",
      mintFeeBps: 150,
    });
    await expectTxFail(
      () => sendIx(connection, badFeeIx, [creator]),
      "create_etf with fee > 100 bps"
    );

    // Create ETF #0 with 0 bps fee
    const createIx = await client.buildCreateEtfIx({
      creator: creator.publicKey,
      etfId: 0n,
      name: "Solana Core Trio",
      symbol: "SCT",
      mintFeeBps: 0,
    });
    await sendIx(connection, createIx, [creator]);

    // Reject zero units_per_share
    const zeroUpsIx = await client.buildAddComponentIx({
      creator: creator.publicKey,
      etfId: 0n,
      componentMint: mintA,
      unitsPerShare: 0n,
    });
    await expectTxFail(
      () => sendIx(connection, zeroUpsIx, [creator]),
      "add_component with units_per_share == 0"
    );

    // Reject unauthorized add_component
    const unauthAddIx = await client.buildAddComponentIx({
      creator: attacker.publicKey,
      etfId: 0n,
      componentMint: mintA,
      unitsPerShare: UPS_A,
    });
    await expectTxFail(
      () => sendIx(connection, unauthAddIx, [attacker]),
      "unauthorized add_component"
    );

    // Add 3 unique components: A, B, C
    for (const [mint, ups] of [
      [mintA, UPS_A],
      [mintB, UPS_B],
      [mintC, UPS_C],
    ]) {
      const addIx = await client.buildAddComponentIx({
        creator: creator.publicKey,
        etfId: 0n,
        componentMint: mint,
        unitsPerShare: ups,
      });
      await sendIx(connection, addIx, [creator]);
    }

    // Reject duplicate component mint
    const dupIx = await client.buildAddComponentIx({
      creator: creator.publicKey,
      etfId: 0n,
      componentMint: mintA,
      unitsPerShare: UPS_A,
    });
    await expectTxFail(
      () => sendIx(connection, dupIx, [creator]),
      "duplicate component mint"
    );

    // Reject minting before finalization
    const draftEtf = await client.fetchEtf(0n);
    const userEtfAta0 = (await getOrCreateAssociatedTokenAccount(connection, user, draftEtf.etfMint, user.publicKey)).address;
    const treasuryEtfAta0 = (await getOrCreateAssociatedTokenAccount(connection, treasury, draftEtf.etfMint, treasury.publicKey)).address;
    const preFinalizeMintIx = await client.buildMintSharesIx({
      user: user.publicKey,
      etf: draftEtf,
      shares: 1_000n,
      treasury: treasury.publicKey,
      userEtfAccount: userEtfAta0,
      treasuryEtfAccount: treasuryEtfAta0,
    });
    await expectTxFail(
      () => sendIx(connection, preFinalizeMintIx, [user]),
      "mint_shares before finalize_etf"
    );

    // Finalize ETF #0
    const finIx = await client.buildFinalizeEtfIx({
      creator: creator.publicKey,
      etfId: 0n,
    });
    await sendIx(connection, finIx, [creator]);

    const etf0 = await client.fetchEtf(0n);
    assert.equal(etf0.finalized, true);
    assert.equal(etf0.componentCount, 3);
    assert.equal(etf0.totalShares, 0n);

    // Reject adding component after finalize_etf
    const mintD = await createMint(connection, authority, authority.publicKey, null, 6);
    const postFinAddIx = await client.buildAddComponentIx({
      creator: creator.publicKey,
      etfId: 0n,
      componentMint: mintD,
      unitsPerShare: 1n,
    });
    await expectTxFail(
      () => sendIx(connection, postFinAddIx, [creator]),
      "add_component after finalize_etf"
    );
  });

  it("3. mints 1:1 backed shares (0 bps fee), partially redeems, and fully unwinds to 0", async () => {
    const etf0 = await client.fetchEtf(0n);
    const userEtfAta = (await getOrCreateAssociatedTokenAccount(connection, user, etf0.etfMint, user.publicKey)).address;
    const treasuryEtfAta = (await getOrCreateAssociatedTokenAccount(connection, treasury, etf0.etfMint, treasury.publicKey)).address;

    const initialUserA = (await getAccount(connection, userAtaA)).amount;
    const initialUserB = (await getAccount(connection, userAtaB)).amount;
    const initialUserC = (await getAccount(connection, userAtaC)).amount;

    // Reject 0-share mint
    const zeroMintIx = await client.buildMintSharesIx({
      user: user.publicKey,
      etf: etf0,
      shares: 0n,
      treasury: treasury.publicKey,
      userEtfAccount: userEtfAta,
      treasuryEtfAccount: treasuryEtfAta,
    });
    await expectTxFail(
      () => sendIx(connection, zeroMintIx, [user]),
      "mint_shares(0)"
    );

    // Mint 2_000_000 raw shares (2.0 UI shares)
    const mintShares = 2_000_000n;
    const quote = quoteMint(mintShares, etf0.mintFeeBps, etf0.components);
    assert.equal(quote.userShares, 2_000_000n);
    assert.equal(quote.feeShares, 0n);

    const mintIx = await client.buildMintSharesIx({
      user: user.publicKey,
      etf: etf0,
      shares: mintShares,
      treasury: treasury.publicKey,
      userEtfAccount: userEtfAta,
      treasuryEtfAccount: treasuryEtfAta,
    });
    await sendIx(connection, mintIx, [user]);

    // Verify exact 1:1 vault custody balances
    const vaultsAfterMint = await Promise.all(
      etf0.components.map(async (c) => (await getAccount(connection, c.vault)).amount)
    );
    assert.deepEqual(vaultsAfterMint, [
      mintShares * UPS_A,
      mintShares * UPS_B,
      mintShares * UPS_C,
    ]);
    assert.equal(
      verifyBasketBacking(vaultsAfterMint, mintShares, [UPS_A, UPS_B, UPS_C]),
      true
    );
    assert.equal((await getAccount(connection, userEtfAta)).amount, mintShares);
    assert.equal((await getAccount(connection, treasuryEtfAta)).amount, 0n);
    assert.equal((await client.fetchEtf(0n)).totalShares, mintShares);

    // Reject 0-share redeem & over-redemption
    const zeroRedeemIx = await client.buildRedeemSharesIx({
      user: user.publicKey,
      etf: etf0,
      shares: 0n,
      userEtfAccount: userEtfAta,
    });
    await expectTxFail(
      () => sendIx(connection, zeroRedeemIx, [user]),
      "redeem_shares(0)"
    );

    const overRedeemIx = await client.buildRedeemSharesIx({
      user: user.publicKey,
      etf: etf0,
      shares: mintShares + 1n,
      userEtfAccount: userEtfAta,
    });
    await expectTxFail(
      () => sendIx(connection, overRedeemIx, [user]),
      "redeem_shares(totalShares + 1)"
    );

    // Partial redeem: 750_000 shares
    const partial = 750_000n;
    const redeemQuote = quoteRedeem(partial, etf0.components);
    const partialRedeemIx = await client.buildRedeemSharesIx({
      user: user.publicKey,
      etf: etf0,
      shares: partial,
      userEtfAccount: userEtfAta,
    });
    await sendIx(connection, partialRedeemIx, [user]);

    const remaining = mintShares - partial;
    const vaultsAfterPartial = await Promise.all(
      etf0.components.map(async (c) => (await getAccount(connection, c.vault)).amount)
    );
    assert.deepEqual(vaultsAfterPartial, [
      remaining * UPS_A,
      remaining * UPS_B,
      remaining * UPS_C,
    ]);
    assert.equal(redeemQuote.returnedComponents[0].rawAmount, partial * UPS_A);
    assert.equal((await client.fetchEtf(0n)).totalShares, remaining);

    // Full unwind of remaining shares -> 0 supply, 0 vaults, exact conservation of underlying
    const fullRedeemIx = await client.buildRedeemSharesIx({
      user: user.publicKey,
      etf: etf0,
      shares: remaining,
      userEtfAccount: userEtfAta,
    });
    await sendIx(connection, fullRedeemIx, [user]);

    const vaultsAfterFull = await Promise.all(
      etf0.components.map(async (c) => (await getAccount(connection, c.vault)).amount)
    );
    assert.deepEqual(vaultsAfterFull, [0n, 0n, 0n]);
    assert.equal((await client.fetchEtf(0n)).totalShares, 0n);
    assert.equal((await getAccount(connection, userEtfAta)).amount, 0n);
    assert.equal((await getAccount(connection, userAtaA)).amount, initialUserA);
    assert.equal((await getAccount(connection, userAtaB)).amount, initialUserB);
    assert.equal((await getAccount(connection, userAtaC)).amount, initialUserC);
  });

  it("4. mints with 50 bps fee, splits user/treasury shares, preserves 1:1 backing, and fully unwinds", async () => {
    await sendIx(
      connection,
      await client.buildCreateEtfIx({
        creator: creator.publicKey,
        etfId: 1n,
        name: "Laired Fee ETF",
        symbol: "LFEE",
        mintFeeBps: 50,
      }),
      [creator]
    );
    for (const [mint, ups] of [
      [mintA, UPS_A],
      [mintB, UPS_B],
      [mintC, UPS_C],
    ]) {
      await sendIx(
        connection,
        await client.buildAddComponentIx({
          creator: creator.publicKey,
          etfId: 1n,
          componentMint: mint,
          unitsPerShare: ups,
        }),
        [creator]
      );
    }
    await sendIx(
      connection,
      await client.buildFinalizeEtfIx({ creator: creator.publicKey, etfId: 1n }),
      [creator]
    );

    const etf1 = await client.fetchEtf(1n);
    const userEtfAta = (await getOrCreateAssociatedTokenAccount(connection, user, etf1.etfMint, user.publicKey)).address;
    const treasuryEtfAta = (await getOrCreateAssociatedTokenAccount(connection, treasury, etf1.etfMint, treasury.publicKey)).address;

    const totalMint = 1_000_000n;
    const quote = quoteMint(totalMint, 50, etf1.components);
    assert.equal(quote.userShares, 995_000n);
    assert.equal(quote.feeShares, 5_000n);

    await sendIx(
      connection,
      await client.buildMintSharesIx({
        user: user.publicKey,
        etf: etf1,
        shares: totalMint,
        treasury: treasury.publicKey,
        userEtfAccount: userEtfAta,
        treasuryEtfAccount: treasuryEtfAta,
      }),
      [user]
    );

    // Verify exact split + 100% 1:1 custody backing of total_shares
    assert.equal((await getAccount(connection, userEtfAta)).amount, 995_000n);
    assert.equal((await getAccount(connection, treasuryEtfAta)).amount, 5_000n);
    assert.equal((await client.fetchEtf(1n)).totalShares, 1_000_000n);
    const vaults = await Promise.all(
      etf1.components.map(async (c) => (await getAccount(connection, c.vault)).amount)
    );
    assert.deepEqual(vaults, [
      totalMint * UPS_A,
      totalMint * UPS_B,
      totalMint * UPS_C,
    ]);

    // Both user and treasury redeem 100% of their shares -> vaults drain to 0
    await sendIx(
      connection,
      await client.buildRedeemSharesIx({
        user: user.publicKey,
        etf: etf1,
        shares: 995_000n,
        userEtfAccount: userEtfAta,
      }),
      [user]
    );

    // Create treasury component ATAs so treasury can redeem its fee shares
    const trAtaA = (await getOrCreateAssociatedTokenAccount(connection, treasury, mintA, treasury.publicKey)).address;
    const trAtaB = (await getOrCreateAssociatedTokenAccount(connection, treasury, mintB, treasury.publicKey)).address;
    const trAtaC = (await getOrCreateAssociatedTokenAccount(connection, treasury, mintC, treasury.publicKey)).address;

    await sendIx(
      connection,
      await client.buildRedeemSharesIx({
        user: treasury.publicKey,
        etf: etf1,
        shares: 5_000n,
        userEtfAccount: treasuryEtfAta,
        userComponentAccounts: [trAtaA, trAtaB, trAtaC],
      }),
      [treasury]
    );

    const vaultsAfter = await Promise.all(
      etf1.components.map(async (c) => (await getAccount(connection, c.vault)).amount)
    );
    assert.deepEqual(vaultsAfter, [0n, 0n, 0n]);
    assert.equal((await client.fetchEtf(1n)).totalShares, 0n);
    assert.equal((await getAccount(connection, trAtaA)).amount, 5_000n * UPS_A);
    assert.equal((await getAccount(connection, trAtaB)).amount, 5_000n * UPS_B);
    assert.equal((await getAccount(connection, trAtaC)).amount, 5_000n * UPS_C);
  });

  it("5. enforces pause gates on mint_shares ONLY — redeem_shares succeeds unconditionally under ETF & global pause", async () => {
    const etf0 = await client.fetchEtf(0n);
    const userEtfAta = (await getOrCreateAssociatedTokenAccount(connection, user, etf0.etfMint, user.publicKey)).address;
    const treasuryEtfAta = (await getOrCreateAssociatedTokenAccount(connection, treasury, etf0.etfMint, treasury.publicKey)).address;

    // Mint 1_000_000 shares while unpaused
    await sendIx(
      connection,
      await client.buildMintSharesIx({
        user: user.publicKey,
        etf: etf0,
        shares: 1_000_000n,
        treasury: treasury.publicKey,
        userEtfAccount: userEtfAta,
        treasuryEtfAccount: treasuryEtfAta,
      }),
      [user]
    );

    // Unauthorized caller cannot pause ETF or global
    await expectTxFail(
      async () =>
        sendIx(
          connection,
          await client.buildSetEtfMintPausedIx({
            caller: attacker.publicKey,
            etfId: 0n,
            paused: true,
          }),
          [attacker]
        ),
      "unauthorized set_etf_mint_paused"
    );
    await expectTxFail(
      async () =>
        sendIx(
          connection,
          await client.buildSetGlobalMintPausedIx({
            authority: attacker.publicKey,
            paused: true,
          }),
          [attacker]
        ),
      "unauthorized set_global_mint_paused"
    );

    // Pause ETF #0 minting
    await sendIx(
      connection,
      await client.buildSetEtfMintPausedIx({
        caller: creator.publicKey,
        etfId: 0n,
        paused: true,
      }),
      [creator]
    );

    // Mint MUST fail under ETF pause
    await expectTxFail(
      async () =>
        sendIx(
          connection,
          await client.buildMintSharesIx({
            user: user.publicKey,
            etf: etf0,
            shares: 100_000n,
            treasury: treasury.publicKey,
            userEtfAccount: userEtfAta,
            treasuryEtfAccount: treasuryEtfAta,
          }),
          [user]
        ),
      "mint_shares while etf.mint_paused == true"
    );

    // Redeem MUST SUCCEED unconditionally while ETF is paused!
    await sendIx(
      connection,
      await client.buildRedeemSharesIx({
        user: user.publicKey,
        etf: etf0,
        shares: 400_000n,
        userEtfAccount: userEtfAta,
      }),
      [user]
    );
    assert.equal((await client.fetchEtf(0n)).totalShares, 600_000n);

    // Unpause ETF #0, then enable GLOBAL mint pause
    await sendIx(
      connection,
      await client.buildSetEtfMintPausedIx({
        caller: creator.publicKey,
        etfId: 0n,
        paused: false,
      }),
      [creator]
    );
    await sendIx(
      connection,
      await client.buildSetGlobalMintPausedIx({
        authority: authority.publicKey,
        paused: true,
      }),
      [authority]
    );

    // Mint MUST fail under global pause
    await expectTxFail(
      async () =>
        sendIx(
          connection,
          await client.buildMintSharesIx({
            user: user.publicKey,
            etf: etf0,
            shares: 100_000n,
            treasury: treasury.publicKey,
            userEtfAccount: userEtfAta,
            treasuryEtfAccount: treasuryEtfAta,
          }),
          [user]
        ),
      "mint_shares while global_mint_paused == true"
    );

    // Redeem MUST STILL SUCCEED unconditionally under global pause!
    await sendIx(
      connection,
      await client.buildRedeemSharesIx({
        user: user.publicKey,
        etf: etf0,
        shares: 600_000n,
        userEtfAccount: userEtfAta,
      }),
      [user]
    );
    assert.equal((await client.fetchEtf(0n)).totalShares, 0n);

    // Unpause global mint
    await sendIx(
      connection,
      await client.buildSetGlobalMintPausedIx({
        authority: authority.publicKey,
        paused: false,
      }),
      [authority]
    );
    assert.equal((await client.fetchProtocolConfig()).globalMintPaused, false);
  });
});

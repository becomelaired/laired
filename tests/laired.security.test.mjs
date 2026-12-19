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
  getAssociatedTokenAddressSync,
  mintTo,
  getAccount,
  TOKEN_PROGRAM_ID,
} = require("@solana/spl-token");

const {
  LairedClient,
  LAIRED_PROGRAM_ID,
  fetchProtocolConfig,
  fetchEtf,
  fetchAllEtfs,
  fetchVaultBalances,
  ensureAtaInstructions,
  quoteMint,
  quoteRedeem,
} = require("../sdk/dist/index.js");

const RPC_URL = process.env.LAIRED_RPC_URL || "http://127.0.0.1:18899";

async function airdrop(connection, pubkey, sol = 10) {
  const sig = await connection.requestAirdrop(pubkey, sol * LAMPORTS_PER_SOL);
  await connection.confirmTransaction(sig, "confirmed");
}

async function sendTx(connection, tx, signers) {
  return sendAndConfirmTransaction(connection, tx, signers, {
    commitment: "confirmed",
    skipPreflight: false,
  });
}

async function sendIx(connection, ix, signers) {
  const tx = new Transaction().add(ix);
  return sendTx(connection, tx, signers);
}

async function expectTxFail(fn, label) {
  let failed = false;
  try {
    await fn();
  } catch {
    failed = true;
  }
  assert.equal(failed, true, `Expected transaction to fail: ${label}`);
}

async function tokenBalance(connection, ata) {
  try {
    const acc = await getAccount(connection, ata);
    return acc.amount;
  } catch {
    return 0n;
  }
}

describe("Laired Milestone 3 Security, Stress & SDK Handoff SBF Tests", () => {
  const connection = new Connection(RPC_URL, "confirmed");
  const authority = Keypair.generate();
  const treasury = Keypair.generate();
  const newTreasury = Keypair.generate();
  const creator = Keypair.generate();
  const attacker = Keypair.generate();
  const holders = [
    Keypair.generate(), // Alice
    Keypair.generate(), // Bob
    Keypair.generate(), // Carol
    Keypair.generate(), // Dave
  ];

  let client;

  before(async () => {
    await Promise.all([
      airdrop(connection, authority.publicKey, 15),
      airdrop(connection, treasury.publicKey, 5),
      airdrop(connection, newTreasury.publicKey, 5),
      airdrop(connection, creator.publicKey, 15),
      airdrop(connection, attacker.publicKey, 5),
      ...holders.map((h) => airdrop(connection, h.publicKey, 10)),
    ]);

    const provider = new AnchorProvider(connection, new Wallet(authority), {
      commitment: "confirmed",
    });
    client = new LairedClient(provider, LAIRED_PROGRAM_ID);

    // Initialize singleton ProtocolConfig with max_mint_fee_bps = 100
    const initIx = await client.buildInitializeProtocolIx({
      authority: authority.publicKey,
      treasury: treasury.publicKey,
      maxMintFeeBps: 100,
    });
    await sendIx(connection, initIx, [authority]);
  });

  it("1. max-component (8 mixed-decimal SPL tokens: 0,2,4,6,6,8,8,9) on-chain ETF mint & full unwind", async () => {
    const decimalsList = [0, 2, 4, 6, 6, 8, 8, 9];
    const upsList = [1n, 7n, 13n, 25n, 100n, 333n, 1000n, 5000n];
    const mints = [];
    for (const dec of decimalsList) {
      const m = await createMint(connection, authority, authority.publicKey, null, dec);
      mints.push(m);
    }
    const extraMint9 = await createMint(connection, authority, authority.publicKey, null, 6);

    // Build batched create + 8 add_component transactions via SDK helper (unfinalized first)
    const built = await client.buildCreateEtfTransactions({
      creator: creator.publicKey,
      etfId: 0n,
      name: "Laired Max 8 Mixed Decimals",
      symbol: "LMAX8",
      mintFeeBps: 0,
      components: mints.map((m, i) => ({
        componentMint: m,
        unitsPerShare: upsList[i],
      })),
      finalize: false,
      maxComponentsPerTx: 3,
    });

    assert.equal(built.vaults.length, 8);
    assert.ok(built.transactions.length >= 3, "Should chunk 8 components safely across txs");
    for (const tx of built.transactions) {
      await sendTx(connection, tx, [creator]);
    }

    // 9th component must be rejected (MAX_COMPONENTS = 8)
    await expectTxFail(async () => {
      const add9Ix = await client.buildAddComponentIx({
        creator: creator.publicKey,
        etfId: 0n,
        componentMint: extraMint9,
        unitsPerShare: 10n,
      });
      await sendIx(connection, add9Ix, [creator]);
    }, "9th component exceeds MAX_COMPONENTS=8");

    // Finalize the 8-component on-chain ETF
    const finIx = await client.buildFinalizeEtfIx({
      creator: creator.publicKey,
      etfId: 0n,
    });
    await sendIx(connection, finIx, [creator]);

    const etf = await fetchEtf(connection, 0n);
    assert.equal(etf.finalized, true);
    assert.equal(etf.componentCount, 8);
    assert.deepEqual(
      etf.components.map((c) => c.decimals),
      decimalsList
    );

    // Fund Alice with exact required amounts + surplus for all 8 mixed-decimal tokens
    const alice = holders[0];
    const mintShares = 500_000n;
    const expectedQuote = quoteMint(mintShares, 0, etf.components);
    const aliceBefore = [];
    for (let i = 0; i < 8; i++) {
      const ata = (
        await getOrCreateAssociatedTokenAccount(connection, alice, mints[i], alice.publicKey)
      ).address;
      const fundAmt = expectedQuote.requiredDeposits[i].rawAmount + 1_000n;
      await mintTo(connection, authority, mints[i], ata, authority, fundAmt);
      aliceBefore.push(await tokenBalance(connection, ata));
    }

    // Mint using SDK buildMintTransaction (auto-creates user & treasury ETF share ATAs)
    const { transaction: mintTx, quote: mQuote, createdAtas } =
      await client.buildMintTransaction({
        user: alice.publicKey,
        etf,
        shares: mintShares,
        treasury: treasury.publicKey,
      });
    assert.equal(mQuote.userShares, mintShares);
    assert.equal(mQuote.feeShares, 0n);
    assert.ok(createdAtas.length >= 1, "Should auto-create missing ETF share ATA");
    await sendTx(connection, mintTx, [alice]);

    // Verify exact 1:1 custody vault backing across all 8 vaults
    const etfAfterMint = await fetchEtf(connection, 0n);
    assert.equal(etfAfterMint.totalShares, mintShares);
    const solvencyAfterMint = await fetchVaultBalances(connection, etfAfterMint);
    assert.equal(solvencyAfterMint.isSolvent, true);
    assert.equal(solvencyAfterMint.isExact, true);
    for (let i = 0; i < 8; i++) {
      assert.equal(
        solvencyAfterMint.vaults[i].balance,
        mintShares * upsList[i],
        `Vault ${i} (dec=${decimalsList[i]}) exact backing`
      );
    }

    // Full unwind using SDK buildRedeemTransaction
    const { transaction: redeemTx, quote: rQuote } =
      await client.buildRedeemTransaction({
        user: alice.publicKey,
        etf: etfAfterMint,
        shares: mintShares,
      });
    assert.equal(rQuote.sharesBurned, mintShares);
    await sendTx(connection, redeemTx, [alice]);

    const etfAfterUnwind = await fetchEtf(connection, 0n);
    assert.equal(etfAfterUnwind.totalShares, 0n);
    const solvencyAfterUnwind = await fetchVaultBalances(connection, etfAfterUnwind);
    assert.equal(solvencyAfterUnwind.isExact, true);
    for (let i = 0; i < 8; i++) {
      assert.equal(solvencyAfterUnwind.vaults[i].balance, 0n, `Vault ${i} unwound to 0`);
      const ata = getAssociatedTokenAddressSync(mints[i], alice.publicKey);
      const afterBal = await tokenBalance(connection, ata);
      assert.equal(afterBal, aliceBefore[i], `Alice recovered 100% of component ${i}`);
    }
  });

  it("2. dust & rounding attack resistance (0-share, 1-unit, 99-unit, 100-unit fee boundary)", async () => {
    const mintX = await createMint(connection, authority, authority.publicKey, null, 6);
    const mintY = await createMint(connection, authority, authority.publicKey, null, 9);

    const built = await client.buildCreateEtfTransactions({
      creator: creator.publicKey,
      etfId: 1n,
      name: "Laired Dust Guard ETF",
      symbol: "LDUST",
      mintFeeBps: 100, // 1.00% hard cap
      components: [
        { componentMint: mintX, unitsPerShare: 3n },
        { componentMint: mintY, unitsPerShare: 7n },
      ],
      finalize: true,
    });
    for (const tx of built.transactions) {
      await sendTx(connection, tx, [creator]);
    }

    const etf = await fetchEtf(connection, 1n);
    const bob = holders[1];
    const bobAtaX = (await getOrCreateAssociatedTokenAccount(connection, bob, mintX, bob.publicKey)).address;
    const bobAtaY = (await getOrCreateAssociatedTokenAccount(connection, bob, mintY, bob.publicKey)).address;
    await mintTo(connection, authority, mintX, bobAtaX, authority, 1_000_000n);
    await mintTo(connection, authority, mintY, bobAtaY, authority, 1_000_000n);

    // Ensure Bob & Treasury ETF ATAs exist for direct ix tests
    const bobEtfAta = (await getOrCreateAssociatedTokenAccount(connection, bob, etf.etfMint, bob.publicKey)).address;
    const treasuryEtfAta = (
      await getOrCreateAssociatedTokenAccount(connection, authority, etf.etfMint, treasury.publicKey, true)
    ).address;

    // 0-share mint and redeem must fail
    await expectTxFail(async () => {
      const ix = await client.buildMintSharesIx({
        user: bob.publicKey,
        etf,
        shares: 0n,
        treasury: treasury.publicKey,
      });
      await sendIx(connection, ix, [bob]);
    }, "mint 0 shares");

    await expectTxFail(async () => {
      const ix = await client.buildRedeemSharesIx({
        user: bob.publicKey,
        etf,
        shares: 0n,
      });
      await sendIx(connection, ix, [bob]);
    }, "redeem 0 shares");

    // 1-unit dust mint (fee = floor(1 * 100 / 10000) = 0, user = 1)
    const xBefore1 = await tokenBalance(connection, bobAtaX);
    const yBefore1 = await tokenBalance(connection, bobAtaY);
    await sendIx(
      connection,
      await client.buildMintSharesIx({ user: bob.publicKey, etf, shares: 1n, treasury: treasury.publicKey }),
      [bob]
    );
    assert.equal(await tokenBalance(connection, bobEtfAta), 1n);
    assert.equal(await tokenBalance(connection, treasuryEtfAta), 0n);

    // Redeem 1-unit dust share -> exact 0 profit, exact 0 vault dust
    await sendIx(
      connection,
      await client.buildRedeemSharesIx({ user: bob.publicKey, etf, shares: 1n }),
      [bob]
    );
    assert.equal(await tokenBalance(connection, bobAtaX), xBefore1);
    assert.equal(await tokenBalance(connection, bobAtaY), yBefore1);

    // 99-unit boundary (fee = floor(99 * 100 / 10000) = 0, user = 99)
    await sendIx(
      connection,
      await client.buildMintSharesIx({ user: bob.publicKey, etf, shares: 99n, treasury: treasury.publicKey }),
      [bob]
    );
    assert.equal(await tokenBalance(connection, bobEtfAta), 99n);
    assert.equal(await tokenBalance(connection, treasuryEtfAta), 0n);
    await sendIx(
      connection,
      await client.buildRedeemSharesIx({ user: bob.publicKey, etf, shares: 99n }),
      [bob]
    );
    assert.equal(await tokenBalance(connection, bobAtaX), xBefore1);
    assert.equal(await tokenBalance(connection, bobAtaY), yBefore1);

    // 100-unit fee boundary (fee = 1, user = 99)
    await sendIx(
      connection,
      await client.buildMintSharesIx({ user: bob.publicKey, etf, shares: 100n, treasury: treasury.publicKey }),
      [bob]
    );
    assert.equal(await tokenBalance(connection, bobEtfAta), 99n);
    assert.equal(await tokenBalance(connection, treasuryEtfAta), 1n);

    // Over-redemption attempt (100 shares when Bob only holds 99) must fail
    await expectTxFail(async () => {
      const ix = await client.buildRedeemSharesIx({ user: bob.publicKey, etf, shares: 100n });
      await sendIx(connection, ix, [bob]);
    }, "over-redeem beyond user balance");

    // Bob redeems 99 shares -> strictly less than deposited (no-free-lunch)
    await sendIx(
      connection,
      await client.buildRedeemSharesIx({ user: bob.publicKey, etf, shares: 99n }),
      [bob]
    );
    assert.equal(await tokenBalance(connection, bobAtaX), xBefore1 - 3n);
    assert.equal(await tokenBalance(connection, bobAtaY), yBefore1 - 7n);

    // Vaults still hold exact 1:1 backing for treasury's 1 fee share
    const etfMid = await fetchEtf(connection, 1n);
    assert.equal(etfMid.totalShares, 1n);
    const midSolvency = await fetchVaultBalances(connection, etfMid);
    assert.equal(midSolvency.isExact, true);
    assert.equal(midSolvency.vaults[0].balance, 3n);
    assert.equal(midSolvency.vaults[1].balance, 7n);

    // Treasury redeems its 1 fee share (auto-creating treasury component ATAs via SDK!)
    const { transaction: trRedeemTx } = await client.buildRedeemTransaction({
      user: treasury.publicKey,
      etf: etfMid,
      shares: 1n,
    });
    await sendTx(connection, trRedeemTx, [treasury]);

    const etfEnd = await fetchEtf(connection, 1n);
    assert.equal(etfEnd.totalShares, 0n);
    const endSolvency = await fetchVaultBalances(connection, etfEnd);
    assert.equal(endSolvency.isExact, true);
    assert.equal(endSolvency.vaults[0].balance, 0n);
    assert.equal(endSolvency.vaults[1].balance, 0n);
  });

  it("3. multi-holder interleaved mint/redeem stress test with step-by-step 1:1 solvency", async () => {
    const compMints = await Promise.all([
      createMint(connection, authority, authority.publicKey, null, 6),
      createMint(connection, authority, authority.publicKey, null, 8),
      createMint(connection, authority, authority.publicKey, null, 9),
      createMint(connection, authority, authority.publicKey, null, 0),
    ]);
    const compUps = [12n, 45n, 250n, 2n];

    const built = await client.buildCreateEtfTransactions({
      creator: creator.publicKey,
      etfId: 2n,
      name: "Laired Multi-Holder Stress",
      symbol: "LMHS",
      mintFeeBps: 50, // 0.50%
      components: compMints.map((m, i) => ({ componentMint: m, unitsPerShare: compUps[i] })),
      finalize: true,
    });
    for (const tx of built.transactions) {
      await sendTx(connection, tx, [creator]);
    }

    const etfInit = await fetchEtf(connection, 2n);

    // Fund all 4 holders across all 4 component mints
    for (const h of holders) {
      for (let i = 0; i < compMints.length; i++) {
        const ata = (
          await getOrCreateAssociatedTokenAccount(connection, h, compMints[i], h.publicKey)
        ).address;
        await mintTo(connection, authority, compMints[i], ata, authority, 5_000_000_000n);
      }
    }

    const allHoldersAndTreasury = [...holders, treasury];
    const checkInvariants = async (stepLabel) => {
      const liveEtf = await fetchEtf(connection, 2n);
      const report = await fetchVaultBalances(connection, liveEtf);
      assert.equal(report.isSolvent, true, `Solvent at ${stepLabel}`);
      assert.equal(report.isExact, true, `Exact 1:1 backing at ${stepLabel}`);

      let sumShares = 0n;
      for (const kp of allHoldersAndTreasury) {
        const ata = getAssociatedTokenAddressSync(
          liveEtf.etfMint,
          kp.publicKey,
          kp.publicKey.equals(treasury.publicKey)
        );
        sumShares += await tokenBalance(connection, ata);
      }
      assert.equal(
        sumShares,
        liveEtf.totalShares,
        `Holder share conservation at ${stepLabel}`
      );
      return liveEtf;
    };

    const doMint = async (holderIdx, shares, label) => {
      const h = holders[holderIdx];
      const liveEtf = await fetchEtf(connection, 2n);
      const { transaction } = await client.buildMintTransaction({
        user: h.publicKey,
        etf: liveEtf,
        shares,
        treasury: treasury.publicKey,
      });
      await sendTx(connection, transaction, [h]);
      return checkInvariants(label);
    };

    const doRedeem = async (kp, shares, label) => {
      const liveEtf = await fetchEtf(connection, 2n);
      const { transaction } = await client.buildRedeemTransaction({
        user: kp.publicKey,
        etf: liveEtf,
        shares,
      });
      await sendTx(connection, transaction, [kp]);
      return checkInvariants(label);
    };

    // 12-step interleaved multi-holder stress trace
    await doMint(0, 100_000n, "step 1: Alice mints 100k");          // Alice +99,500, Tr +500
    await doMint(1, 200_000n, "step 2: Bob mints 200k");            // Bob +199,000, Tr +1,000
    await doRedeem(holders[0], 40_000n, "step 3: Alice redeems 40k"); // Alice 59,500
    await doMint(2, 50_000n, "step 4: Carol mints 50k");            // Carol +49,750, Tr +250
    await doRedeem(holders[1], 199_000n, "step 5: Bob full redeem"); // Bob 0
    await doMint(3, 80_000n, "step 6: Dave mints 80k");             // Dave +79,600, Tr +400
    await doRedeem(holders[2], 20_000n, "step 7: Carol partial redeem"); // Carol 29,750
    await doMint(0, 20_000n, "step 8: Alice re-mints 20k");         // Alice +19,900 -> 79,400, Tr +100
    await doRedeem(holders[3], 79_600n, "step 9: Dave full redeem"); // Dave 0
    await doRedeem(holders[0], 79_400n, "step 10: Alice full redeem"); // Alice 0
    await doRedeem(holders[2], 29_750n, "step 11: Carol full redeem"); // Carol 0

    // Treasury unwinds all accumulated fee shares (500 + 1000 + 250 + 400 + 100 = 2,250)
    const trEtfAta = getAssociatedTokenAddressSync(etfInit.etfMint, treasury.publicKey, true);
    const trShares = await tokenBalance(connection, trEtfAta);
    assert.equal(trShares, 2_250n, "Treasury accumulated exact 0.50% fee shares");
    const finalEtf = await doRedeem(treasury, trShares, "step 12: Treasury full unwind");

    assert.equal(finalEtf.totalShares, 0n, "Total supply unwound to 0");
    const finalReport = await fetchVaultBalances(connection, finalEtf);
    for (let i = 0; i < compMints.length; i++) {
      assert.equal(finalReport.vaults[i].balance, 0n, `Vault ${i} has zero stranded dust`);
    }
  });

  it("4. admin/config edge cases (treasury update, fee bps bounds, pause/unpause with open redemptions)", async () => {
    // Unauthorized update_protocol_config must fail
    await expectTxFail(async () => {
      const ix = await client.buildUpdateProtocolConfigIx({
        authority: attacker.publicKey,
        newTreasury: attacker.publicKey,
      });
      await sendIx(connection, ix, [attacker]);
    }, "unauthorized update_protocol_config");

    // Fee cap > 100 bps must fail
    await expectTxFail(async () => {
      const ix = await client.buildUpdateProtocolConfigIx({
        authority: authority.publicKey,
        newMaxMintFeeBps: 101,
      });
      await sendIx(connection, ix, [authority]);
    }, "max_mint_fee_bps > 100");

    // Authority updates treasury -> newTreasury and lowers max_mint_fee_bps -> 25
    await sendIx(
      connection,
      await client.buildUpdateProtocolConfigIx({
        authority: authority.publicKey,
        newTreasury: newTreasury.publicKey,
        newMaxMintFeeBps: 25,
      }),
      [authority]
    );

    const updatedCfg = await fetchProtocolConfig(connection);
    assert.equal(updatedCfg.treasury.toBase58(), newTreasury.publicKey.toBase58());
    assert.equal(updatedCfg.maxMintFeeBps, 25);

    // Creating an ETF with 50 bps (> 25) must fail
    await expectTxFail(async () => {
      const ix = await client.buildCreateEtfIx({
        creator: creator.publicKey,
        etfId: 3n,
        name: "Over Fee Cap ETF",
        symbol: "OVER",
        mintFeeBps: 50,
      });
      await sendIx(connection, ix, [creator]);
    }, "create_etf exceeding updated max_mint_fee_bps");

    // Creating an ETF with 25 bps succeeds
    const mintZ = await createMint(connection, authority, authority.publicKey, null, 6);
    const built = await client.buildCreateEtfTransactions({
      creator: creator.publicKey,
      etfId: 3n,
      name: "Admin Edge ETF",
      symbol: "ADMN",
      mintFeeBps: 25,
      components: [{ componentMint: mintZ, unitsPerShare: 10n }],
      finalize: true,
    });
    for (const tx of built.transactions) {
      await sendTx(connection, tx, [creator]);
    }

    const etf3 = await fetchEtf(connection, 3n);
    const dave = holders[3];
    const daveAtaZ = (await getOrCreateAssociatedTokenAccount(connection, dave, mintZ, dave.publicKey)).address;
    await mintTo(connection, authority, mintZ, daveAtaZ, authority, 10_000_000n);

    // Passing OLD treasury ATA must fail on mint_shares
    await expectTxFail(async () => {
      const { transaction } = await client.buildMintTransaction({
        user: dave.publicKey,
        etf: etf3,
        shares: 10_000n,
        treasury: treasury.publicKey, // stale treasury!
      });
      await sendTx(connection, transaction, [dave]);
    }, "mint with stale treasury");

    // Minting with updated treasury (auto-fetched from ProtocolConfig!) succeeds
    const { transaction: mintTx } = await client.buildMintTransaction({
      user: dave.publicKey,
      etf: etf3,
      shares: 10_000n,
    });
    await sendTx(connection, mintTx, [dave]);
    const newTrEtfAta = getAssociatedTokenAddressSync(etf3.etfMint, newTreasury.publicKey, true);
    assert.equal(await tokenBalance(connection, newTrEtfAta), 25n, "0.25% fee routed to newTreasury");

    // Unauthorized pause must fail
    await expectTxFail(async () => {
      const ix = await client.buildSetEtfMintPausedIx({
        caller: attacker.publicKey,
        etfId: 3n,
        paused: true,
      });
      await sendIx(connection, ix, [attacker]);
    }, "unauthorized set_etf_mint_paused");

    // Creator pauses ETF -> mint fails, redeem succeeds unconditionally
    await sendIx(
      connection,
      await client.buildSetEtfMintPausedIx({ caller: creator.publicKey, etfId: 3n, paused: true }),
      [creator]
    );
    await expectTxFail(async () => {
      const { transaction } = await client.buildMintTransaction({
        user: dave.publicKey,
        etf: await fetchEtf(connection, 3n),
        shares: 1_000n,
      });
      await sendTx(connection, transaction, [dave]);
    }, "mint while ETF paused");

    // Redeem 2,000 shares succeeds under ETF pause
    const { transaction: r1 } = await client.buildRedeemTransaction({
      user: dave.publicKey,
      etf: await fetchEtf(connection, 3n),
      shares: 2_000n,
    });
    await sendTx(connection, r1, [dave]);

    // Creator unpauses ETF -> mint succeeds again
    await sendIx(
      connection,
      await client.buildSetEtfMintPausedIx({ caller: creator.publicKey, etfId: 3n, paused: false }),
      [creator]
    );
    const { transaction: m2 } = await client.buildMintTransaction({
      user: dave.publicKey,
      etf: await fetchEtf(connection, 3n),
      shares: 4_000n,
    });
    await sendTx(connection, m2, [dave]);

    // Authority pauses globally -> mint fails, redeem STILL succeeds unconditionally
    await sendIx(
      connection,
      await client.buildSetGlobalMintPausedIx({ authority: authority.publicKey, paused: true }),
      [authority]
    );
    await expectTxFail(async () => {
      const { transaction } = await client.buildMintTransaction({
        user: dave.publicKey,
        etf: await fetchEtf(connection, 3n),
        shares: 1_000n,
      });
      await sendTx(connection, transaction, [dave]);
    }, "mint while globally paused");

    const { transaction: r2 } = await client.buildRedeemTransaction({
      user: dave.publicKey,
      etf: await fetchEtf(connection, 3n),
      shares: 3_000n,
    });
    await sendTx(connection, r2, [dave]);

    // Unpause globally and restore max_mint_fee_bps = 100
    await sendIx(
      connection,
      await client.buildSetGlobalMintPausedIx({ authority: authority.publicKey, paused: false }),
      [authority]
    );
    await sendIx(
      connection,
      await client.buildUpdateProtocolConfigIx({
        authority: authority.publicKey,
        newMaxMintFeeBps: 100,
      }),
      [authority]
    );
  });

  it("5. SDK read-only ETF discovery (getProgramAccounts discriminator filter) & ensureAtaInstructions", async () => {
    const readOnlyClient = LairedClient.readOnly(connection, LAIRED_PROGRAM_ID);

    const cfg = await readOnlyClient.fetchProtocolConfig();
    assert.equal(cfg.etfCount, 4n, "4 on-chain ETFs created (IDs 0..3)");

    const allEtfs = await fetchAllEtfs(connection, LAIRED_PROGRAM_ID);
    assert.equal(allEtfs.length, 4, "fetchAllEtfs discovers all 4 ETFs via discriminator filter");
    assert.deepEqual(
      allEtfs.map((e) => e.etfId),
      [0n, 1n, 2n, 3n],
      "Sorted ascending by etfId"
    );
    assert.deepEqual(
      allEtfs.map((e) => e.symbol),
      ["LMAX8", "LDUST", "LMHS", "ADMN"]
    );

    // ensureAtaInstructions creates missing ATAs and returns 0 instructions once present
    const freshUser = Keypair.generate();
    await airdrop(connection, freshUser.publicKey, 2);
    const firstCheck = await ensureAtaInstructions(connection, freshUser.publicKey, [
      { mint: allEtfs[0].etfMint, owner: freshUser.publicKey },
    ]);
    assert.equal(firstCheck.missingAtas.length, 1);
    assert.equal(firstCheck.instructions.length, 1);

    await sendTx(connection, new Transaction().add(...firstCheck.instructions), [freshUser]);

    const secondCheck = await ensureAtaInstructions(connection, freshUser.publicKey, [
      { mint: allEtfs[0].etfMint, owner: freshUser.publicKey },
    ]);
    assert.equal(secondCheck.missingAtas.length, 0);
    assert.equal(secondCheck.instructions.length, 0);
  });
});

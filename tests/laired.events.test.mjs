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
const {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} = require("@solana/spl-token");

const {
  LairedClient,
  deriveEtfPda,
  deriveEtfMintPda,
  deriveVaultPda,
  parseTransactionEvents,
  subscribeEvents,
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

describe("Laired Milestone 4 Event Emission & SDK Event Parsing SBF Tests", () => {
  const connection = new Connection(RPC_URL, "confirmed");
  const authority = Keypair.generate();
  const treasury = Keypair.generate();
  const newTreasury = Keypair.generate();
  const creator = Keypair.generate();
  const user = Keypair.generate();
  const client = LairedClient.readOnly(connection);

  let mintA;
  let mintB;
  let userAtaA;
  let userAtaB;
  const etfId = 42n;
  const [etfPda] = deriveEtfPda(etfId);
  const [etfMintPda] = deriveEtfMintPda(etfPda);

  before(async () => {
    await Promise.all([
      airdrop(connection, authority.publicKey, 10),
      airdrop(connection, creator.publicKey, 10),
      airdrop(connection, user.publicKey, 10),
    ]);

    mintA = await createMint(connection, creator, creator.publicKey, null, 6);
    mintB = await createMint(connection, creator, creator.publicKey, null, 9);

    userAtaA = (await getOrCreateAssociatedTokenAccount(connection, user, mintA, user.publicKey)).address;
    userAtaB = (await getOrCreateAssociatedTokenAccount(connection, user, mintB, user.publicKey)).address;

    await mintTo(connection, creator, mintA, userAtaA, creator, 1_000_000_000n);
    await mintTo(connection, creator, mintB, userAtaB, creator, 1_000_000_000_000n);
  });

  it("1. decodes ProtocolInitialized and ProtocolConfigUpdated events from confirmed tx logs", async () => {
    const initIx = await client.buildInitializeProtocolIx({
      authority: authority.publicKey,
      treasury: treasury.publicKey,
      maxMintFeeBps: 100,
    });
    const initSig = await sendIx(connection, initIx, [authority]);
    const initEvents = await parseTransactionEvents(connection, initSig);

    assert.equal(initEvents.length, 1);
    assert.equal(initEvents[0].name, "ProtocolInitialized");
    assert.equal(initEvents[0].data.authority.toBase58(), authority.publicKey.toBase58());
    assert.equal(initEvents[0].data.treasury.toBase58(), treasury.publicKey.toBase58());
    assert.equal(initEvents[0].data.maxMintFeeBps, 100);

    const updateIx = await client.buildUpdateProtocolConfigIx({
      authority: authority.publicKey,
      newTreasury: newTreasury.publicKey,
      newMaxMintFeeBps: 75,
    });
    const updateSig = await sendIx(connection, updateIx, [authority]);
    const updateEvents = await client.parseTransactionEvents(updateSig);

    assert.equal(updateEvents.length, 1);
    assert.equal(updateEvents[0].name, "ProtocolConfigUpdated");
    assert.equal(updateEvents[0].data.authority.toBase58(), authority.publicKey.toBase58());
    assert.equal(updateEvents[0].data.treasury.toBase58(), newTreasury.publicKey.toBase58());
    assert.equal(updateEvents[0].data.maxMintFeeBps, 75);
  });

  it("2. decodes EtfCreated, ComponentAdded (with etfId), and EtfFinalized events", async () => {
    const createIx = await client.buildCreateEtfIx({
      creator: creator.publicKey,
      etfId,
      name: "Laired Event Index",
      symbol: "LEVT",
      mintFeeBps: 50,
    });
    const createSig = await sendIx(connection, createIx, [creator]);
    const createEvents = await parseTransactionEvents(connection, createSig);

    assert.equal(createEvents.length, 1);
    assert.equal(createEvents[0].name, "EtfCreated");
    assert.equal(createEvents[0].data.etf.toBase58(), etfPda.toBase58());
    assert.equal(createEvents[0].data.etfId, etfId);
    assert.equal(createEvents[0].data.creator.toBase58(), creator.publicKey.toBase58());
    assert.equal(createEvents[0].data.etfMint.toBase58(), etfMintPda.toBase58());
    assert.equal(createEvents[0].data.name, "Laired Event Index");
    assert.equal(createEvents[0].data.symbol, "LEVT");
    assert.equal(createEvents[0].data.mintFeeBps, 50);

    const addAIx = await client.buildAddComponentIx({
      creator: creator.publicKey,
      etfId,
      componentMint: mintA,
      unitsPerShare: 100n,
    });
    const addASig = await sendIx(connection, addAIx, [creator]);
    const addAEvents = await parseTransactionEvents(connection, addASig);

    const [vaultA] = deriveVaultPda(etfPda, mintA);
    assert.equal(addAEvents.length, 1);
    assert.equal(addAEvents[0].name, "ComponentAdded");
    assert.equal(addAEvents[0].data.etf.toBase58(), etfPda.toBase58());
    assert.equal(addAEvents[0].data.etfId, etfId);
    assert.equal(addAEvents[0].data.index, 0);
    assert.equal(addAEvents[0].data.mint.toBase58(), mintA.toBase58());
    assert.equal(addAEvents[0].data.vault.toBase58(), vaultA.toBase58());
    assert.equal(addAEvents[0].data.unitsPerShare, 100n);
    assert.equal(addAEvents[0].data.decimals, 6);

    const addBIx = await client.buildAddComponentIx({
      creator: creator.publicKey,
      etfId,
      componentMint: mintB,
      unitsPerShare: 250n,
    });
    await sendIx(connection, addBIx, [creator]);

    const finIx = await client.buildFinalizeEtfIx({
      creator: creator.publicKey,
      etfId,
    });
    const finSig = await sendIx(connection, finIx, [creator]);
    const finEvents = await parseTransactionEvents(connection, finSig);

    assert.equal(finEvents.length, 1);
    assert.equal(finEvents[0].name, "EtfFinalized");
    assert.equal(finEvents[0].data.etf.toBase58(), etfPda.toBase58());
    assert.equal(finEvents[0].data.etfId, etfId);
    assert.equal(finEvents[0].data.componentCount, 2);
  });

  it("3. decodes SharesMinted, SharesRedeemed, EtfMintPauseUpdated, GlobalMintPauseUpdated, and live subscribeEvents", async () => {
    const etf = await client.fetchEtf(etfId);

    const receivedLive = [];
    const sub = subscribeEvents(
      connection,
      (ev, ctx) => {
        receivedLive.push({ ev, ctx });
      },
      { filter: ["SharesMinted", "SharesRedeemed"] }
    );

    try {
      // Mint 1000 shares at 50 bps -> 5 fee shares, 995 user shares
      const builtMint = await client.buildMintTransaction({
        user: user.publicKey,
        etf,
        shares: 1000n,
        treasuryOwner: newTreasury.publicKey,
      });
      const mintSig = await sendAndConfirmTransaction(connection, builtMint.transaction, [user], {
        commitment: "confirmed",
      });
      const mintEvents = await parseTransactionEvents(connection, mintSig);

      assert.equal(mintEvents.length, 1);
      assert.equal(mintEvents[0].name, "SharesMinted");
      assert.equal(mintEvents[0].data.etf.toBase58(), etfPda.toBase58());
      assert.equal(mintEvents[0].data.etfId, etfId);
      assert.equal(mintEvents[0].data.user.toBase58(), user.publicKey.toBase58());
      assert.equal(mintEvents[0].data.totalSharesMinted, 1000n);
      assert.equal(mintEvents[0].data.userShares, 995n);
      assert.equal(mintEvents[0].data.feeShares, 5n);
      assert.equal(mintEvents[0].data.newTotalShares, 1000n);

      // Pause ETF minting & global minting, verify pause events
      const etfPauseIx = await client.buildSetEtfMintPausedIx({
        caller: creator.publicKey,
        etfId,
        paused: true,
      });
      const etfPauseSig = await sendIx(connection, etfPauseIx, [creator]);
      const etfPauseEvents = await parseTransactionEvents(connection, etfPauseSig);

      assert.equal(etfPauseEvents.length, 1);
      assert.equal(etfPauseEvents[0].name, "EtfMintPauseUpdated");
      assert.equal(etfPauseEvents[0].data.etf.toBase58(), etfPda.toBase58());
      assert.equal(etfPauseEvents[0].data.etfId, etfId);
      assert.equal(etfPauseEvents[0].data.mintPaused, true);
      assert.equal(etfPauseEvents[0].data.updatedBy.toBase58(), creator.publicKey.toBase58());

      const globalPauseIx = await client.buildSetGlobalMintPausedIx({
        authority: authority.publicKey,
        paused: true,
      });
      const globalPauseSig = await sendIx(connection, globalPauseIx, [authority]);
      const globalPauseEvents = await parseTransactionEvents(connection, globalPauseSig);

      assert.equal(globalPauseEvents.length, 1);
      assert.equal(globalPauseEvents[0].name, "GlobalMintPauseUpdated");
      assert.equal(globalPauseEvents[0].data.globalMintPaused, true);
      assert.equal(globalPauseEvents[0].data.updatedBy.toBase58(), authority.publicKey.toBase58());

      // Redeem 995 user shares even while both pauses are active
      const builtRedeem = await client.buildRedeemTransaction({
        user: user.publicKey,
        etf,
        shares: 995n,
      });
      const redeemSig = await sendAndConfirmTransaction(connection, builtRedeem.transaction, [user], {
        commitment: "confirmed",
      });
      const redeemEvents = await parseTransactionEvents(connection, redeemSig);

      assert.equal(redeemEvents.length, 1);
      assert.equal(redeemEvents[0].name, "SharesRedeemed");
      assert.equal(redeemEvents[0].data.etf.toBase58(), etfPda.toBase58());
      assert.equal(redeemEvents[0].data.etfId, etfId);
      assert.equal(redeemEvents[0].data.user.toBase58(), user.publicKey.toBase58());
      assert.equal(redeemEvents[0].data.sharesBurned, 995n);
      assert.equal(redeemEvents[0].data.newTotalShares, 5n);

      // Give WS subscription a brief moment to deliver the confirmed log notifications
      for (let i = 0; i < 20 && receivedLive.length < 2; i++) {
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.equal(receivedLive.length, 2, "Expected 2 filtered live events (SharesMinted + SharesRedeemed)");
      assert.equal(receivedLive[0].ev.name, "SharesMinted");
      assert.equal(receivedLive[0].ctx.signature, mintSig);
      assert.equal(receivedLive[1].ev.name, "SharesRedeemed");
      assert.equal(receivedLive[1].ctx.signature, redeemSig);
    } finally {
      await sub.unsubscribe();
    }
  });
});

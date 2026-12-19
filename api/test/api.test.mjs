import assert from "node:assert/strict";
import { describe, it, before, after } from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PublicKey, Keypair } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";

import { createLairedServer } from "../dist/app.js";
import { loadConfig } from "../dist/config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROOFS_DIR = path.resolve(__dirname, "../../proofs");

const LRD3_ADDR = "J6BL8dX9DSGwJcLF1bZy3fxPPoByoxi9QMP8jvP9JFvu";
const LRD22_ADDR = "61DHT3fif1ymViXhUBe6A6bMGWaokaRz6GQrySvD7dwc";

async function startServer(server) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  return `http://127.0.0.1:${addr.port}`;
}

async function stopServer(server) {
  await new Promise((resolve) => server.close(resolve));
}

function makeMockDataSource() {
  const authority = Keypair.generate().publicKey;
  const treasury = Keypair.generate().publicKey;
  const creator = Keypair.generate().publicKey;

  const basket1Addr = Keypair.generate().publicKey;
  const basket1Mint = Keypair.generate().publicKey;
  const splMint = Keypair.generate().publicKey;
  const splVault = Keypair.generate().publicKey;
  const t22Mint = Keypair.generate().publicKey;
  const t22Vault = Keypair.generate().publicKey;

  const basket2Addr = Keypair.generate().publicKey;
  const basket2Mint = Keypair.generate().publicKey;
  const shortMint = Keypair.generate().publicKey;
  const shortVault = Keypair.generate().publicKey;

  const etf1 = {
    address: basket1Addr,
    etfId: 1n,
    creator,
    name: "Mixed Mock ETF",
    symbol: "MIX1",
    etfMint: basket1Mint,
    totalShares: 10_000_000n,
    mintFeeBps: 25,
    mintPaused: false,
    finalized: true,
    componentCount: 2,
    components: [
      { mint: splMint, vault: splVault, unitsPerShare: 1_000n, decimals: 6 },
      { mint: t22Mint, vault: t22Vault, unitsPerShare: 2_500n, decimals: 8 },
    ],
    etfMintBump: 254,
    bump: 255,
  };

  const etf2Shortfall = {
    address: basket2Addr,
    etfId: 2n,
    creator,
    name: "Shortfall Mock ETF",
    symbol: "SHRT",
    etfMint: basket2Mint,
    totalShares: 5_000_000n,
    mintFeeBps: 50,
    mintPaused: false,
    finalized: true,
    componentCount: 1,
    components: [
      { mint: shortMint, vault: shortVault, unitsPerShare: 100n, decimals: 6 },
    ],
    etfMintBump: 253,
    bump: 252,
  };

  const calls = { getAllEtfs: 0, getSlot: 0 };

  const dataSource = {
    calls,
    basket1Addr,
    basket2Addr,
    async getSlot() {
      calls.getSlot += 1;
      return 534_711_500;
    },
    async getProtocolConfig() {
      return {
        authority,
        treasury,
        maxMintFeeBps: 100,
        globalMintPaused: false,
        etfCount: 2n,
        bump: 255,
      };
    },
    async getAllEtfs() {
      calls.getAllEtfs += 1;
      return [etf1, etf2Shortfall];
    },
    async getEtfByAddress(address) {
      if (address.equals(basket1Addr)) return etf1;
      if (address.equals(basket2Addr)) return etf2Shortfall;
      throw new Error(`EtfBasket account not found at ${address.toBase58()}`);
    },
    async getVaultBalances(etf) {
      if (etf.address.equals(basket1Addr)) {
        return {
          etf,
          isSolvent: true,
          isExact: true,
          vaults: [
            {
              mint: splMint,
              vault: splVault,
              tokenProgram: TOKEN_PROGRAM_ID,
              balance: 10_000_000n * 1_000n,
              requiredBalance: 10_000_000n * 1_000n,
              decimals: 6,
              isExact: true,
              isSolvent: true,
            },
            {
              mint: t22Mint,
              vault: t22Vault,
              tokenProgram: TOKEN_2022_PROGRAM_ID,
              balance: 10_000_000n * 2_500n,
              requiredBalance: 10_000_000n * 2_500n,
              decimals: 8,
              isExact: true,
              isSolvent: true,
            },
          ],
        };
      }
      return {
        etf,
        isSolvent: false,
        isExact: false,
        vaults: [
          {
            mint: shortMint,
            vault: shortVault,
            tokenProgram: TOKEN_PROGRAM_ID,
            balance: 499_999_999n,
            requiredBalance: 500_000_000n,
            decimals: 6,
            isExact: false,
            isSolvent: false,
          },
        ],
      };
    },
  };

  return dataSource;
}

describe("@laired/api unit tests (deterministic data source)", () => {
  let server;
  let baseUrl;
  let mock;

  before(async () => {
    mock = makeMockDataSource();
    const config = loadConfig({
      PORT: "0",
      SOLANA_CLUSTER: "devnet",
      CACHE_TTL_MS: "15000",
      PROOFS_DIR,
    });
    server = createLairedServer({ config, dataSource: mock });
    baseUrl = await startServer(server);
  });

  after(async () => {
    await stopServer(server);
  });

  it("GET /health returns ok, cluster, programId, slot, and CORS headers", async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    const body = await res.json();
    assert.equal(body.status, "ok");
    assert.equal(body.cluster, "devnet");
    assert.equal(body.rpcReachable, true);
    assert.equal(body.slot, 534_711_500);
    assert.equal(typeof body.uptimeSeconds, "number");
  });

  it("OPTIONS preflight returns 204 with CORS headers", async () => {
    const res = await fetch(`${baseUrl}/api/baskets`, { method: "OPTIONS" });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
  });

  it("GET /api/proofs parses real Lean 4 modules with 154 zero-sorry theorems", async () => {
    const res = await fetch(`${baseUrl}/api/proofs`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.available, true);
    assert.equal(body.theoremCount, 154);
    assert.equal(body.sorryCount, 0);
    assert.equal(body.admitCount, 0);
    assert.equal(body.axiomCount, 0);
    assert.equal(body.zeroSorryVerified, true);
    assert.ok(body.modules.some((m) => m.module === "Laired.Token2022Safety" && m.theoremCount > 0));
  });

  it("GET /api/stats aggregates basket counts, PoR counts, and proof counts", async () => {
    const res = await fetch(`${baseUrl}/api/stats`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.basketCount, 2);
    assert.equal(body.finalizedBaskets, 2);
    assert.equal(body.verified1to1Baskets, 1);
    assert.equal(body.allFinalizedVerified1to1, false);
    assert.equal(body.proofs.theoremCount, 154);
    assert.equal(body.proofs.zeroSorryVerified, true);
  });

  it("GET /api/baskets returns SPL/Token-2022 breakdown and respects TTL cache", async () => {
    const beforeCalls = mock.calls.getAllEtfs;
    const res1 = await fetch(`${baseUrl}/api/baskets`);
    assert.equal(res1.status, 200);
    const body1 = await res1.json();
    assert.equal(body1.count, 2);

    const mix = body1.baskets.find((b) => b.symbol === "MIX1");
    assert.ok(mix);
    assert.equal(mix.standards.splCount, 1);
    assert.equal(mix.standards.token2022Count, 1);
    assert.equal(mix.standards.isMixed, true);
    assert.equal(mix.proofOfReserve.verified, true);
    assert.equal(mix.proofOfReserve.status, "PASS_EXACT");

    const res2 = await fetch(`${baseUrl}/api/baskets`);
    assert.equal(res2.status, 200);
    // Served from TTL cache without hitting getAllEtfs again
    assert.equal(mock.calls.getAllEtfs, beforeCalls);
  });

  it("GET /api/baskets/:address returns full component detail and 404/400 on bad inputs", async () => {
    const res = await fetch(`${baseUrl}/api/baskets/${mock.basket1Addr.toBase58()}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.symbol, "MIX1");
    assert.equal(body.components.length, 2);
    assert.equal(body.components[0].standard, "SPL");
    assert.equal(body.components[1].standard, "Token-2022");
    assert.equal(body.components[0].surplusRaw, "0");

    const badAddr = await fetch(`${baseUrl}/api/baskets/not-a-pubkey`);
    assert.equal(badAddr.status, 400);

    const missing = await fetch(`${baseUrl}/api/baskets/${Keypair.generate().publicKey.toBase58()}`);
    assert.equal(missing.status, 404);
  });

  it("GET /api/baskets/:address/verify detects both PASS_EXACT and FAIL_SHORTFALL", async () => {
    const okRes = await fetch(`${baseUrl}/api/baskets/${mock.basket1Addr.toBase58()}/verify`);
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.equal(okBody.verified, true);
    assert.equal(okBody.isExact, true);
    assert.equal(okBody.status, "PASS_EXACT");

    const failRes = await fetch(`${baseUrl}/api/baskets/${mock.basket2Addr.toBase58()}/verify`);
    assert.equal(failRes.status, 200);
    const failBody = await failRes.json();
    assert.equal(failBody.verified, false);
    assert.equal(failBody.isSolvent, false);
    assert.equal(failBody.status, "FAIL_SHORTFALL");
    assert.equal(failBody.vaults[0].surplusRaw, "-1");
  });

  it("POST /api/quote/mint computes exact integer base units and fee split", async () => {
    const res = await fetch(`${baseUrl}/api/quote/mint`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        basketAddress: mock.basket1Addr.toBase58(),
        shareAmount: "10000000",
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.totalSharesRaw, "10000000");
    assert.equal(body.feeSharesRaw, "25000");
    assert.equal(body.userSharesRaw, "9975000");
    assert.equal(body.requiredDeposits[0].rawAmount, "10000000000");
    assert.equal(body.requiredDeposits[1].rawAmount, "25000000000");

    // Validation error on negative/non-integer shareAmount
    const badRes = await fetch(`${baseUrl}/api/quote/mint`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        basketAddress: mock.basket1Addr.toBase58(),
        shareAmount: "12.5",
      }),
    });
    assert.equal(badRes.status, 400);
  });

  it("POST /api/quote/redeem computes exact integer returned components with 0% fee", async () => {
    const res = await fetch(`${baseUrl}/api/quote/redeem`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        basketAddress: mock.basket1Addr.toBase58(),
        shareAmount: "3000000",
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.redeemFeeBps, 0);
    assert.equal(body.sharesBurnedRaw, "3000000");
    assert.equal(body.returnedComponents[0].rawAmount, "3000000000");
    assert.equal(body.returnedComponents[1].rawAmount, "7500000000");
  });

  it("returns 503 on /health when RPC is unreachable", async () => {
    const brokenServer = createLairedServer({
      config: loadConfig({ PORT: "0", CACHE_TTL_MS: "0", PROOFS_DIR }),
      dataSource: {
        async getSlot() { throw new Error("RPC timeout"); },
        async getProtocolConfig() { throw new Error("RPC timeout"); },
        async getAllEtfs() { throw new Error("RPC timeout"); },
        async getEtfByAddress() { throw new Error("RPC timeout"); },
        async getVaultBalances() { throw new Error("RPC timeout"); },
      },
    });
    const brokenUrl = await startServer(brokenServer);
    try {
      const res = await fetch(`${brokenUrl}/health`);
      assert.equal(res.status, 503);
      const body = await res.json();
      assert.equal(body.status, "degraded");
      assert.equal(body.rpcReachable, false);
    } finally {
      await stopServer(brokenServer);
    }
  });
});

const SKIP_LIVE = process.env.LAIRED_SKIP_LIVE_DEVNET === "1";

describe("@laired/api live Devnet smoke tests (LRD3 + LRD22)", { skip: SKIP_LIVE }, () => {
  let server;
  let baseUrl;

  before(async () => {
    const config = loadConfig({
      PORT: "0",
      SOLANA_CLUSTER: "devnet",
      SOLANA_RPC_URL: process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com",
      CACHE_TTL_MS: "15000",
      PROOFS_DIR,
    });
    server = createLairedServer({ config });
    baseUrl = await startServer(server);
  });

  after(async () => {
    await stopServer(server);
  });

  it("GET /api/baskets & /api/stats discover live LRD3 and LRD22 on Devnet, 100% 1:1 verified", async () => {
    const basketsRes = await fetch(`${baseUrl}/api/baskets`);
    assert.equal(basketsRes.status, 200);
    const basketsBody = await basketsRes.json();
    assert.ok(basketsBody.count >= 2);

    const lrd3 = basketsBody.baskets.find((b) => b.address === LRD3_ADDR);
    const lrd22 = basketsBody.baskets.find((b) => b.address === LRD22_ADDR);
    assert.ok(lrd3, "LRD3 should be discovered on Devnet");
    assert.ok(lrd22, "LRD22 should be discovered on Devnet");
    assert.equal(lrd3.symbol, "LRD3");
    assert.equal(lrd3.proofOfReserve.status, "PASS_EXACT");
    assert.equal(lrd22.symbol, "LRD22");
    assert.equal(lrd22.standards.splCount, 1);
    assert.equal(lrd22.standards.token2022Count, 1);
    assert.equal(lrd22.standards.isMixed, true);
    assert.equal(lrd22.proofOfReserve.status, "PASS_EXACT");

    const statsRes = await fetch(`${baseUrl}/api/stats`);
    assert.equal(statsRes.status, 200);
    const statsBody = await statsRes.json();
    assert.ok(statsBody.verified1to1Baskets >= 2);
    assert.equal(statsBody.allFinalizedVerified1to1, true);
    assert.equal(statsBody.proofs.theoremCount, 154);
  });

  it("GET /api/baskets/:address/verify & POST /api/quote/* work against live LRD22", async () => {
    const verifyRes = await fetch(`${baseUrl}/api/baskets/${LRD22_ADDR}/verify`);
    assert.equal(verifyRes.status, 200);
    const verifyBody = await verifyRes.json();
    assert.equal(verifyBody.verified, true);
    assert.equal(verifyBody.isExact, true);
    assert.equal(verifyBody.status, "PASS_EXACT");
    assert.equal(verifyBody.vaults.length, 2);
    assert.equal(verifyBody.vaults[0].standard, "SPL");
    assert.equal(verifyBody.vaults[1].standard, "Token-2022");

    const mintRes = await fetch(`${baseUrl}/api/quote/mint`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ basketAddress: LRD22_ADDR, shareAmount: "1000000" }),
    });
    assert.equal(mintRes.status, 200);
    const mintBody = await mintRes.json();
    assert.equal(mintBody.symbol, "LRD22");
    assert.equal(mintBody.feeSharesRaw, "2500");
    assert.equal(mintBody.userSharesRaw, "997500");
    assert.equal(mintBody.requiredDeposits[0].rawAmount, "1000000000000");
    assert.equal(mintBody.requiredDeposits[1].rawAmount, "100000000000000");

    const redeemRes = await fetch(`${baseUrl}/api/quote/redeem`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ basketAddress: LRD22_ADDR, shareAmount: "1000000" }),
    });
    assert.equal(redeemRes.status, 200);
    const redeemBody = await redeemRes.json();
    assert.equal(redeemBody.redeemFeeBps, 0);
    assert.equal(redeemBody.returnedComponents[0].rawAmount, "1000000000000");
    assert.equal(redeemBody.returnedComponents[1].rawAmount, "100000000000000");
  });
});

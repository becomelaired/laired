# Laired Frontend & API Handoff Guide (`becomelaired.com`)

This document is the integration reference for connecting the `becomelaired.com` frontend and `api/` backend to the Laired Solana Anchor program via `@laired/sdk`.

---

## 1. Program Identifiers & Artifacts

| Artifact | Value / Path |
| --- | --- |
| **Program ID** | `2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg` |
| **Anchor Program Source** | `programs/laired/src/` |
| **Compiled SBF Binary** | `target/deploy/laired.so` |
| **TypeScript IDL** | `sdk/src/idl.ts` (compiled: `sdk/dist/idl.js`) |
| **SDK Entrypoint** | `@laired/sdk` (`sdk/src/index.ts` -> `sdk/dist/index.js`) |
| **ETF Share Decimals** | `6` (`ETF_SHARE_DECIMALS = 6`; 1.0 UI share = `1_000_000` raw units) |
| **Max Basket Components** | `8` (`MAX_COMPONENTS = 8`) |
| **Protocol Fee Hard Cap** | `100` bps = `1.00%` (`MAX_PROTOCOL_FEE_BPS = 100`) |
| **Live on Solana Devnet** | [Program `2Njr9R9S...RSg`](https://explorer.solana.com/address/2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg?cluster=devnet), demo on-chain ETF `LRD3` at [`J6BL8dX9...JFvu`](https://explorer.solana.com/address/J6BL8dX9DSGwJcLF1bZy3fxPPoByoxi9QMP8jvP9JFvu?cluster=devnet). Point the SDK `Connection` at `https://api.devnet.solana.com`; see [`DEVNET_DEPLOYMENT.md`](DEVNET_DEPLOYMENT.md). |

---

## 2. PDA Derivations

All Program Derived Addresses are exported from `@laired/sdk`:

| Account | Seeds | SDK Helper |
| --- | --- | --- |
| `ProtocolConfig` | `["protocol"]` | `deriveProtocolConfigPda(programId?)` |
| `EtfBasket` | `["etf", etf_id.to_le_bytes()]` (8-byte LE u64) | `deriveEtfPda(etfId, programId?)` |
| `etf_mint` (SPL Mint) | `["etf_mint", etf_pda]` | `deriveEtfMintPda(etfPda, programId?)` |
| Component Custody `vault` | `["vault", etf_pda, component_mint]` | `deriveVaultPda(etfPda, componentMint, programId?)` |

Account discriminators (Anchor 8-byte prefixes) are also exported for custom indexers:
- `ETF_BASKET_DISCRIMINATOR`
- `PROTOCOL_CONFIG_DISCRIMINATOR`

---

## 3. Core SDK Usage Snippets

### A. Read-Only On-Chain ETF Discovery (No Wallet Required — Ideal for `api/` & SSR)

```ts
import { Connection } from "@solana/web3.js";
import {
  fetchProtocolConfig,
  fetchAllEtfs,
  fetchEtf,
  fetchVaultBalances,
  LAIRED_PROGRAM_ID,
} from "@laired/sdk";

const connection = new Connection(process.env.SOLANA_RPC_URL!, "confirmed");

// 1. Read global protocol config (authority, treasury, maxMintFeeBps, globalMintPaused, etfCount)
const config = await fetchProtocolConfig(connection, LAIRED_PROGRAM_ID);

// 2. Discover all on-chain ETFs via getProgramAccounts discriminator filter (sorted by etfId)
const etfs = await fetchAllEtfs(connection, LAIRED_PROGRAM_ID);

// 3. Fetch a single on-chain ETF and verify live 1:1 custody vault solvency
const etf = await fetchEtf(connection, 0n);
const solvency = await fetchVaultBalances(connection, etf);
console.log({ isSolvent: solvency.isSolvent, isExact: solvency.isExact });
```

### B. Exact Client-Side Quotes (1:1 Match with On-Chain Math)

```ts
import { quoteMint, quoteRedeem, uiSharesToRaw, rawSharesToUi } from "@laired/sdk";

const rawShares = uiSharesToRaw("2.5"); // 2_500_000n raw 6-decimal units

// Mint quote (exact required deposits + user/treasury share split)
const mintQuote = quoteMint(rawShares, etf.mintFeeBps, etf.components);
console.log("User receives:", rawSharesToUi(mintQuote.userShares));
console.log("Treasury fee:", rawSharesToUi(mintQuote.feeShares));
for (const dep of mintQuote.requiredDeposits) {
  console.log(dep.mint.toBase58(), dep.uiAmount, `(raw: ${dep.rawAmount})`);
}

// Redeem quote (exact 1:1 underlying components returned — zero fee, always open)
const redeemQuote = quoteRedeem(rawShares, etf.components);
for (const ret of redeemQuote.returnedComponents) {
  console.log(ret.mint.toBase58(), ret.uiAmount);
}
```

### C. Building Ready-to-Sign Mint & Redeem Transactions (with Auto-ATA Checks)

```ts
import { LairedClient, uiSharesToRaw } from "@laired/sdk";

// Works with either an AnchorProvider or read-only Connection for wallet-adapter signing:
const client = LairedClient.readOnly(connection);

// Mint: automatically checks and prepends missing user/treasury ETF share ATAs
const { transaction: mintTx, quote: mQuote, createdAtas: mAtas } =
  await client.buildMintTransaction({
    user: wallet.publicKey,
    etf,
    shares: uiSharesToRaw("1.0"),
  });
const mintSig = await wallet.sendTransaction(mintTx, connection);

// Redeem: automatically checks and prepends missing user component ATAs
// NOTE: Redemptions succeed unconditionally even when ETF or global minting is paused.
const { transaction: redeemTx, quote: rQuote, createdAtas: rAtas } =
  await client.buildRedeemTransaction({
    user: wallet.publicKey,
    etf,
    shares: uiSharesToRaw("1.0"),
  });
const redeemSig = await wallet.sendTransaction(redeemTx, connection);
```

### D. Permissionless On-Chain ETF Creation (Batched for Up to 8 Components)

```ts
const { etf: etfPda, etfMint, vaults, transactions } =
  await client.buildCreateEtfTransactions({
    creator: wallet.publicKey,
    etfId: config.etfCount, // next sequential ID
    name: "Solana Blue Chip ETF",
    symbol: "SOLBC",
    mintFeeBps: 25, // 0.25% (must be <= config.maxMintFeeBps <= 100)
    components: [
      { componentMint: mintA, unitsPerShare: 100n },
      { componentMint: mintB, unitsPerShare: 500n },
    ],
    finalize: true,
  });

for (const tx of transactions) {
  const sig = await wallet.sendTransaction(tx, connection);
  await connection.confirmTransaction(sig, "confirmed");
}
```

### E. Standalone ATA Check Utility

```ts
import { ensureAtaInstructions } from "@laired/sdk";

const { atas, missingAtas, instructions } = await ensureAtaInstructions(
  connection,
  wallet.publicKey,
  [{ mint: etf.etfMint, owner: wallet.publicKey }]
);
```

---

### F. Structured Event Parsing & Live WebSocket Subscriptions (Ideal for `api/` Indexers)
Every Laired instruction emits a structured Anchor `#[event]` (`ProtocolInitialized`, `ProtocolConfigUpdated`, `EtfCreated`, `ComponentAdded`, `EtfFinalized`, `SharesMinted`, `SharesRedeemed`, `EtfMintPauseUpdated`, `GlobalMintPauseUpdated`). All ETF-scoped events carry both `etf` and `etfId`.

```ts
import {
  parseTransactionEvents,
  parseLogsEvents,
  subscribeEvents,
} from "@laired/sdk";

// 1. Decode all typed events from a confirmed transaction signature
const events = await parseTransactionEvents(connection, signature);
for (const ev of events) {
  if (ev.name === "SharesMinted") {
    console.log(ev.data.etfId, ev.data.user.toBase58(), ev.data.userShares, ev.data.feeShares);
  }
}

// 2. Stream live on-chain ETF activity over WebSocket (with optional event filter)
const sub = subscribeEvents(
  connection,
  (ev, ctx) => {
    console.log(`[slot ${ctx.slot}] ${ev.name}`, ev.data, ctx.signature);
  },
  { filter: ["EtfCreated", "EtfFinalized", "SharesMinted", "SharesRedeemed"] }
);

// Later: await sub.unsubscribe();
```

## 4. Integration Checklist for the Frontend and `api/`

### `api/` Backend Checklist
- [ ] Configure RPC endpoint (`SOLANA_RPC_URL`, use a dedicated Helius/Triton RPC in production to avoid public RPC rate limits on `getProgramAccounts`).
- [ ] Poll or cache `fetchAllEtfs(connection)` and `fetchProtocolConfig(connection)` for the ETF directory endpoint.
- [ ] Expose per-ETF solvency status using `fetchVaultBalances(connection, etf)` (displays live 1:1 custody backing per component vault).
- [ ] Index Anchor events (`EtfCreated`, `ComponentAdded`, `EtfFinalized`, `SharesMinted`, `SharesRedeemed`, `EtfMintPauseUpdated`, `GlobalMintPauseUpdated`, `ProtocolConfigUpdated`) for historical charts and activity feeds.

### Frontend Checklist (`becomelaired.com`)
- [ ] Connect standard Solana Wallet Adapter (`@solana/wallet-adapter-react`) — do not hardcode a single wallet brand.
- [ ] Use `quoteMint` / `quoteRedeem` to preview exact token amounts (zero rounding surprises) before prompting wallet signature.
- [ ] Check `etf.finalized`: only show mint/redeem controls on finalized on-chain ETFs.
- [ ] Check `etf.mintPaused || config.globalMintPaused`: disable **Mint** button with a clear status indicator, while keeping the **Redeem** tab unconditionally enabled at all times.
- [ ] For mints, verify the user holds sufficient balance of **every** component token in `quote.requiredDeposits` before sending the transaction.
- [ ] Use `buildMintTransaction`, `buildRedeemTransaction`, and `buildCreateEtfTransactions` so missing ATAs are created idempotently in the same transaction.
- [ ] For multi-transaction ETF creation (e.g. 5–8 components), display step-by-step signing progress (`Transaction 1 of N`).

### Proof-of-Reserve CLI & JSON Endpoint
You can verify live 1:1 vault backing for every on-chain ETF from CI, cron, or `api/` with zero keypairs:

```bash
# Terminal report
node sdk/dist/cli.js --rpc https://api.devnet.solana.com

# JSON payload for api/ Proof-of-Reserve endpoint
node sdk/dist/cli.js --rpc https://api.devnet.solana.com --json
```

Or use `LairedClient.readOnly` from `@laired/sdk` directly in Node/TypeScript services.


## Basket Safety Tiers (`allowIssuerControlled` / `safetyTier`)

Every basket returned by `GET /api/baskets`, `GET /api/baskets/:address`, and `GET /api/baskets/:address/verify` includes two immutable on-chain safety fields:

- `allowIssuerControlled`: `boolean` (default `false`)
- `safetyTier`: `"strict_trustless" | "regulated_rwa"`

| `safetyTier` | `allowIssuerControlled` | Allowed Component Assets | Recommended UI Badge |
| --- | --- | --- | --- |
| `"strict_trustless"` | `false` (default) | Classic SPL (`USDC`, `USDT`, `WSOL`, `cbBTC`, `WETH`, `WBTC`, `LINK`, `JLP`, `XAUt0`) + benign Token-2022 only. Zero issuer-control extensions. | **Strict 1:1** |
| `"regulated_rwa"` | `true` (explicit opt-in) | All Strict assets + audited mainnet Token-2022 RWAs (`NVDAx`, `TSLAx`, `SPYx`, `QQQx`, `COINx`, `AAPLx`, `MSTRx`, `PAXG`). Still enforces 0-bps transfer fee, 0 active transfer hooks, and runtime exact `u64` vault delta checks. | **Regulated RWA** (with issuer-compliance disclosure) |

When creating a basket with `@laired/sdk`:
- Default (`allowIssuerControlled: false` or omitted): Strict Trustless Mode.
- Opt-in (`allowIssuerControlled: true`): Regulated RWA Mode (SDK automatically passes 3 remaining accounts per component for `transfer_checked` on `mint_shares` and `redeem_shares`).

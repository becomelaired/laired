# @laired/sdk

TypeScript SDK for **Laired** (`$LAIRED`) — permissionless, 1:1 backed on-chain ETFs on Solana.

## Program ID

`2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg`

## PDA Seeds

| Account | Seeds |
| --- | --- |
| `ProtocolConfig` | `["protocol"]` |
| `EtfBasket` | `["etf", etf_id.to_le_bytes()]` |
| `etf_mint` (SPL Mint, 6 decimals, no freeze authority) | `["etf_mint", etf.toBuffer()]` |
| Component custody `vault` (SPL TokenAccount) | `["vault", etf.toBuffer(), component_mint.toBuffer()]` |

## Share & Component Scaling

- ETF share mints use `ETF_SHARE_DECIMALS = 6`.
- `unitsPerShare` is the exact raw base units of a component SPL token backing **1 raw share unit** of `etf_mint`.
- Required deposit / returned redemption for `shares` raw units is exact integer multiplication: `shares * unitsPerShare` (zero rounding, zero dust).

## Quickstart (becomelaired.com frontend)

```ts
import { AnchorProvider } from "@coral-xyz/anchor";
import { LairedClient, quoteMint, quoteRedeem, uiSharesToRaw } from "@laired/sdk";

const client = new LairedClient(provider);
const config = await client.fetchProtocolConfig();
const etf = await client.fetchEtf(0n);

// Quote 10 whole ETF shares
const rawShares = uiSharesToRaw("10");
const mintQuote = quoteMint(rawShares, etf.mintFeeBps, etf.components);
const redeemQuote = quoteRedeem(rawShares, etf.components);

// Build mint / redeem instructions (remainingAccounts wired automatically)
const mintIx = await client.buildMintSharesIx({
  user: wallet.publicKey,
  etf,
  shares: rawShares,
  treasury: config.treasury,
});

const redeemIx = await client.buildRedeemSharesIx({
  user: wallet.publicKey,
  etf,
  shares: rawShares,
});
```

## Instructions

1. `initialize_protocol(treasury, max_mint_fee_bps)` — One-time global protocol setup (`max_mint_fee_bps <= 100`).
2. `create_etf(etf_id, name, symbol, mint_fee_bps)` — Permissionlessly creates a draft on-chain ETF and its share mint PDA.
3. `add_component(units_per_share)` — Adds 1..=8 unique component SPL tokens and initializes each custody vault PDA.
4. `finalize_etf()` — Locks the ETF basket permanently (weights and components become immutable).
5. `mint_shares(shares)` — Deposits exact `shares * units_per_share` of every component into custody vaults and mints `shares` ETF tokens (splitting optional `mint_fee_bps <= 100` to treasury while keeping 100% 1:1 backing).
6. `redeem_shares(shares)` — Burns `shares` ETF tokens and releases exact 1:1 underlying components. **Never paused** — unconditional anytime redeemability.
7. `set_etf_mint_paused(paused)` / `set_global_mint_paused(paused)` — Pauses new mints only; redemptions remain unconditionally open.
8. `update_protocol_config(new_authority, new_treasury, new_max_mint_fee_bps)` — Updates global config (fee hard-capped at 100 bps).

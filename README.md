# Laired (`$LAIRED`)

> **become laired.** — Permissionless, 1:1 backed on-chain ETFs on Solana.

Laired is an immutable on-chain ETF protocol on Solana with machine-checked Lean 4 formal proofs guaranteeing 1:1 custody backing, zero dilution, and unconditional anytime redeemability.

## Repository Layout

| Directory | Description |
| --- | --- |
| `programs/laired/` | Solana Anchor program (Rust) implementing permissionless on-chain ETF creation, immutable baskets, 1:1 minting, and unconditional anytime redemption. |
| `proofs/` | Machine-checked Lean 4 formal verification suite (`leanprover/lean4:v4.36.0`, zero `sorry`, zero custom `axiom`). |
| `sdk/` | TypeScript SDK (`@laired/sdk`) with PDA derivation, exact BigInt quote helpers, IDL, and Anchor instruction builders for `becomelaired.com`. |

## Core Protocol Guarantees

1. **Exact 1:1 Backing**: Every ETF share unit in circulation is backed by exact raw base units (`shares * units_per_share_i`) of every component SPL token held in program-derived custody vaults.
2. **Immutable Weights & Custody**: Once `finalize_etf` is called, component mints and `units_per_share` weights can never be altered. No admin, creator, or authority can withdraw from custody vaults.
3. **Unconditional Anytime Redeemability**: `redeem_shares` has no pause gate. Even if `mint_paused` or `global_mint_paused` is enabled, any holder can burn shares and claim 1:1 underlying tokens at any time.
4. **Hard-Capped Mint Fee**: Optional mint fees are hard-capped at `100 bps` (1.00%) and split out of total minted shares (`user_shares + fee_shares == shares`), so every circulating share remains 100% backed.
5. **No Freeze Authority**: ETF share mints are initialized with `freeze_authority = None`.

## Program ID

`2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg`

## Machine-Checked Lean 4 Theorems (`proofs/`)

All theorems compile cleanly with `lake build` under `leanprover/lean4:v4.36.0` with **0 `sorry`** and **0 custom `axiom`**:

- `init_solvent` / `init_exact_backing`
- `mint_preserves_solvency` / `mint_preserves_exact_backing`
- `redeem_preserves_solvency` / `redeem_preserves_exact_backing`
- `pause_preserves_solvency` / `pause_preserves_vaults_and_supply`
- `unconditional_redeemability`
- `zero_dilution` (`zero_dilution_mint`, `zero_dilution_redeem`)
- `conservation_of_underlying_mint` / `conservation_of_underlying_redeem`
- `full_unwind_clears_supply` / `full_unwind_zero_trapped_funds`
- `mint_fee_split_conserved` / `mint_fee_user_positive`
- `trace_solvency` (multi-step induction over arbitrary valid operation traces)

## Build & Verify

```bash
# 1. Rust unit tests
cargo test

# 2. Lean 4 formal proofs
cd proofs && lake build

# 3. TypeScript SDK
cd sdk && npm install && npm run build
```

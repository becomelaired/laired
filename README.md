# Laired (`$LAIRED`)

> **become laired.** — Permissionless, 1:1 backed on-chain ETFs on Solana.

Laired is an immutable on-chain ETF protocol on Solana with machine-checked Lean 4 formal proofs guaranteeing 1:1 custody backing, multi-holder bank-run solvency, overflow-free checked math, fee-accounting conservation, zero dilution, and unconditional anytime redeemability.

## Repository Layout

| Directory | Description |
| --- | --- |
| `programs/laired/` | Solana Anchor program (Rust) implementing permissionless on-chain ETF creation, immutable baskets, 1:1 minting, unconditional anytime redemption, and structured `#[event]` emissions across all 9 instructions. |
| `proofs/` | Machine-checked Lean 4 formal verification suite (`leanprover/lean4:v4.36.0`, **90 theorems**, zero `sorry`, zero `admit`, zero custom `axiom`). |
| `sdk/` | TypeScript SDK (`@laired/sdk`) with PDA derivation, exact BigInt quote helpers, auto-ATA transaction builders, IDL, and typed event parsing/subscription helpers for `becomelaired.com`. |
| `tests/` | Real SBF integration test suites (**13 tests** across E2E, security/stress, and event decoding) executed against the compiled `target/deploy/laired.so` binary on `solana-test-validator`. |
| `scripts/` | `verify-all.sh` (one-command full verification), `run-sbf-tests.sh` (ephemeral validator test harness), and `deploy-devnet.sh` (Solana Devnet deploy script), and `devnet-demo.mjs` (live Devnet on-chain ETF demo). |

## Core Protocol Guarantees

1. **Exact 1:1 Backing**: Every ETF share unit in circulation is backed by exact raw base units (`shares * units_per_share_i`) of every component SPL token held in program-derived custody vaults.
2. **Immutable Weights & Custody**: Once `finalize_etf` is called, component mints and `units_per_share` weights can never be altered. No admin, creator, or authority can withdraw from custody vaults.
3. **Unconditional Anytime Redeemability**: `redeem_shares` has no pause gate. Even if `mint_paused` or `global_mint_paused` is enabled, any holder can burn shares and claim 1:1 underlying tokens at any time.
4. **Hard-Capped Mint Fee**: Optional mint fees are hard-capped at `100 bps` (1.00%) and split out of total minted shares (`user_shares + fee_shares == shares`), so every circulating share remains 100% backed.
5. **No Freeze Authority**: ETF share mints are initialized with `freeze_authority = None`.

## Program ID

`2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg`

## Live on Solana Devnet

The program is deployed on Solana Devnet with a live 3-asset on-chain ETF (`LRD3`) that has been minted and partially redeemed, with exact 1:1 vault backing verified on-chain: [Program on Devnet Explorer](https://explorer.solana.com/address/2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg?cluster=devnet). All verified addresses, transactions, and read-only inspection snippets are in [`docs/DEVNET_DEPLOYMENT.md`](docs/DEVNET_DEPLOYMENT.md).

## Machine-Checked Lean 4 Formal Verification (`proofs/`)

All **90 theorems** compile cleanly with `lake build` under `leanprover/lean4:v4.36.0` with **0 errors, 0 warnings, 0 `sorry`, 0 `admit`, and 0 custom `axiom`**:

- **Core Solvency & Trace Induction (`Invariants.lean`, `Theorems.lean`)**: `init_solvent`, `init_exact_backing`, `mint_preserves_solvency`, `redeem_preserves_solvency`, `unconditional_redeemability`, `zero_dilution`, `conservation_of_underlying_mint`, `conservation_of_underlying_redeem`, `full_unwind_clears_supply`, `full_unwind_zero_trapped_funds`, `trace_solvency`.
- **Multi-Holder Isolation & Bank-Run Solvency (`MultiHolder.lean`)**: `balance_le_totalSupply`, `holder_claim_covered`, `holder_isolation_mint`, `holder_isolation_redeem`, `bank_run_arbitrary_order_solvent`, `bank_run_full_unwind`.
- **Machine-Integer Bounds (`Bounds.lean`)**: `u64_mul_fits_u128`, `checkedComponentAmount_exact`, `checkedComponentAmount_no_undercollateralization`, `checkedMintSplit_no_u128_overflow`, `checkedMintSplit_exact_conservation`.
- **Arbitrary Trace & Zero-Arbitrage Invariants (`TraceInvariants.lean`)**: zero-arbitrage across mint/redeem cycles and exact 1:1 vault backing across arbitrary sequences of multi-holder, multi-asset operations.
- **Treasury & Fee Accounting (`FeeAccounting.lean`)**: exact fee-share conservation (`user_shares + fee_shares = total_shares`), fee monotonicity in `fee_bps` and `shares`, strict `100 bps` upper bound & dust threshold, zero dilution under treasury fee-share accumulation, treasury 1:1 redeemability (even when paused), and full two-party unwind in any order.

## One-Command Reproducible Verification

Any developer or auditor can verify the entire repository (Rust unit tests, SBF binary SHA-256, `@laired/sdk` typecheck/build, all 13 real SBF validator tests, and all 90 Lean 4 proofs with zero `sorry`/`admit`/`axiom` audit) in a single command:

```bash
./scripts/verify-all.sh
```

## Individual Build, Test & Deploy Commands

```bash
# 1. Rust unit tests (10 tests)
cargo test

# 2. Machine-checked Lean 4 proofs (90 theorems)
cd proofs && lake build

# 3. TypeScript SDK
cd sdk && npm install && npm run typecheck && npm run build

# 4. Real SBF integration tests (13 tests across 3 suites against target/deploy/laired.so)
./scripts/run-sbf-tests.sh

# 5. Deploy to Solana Devnet (requires funded .keys/devnet-deployer.json)
./scripts/deploy-devnet.sh
```

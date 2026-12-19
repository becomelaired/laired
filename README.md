# Laired

**Permissionless, 1:1 backed on-chain ETFs on Solana.**

Laired lets anyone create an on-chain ETF backed by 1 to 8 classic SPL Token or safe Token-2022 tokens with fixed basket weights. Users mint shares by depositing the exact underlying basket, and any holder can burn shares at any time to withdraw the exact underlying, even while minting is paused.

The protocol math and Token-2022 custody policy are machine-checked in Lean 4 (**139 theorems, 0 `sorry`, 0 `admit`, 0 custom `axiom`**), exercised by seeded randomized Rust fuzz tests, and verified end-to-end against the compiled SBF binary.

## Live Deployments

| Surface | Details | Link |
| --- | --- | --- |
| Devnet Program | `2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg` | [Solana Explorer](https://explorer.solana.com/address/2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg?cluster=devnet) |
| Live Devnet ETF #1 (`LRD3`) | 3-asset SPL basket (6, 8, 9 dec) — 100% 1:1 exact | [Solana Explorer](https://explorer.solana.com/address/J6BL8dX9DSGwJcLF1bZy3fxPPoByoxi9QMP8jvP9JFvu?cluster=devnet) |
| Live Devnet ETF #2 (`LRD22`) | Mixed SPL + Token-2022 basket (6, 8 dec) — 100% 1:1 exact | [Solana Explorer](https://explorer.solana.com/address/61DHT3fif1ymViXhUBe6A6bMGWaokaRz6GQrySvD7dwc?cluster=devnet) |
| Web dApp Preview (`@laired/web`) | Live Devnet PoR, Mint/Redeem, 1–8 ETF Builder, 139 Proofs | [laired-app-preview.netlify.app](https://laired-app-preview.netlify.app) |
| `$LAIRED` Mainnet Token | `F5eDhfbodUyMS4UCfmnpjNQwte3sPLzZH5XXpwGnXX4e` (mint & freeze revoked) | [Solana Explorer](https://explorer.solana.com/address/F5eDhfbodUyMS4UCfmnpjNQwte3sPLzZH5XXpwGnXX4e) |

All Devnet addresses, transactions, and read-only inspection snippets: [docs/DEVNET_DEPLOYMENT.md](docs/DEVNET_DEPLOYMENT.md).  
Production Mainnet deployment playbook: [docs/MAINNET_LAUNCH_RUNBOOK.md](docs/MAINNET_LAUNCH_RUNBOOK.md).

## Core Guarantees

1. **Exact 1:1 backing.** Every raw share unit is backed by `units_per_share_i` raw units of each component in program-derived custody vaults (`vault_balance[i] >= total_shares * units_per_share[i]`).
2. **Immutable baskets.** After `finalize_etf`, components and weights cannot change. No instruction withdraws from custody vaults except `redeem_shares`, which pays only the redeeming holder.
3. **Unconditional redemption.** `redeem_shares` never checks global or per-ETF pause flags.
4. **Hard-capped mint fee.** Mint fees are capped at 100 bps and split out of minted shares (`user_shares + fee_shares == shares`), so fee shares are backed 1:1 too. Redeem fees are permanently 0 bps.
5. **Strict Token-2022 custody guard.** Classic SPL mints and benign Token-2022 mints (`MetadataPointer`, `TokenMetadata`, `ScaledUiAmount`, `InterestBearingConfig`, etc.) are supported; solvency-breaking extensions (`TransferFeeConfig`, `PermanentDelegate`, `NonTransferable`, `TransferHook`, `Pausable`, `Confidential*`, frozen `DefaultAccountState`) are rejected on-chain.
6. **Checked arithmetic.** Amount math uses `u128` intermediates and checked conversions; release builds enable overflow checks.

## Verification Matrix

| Layer | Coverage | Command |
| --- | --- | --- |
| Rust unit + property/fuzz tests | 14,189+ randomized state-machine ops + Token-2022 extension unit tests | `cargo test` |
| SBF binary verification | `target/deploy/laired.so` size + SHA-256 | `cargo build-sbf --arch v3` |
| TypeScript SDK (`@laired/sdk`) | Typecheck, build, & `laired-verify` PoR CLI | `cd sdk && npm run typecheck && npm run build` |
| Real SBF integration tests | 15/15 tests on `solana-test-validator` (SPL + mixed Token-2022 + security + events) | `./scripts/run-sbf-tests.sh` |
| Backend API (`@laired/api`) | Typecheck, build, unit & live Devnet HTTP tests (12/12) | `cd api && npm run typecheck && npm run build && npm test` |
| Web dApp (`@laired/web`) | Proofs manifest, typecheck, production Vite build & Playwright E2E smoke test | `cd web && npm run typecheck && npm run build && npm run test:e2e` |
| Lean 4 formal proofs | **139 theorems** across 9 modules (0 `sorry`, 0 `admit`, 0 custom `axiom`) | `cd proofs && lake build` |
| Full reproducible suite | **7/7 stages** | `./scripts/verify-all.sh` |

## CLI Tools

### Live Proof-of-Reserve Audit (`laired-verify`)
Audit every finalized on-chain ETF's 1:1 custody vault backing directly from Solana RPC with zero keypairs:
```bash
node sdk/dist/cli.js --rpc https://api.devnet.solana.com
# Machine-readable JSON for APIs & monitors:
node sdk/dist/cli.js --rpc https://api.devnet.solana.com --json
```
Exits `0` iff all finalized ETFs are 100% 1:1 backed across every custody vault, and `1` on any shortfall.

### Live Mainnet Preflight & Token-2022 Asset Audit
Verify `$LAIRED` mainnet mint immutability and audit candidate Solana Mainnet SPL & regulated Token-2022 RWA assets against `programs/laired/src/token2022.rs`:
```bash
node scripts/mainnet-preflight.mjs
# Or with a dedicated RPC / JSON output:
MAINNET_RPC_URL="https://mainnet.helius-rpc.com/?api-key=<KEY>" node scripts/mainnet-preflight.mjs --json
```

## Repository Layout

| Path | Description |
| --- | --- |
| `programs/laired/` | Solana Anchor program: 1–8 asset immutable baskets, SPL + safe Token-2022 custody, 1:1 minting, unconditional redemption, events |
| `proofs/` | Lean 4 formal verification (`leanprover/lean4:v4.36.0`, 9 modules, 139 zero-sorry theorems) |
| `sdk/` | `@laired/sdk` TypeScript SDK: PDA derivation, BigInt quote helpers, tx builders, IDL, event parsing, and `laired-verify` PoR CLI |
| `api/` | `@laired/api` Fastify REST API + Dockerfile + `render.yaml` Blueprint for live PoR, baskets, quotes, and protocol state |
| `web/` | `@laired/web` React + Vite + Tailwind v4 dApp (Live ETFs PoR, Mint/Redeem, 1–8 Create ETF, 139 Proofs Explorer, Playwright E2E) |
| `tests/` | Real SBF integration tests against compiled `laired.so` on `solana-test-validator` |
| `scripts/` | `verify-all.sh`, `run-sbf-tests.sh`, `mainnet-preflight.mjs`, `deploy-mainnet.sh`, `deploy-devnet.sh`, `devnet-demo*.mjs` |
| `docs/` | [Architecture](docs/ARCHITECTURE.md), [Security](docs/SECURITY.md), [Mainnet Launch Runbook](docs/MAINNET_LAUNCH_RUNBOOK.md), [Devnet Deployment](docs/DEVNET_DEPLOYMENT.md), [Frontend Handoff](docs/FRONTEND_HANDOFF.md) |

## Quickstart Commands

```bash
./scripts/verify-all.sh                                    # full 7-stage verification suite
cd web && npm run test:e2e                                 # Playwright headless Chromium E2E smoke test
node scripts/mainnet-preflight.mjs                         # live Solana Mainnet preflight & asset audit
node sdk/dist/cli.js --rpc https://api.devnet.solana.com   # live Devnet Proof-of-Reserve audit
./scripts/deploy-mainnet.sh                                # safe Mainnet deploy dry-run
```

## License

[MIT](LICENSE) © 2026 Laired

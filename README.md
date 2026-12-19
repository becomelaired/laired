# Laired

**Permissionless, 1:1 backed on-chain ETFs on Solana.**

Laired lets anyone create an on-chain ETF backed by 1 to 8 classic SPL Token or safe Token-2022 tokens with fixed basket weights. Users mint shares by depositing the exact underlying basket, and any holder can burn shares at any time to withdraw the exact underlying, even while minting is paused.

The protocol math is machine-checked in Lean 4, exercised by seeded randomized Rust fuzz tests, and tested end-to-end against the compiled SBF binary.

## Live on Solana Devnet

| Item | Link |
| --- | --- |
| Program \`2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg\` | [Solana Explorer](https://explorer.solana.com/address/2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg?cluster=devnet) |
| Demo 3-asset on-chain ETF \`LRD3\` | [Solana Explorer](https://explorer.solana.com/address/J6BL8dX9DSGwJcLF1bZy3fxPPoByoxi9QMP8jvP9JFvu?cluster=devnet) |
| Live mint (10 shares) | [Transaction](https://explorer.solana.com/tx/54CJk3DQNz1KUbWmXypExDW4JJprs9xcj2nNfHWnLDa2xwiS7KP5JAhnNPV99keRtWVfg5jgBf8XMFuvZ3CoW9U1?cluster=devnet) |
| Live partial redeem (4 shares) | [Transaction](https://explorer.solana.com/tx/3DTXAuj36oLpK7BwmFqwnr1my2P6PT4V6hbq6cNLuTHzatFu7vpVF8JcGbMKUcD3kgnG5nUAQzFAEj3cispPEqVc?cluster=devnet) |

All addresses, transactions, and read-only inspection snippets: [docs/DEVNET_DEPLOYMENT.md](docs/DEVNET_DEPLOYMENT.md).

## Live Proof-of-Reserve CLI (`laired-verify`)

Audit every live on-chain ETF's 1:1 custody vault backing directly from Solana RPC with zero keypairs:

```bash
cd sdk && npm run build && npm run verify:devnet
# Or machine-readable JSON for APIs/dashboards:
node sdk/dist/cli.js --rpc https://api.devnet.solana.com --json
```

Returns exit code `0` iff all finalized on-chain ETFs are 100% 1:1 backed across every custody vault, and `1` on any shortfall.

## Core Guarantees

1. **Exact 1:1 backing.** Every share unit is backed by \`units_per_share_i\` raw units of each component in program-derived custody vaults.
2. **Immutable baskets.** After \`finalize_etf\`, components and weights cannot change. No instruction withdraws from custody vaults except \`redeem_shares\`, which pays only the redeeming holder.
3. **Unconditional redemption.** \`redeem_shares\` never checks pause flags.
4. **Hard-capped mint fee.** Mint fees are capped at 100 bps and split out of minted shares (\`user_shares + fee_shares == shares\`), so fee shares are backed too.
5. **Checked arithmetic.** Amount math uses \`u128\` intermediates and checked conversions; release builds enable overflow checks.

## Verification Matrix

| Layer | Count | Command |
| --- | --- | --- |
| Rust unit tests | 10 | \`cargo test\` |
| Rust property / fuzz tests (seeded, deterministic) | 5 tests, 14,189 randomized state-machine operations plus 57,300 additional randomized checks | \`cargo test\` |
| SBF integration tests on \`solana-test-validator\` | 13 | \`./scripts/run-sbf-tests.sh\` |
| Lean 4 theorems (0 \`sorry\`, 0 \`admit\`, 0 custom \`axiom\`) | 90 | \`cd proofs && lake build\` |
| Full suite | 5/5 stages | \`./scripts/verify-all.sh\` |

The fuzz suite (\`programs/laired/src/fuzz.rs\`, compiled only under \`#[cfg(test)]\`) covers 1 to 16 holders plus the treasury, 1 to 8 components with decimals 0 to 9, and mint fees from 0 to 100 bps. It checks exact 1:1 backing after every operation, zero arbitrage on round trips, fee conservation, arbitrary-order full unwinds to zero dust, and overflow boundaries near \`u64::MAX\`.

## Documentation

- [Architecture, PDA topology, and Rust-to-Lean-4 traceability matrix](docs/ARCHITECTURE.md)
- [Security model, trust assumptions, and attack-surface coverage](docs/SECURITY.md)
- [Solana Devnet deployment](docs/DEVNET_DEPLOYMENT.md)
- [Frontend handoff guide and SDK reference](docs/FRONTEND_HANDOFF.md)
- [Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md) · [License](LICENSE)

## Repository Layout

| Path | Description |
| --- | --- |
| \`programs/laired/\` | Solana Anchor program: on-chain ETF creation, immutable baskets, 1:1 minting, unconditional redemption, and events for all 9 instructions |
| \`proofs/\` | Lean 4 formal verification (\`leanprover/lean4:v4.36.0\`) |
| \`sdk/\` | \`@laired/sdk\` TypeScript SDK: PDA derivation, quote helpers, transaction builders, IDL, event parsing and subscriptions |
| \`tests/\` | SBF integration tests against compiled \`laired.so\` |
| \`scripts/\` | \`verify-all.sh\`, \`run-sbf-tests.sh\`, \`deploy-devnet.sh\`, \`devnet-demo.mjs\` |

## Commands

\`\`\`bash
./scripts/verify-all.sh          # full verification (5 stages)

cargo test                       # Rust unit + property/fuzz tests
cd proofs && lake build          # Lean 4 proofs
cd sdk && npm install && npm run typecheck && npm run build
node sdk/dist/cli.js --rpc https://api.devnet.solana.com   # live Devnet Proof-of-Reserve audit
./scripts/run-sbf-tests.sh       # SBF integration tests
cargo build-sbf --arch v3        # build the SBF binary
\`\`\`

## License

[MIT](LICENSE) © 2026 Laired

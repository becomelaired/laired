# Contributing to Laired

Thanks for your interest in Laired. This guide covers how to verify the repository and what a pull request should include.

## Verify Everything

```bash
./scripts/verify-all.sh
```

The script runs five stages and must pass 5/5:

1. Rust unit and property/fuzz tests (`cargo test`)
2. SBF binary check and SHA-256 of `target/deploy/laired.so` (build with `cargo build-sbf --arch v3` if missing)
3. `@laired/sdk` typecheck and build
4. Real SBF integration tests on `solana-test-validator` (`./scripts/run-sbf-tests.sh`)
5. Lean 4 proofs (`lake build`) with a 0 `sorry` / 0 `admit` / 0 custom `axiom` audit

## Code Style

- **Rust:** format with `cargo fmt`. Keep protocol math in `programs/laired/src/math.rs` checked (`checked_*`, `u128` intermediates). Tests that do not need to run on-chain belong in `#[cfg(test)]` modules so the compiled SBF binary is unchanged.
- **Lean 4:** no `sorry`, `admit`, or custom `axiom`. Add new theorems to the matching module in `proofs/Laired/` and update the traceability matrix in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).
- **TypeScript SDK:** keep `npm run typecheck` clean.
- **Terminology:** Laired's products are called **on-chain ETFs**.

## Pull Request Checklist

- [ ] `./scripts/verify-all.sh` passes 5/5
- [ ] New behavior has a Rust, SBF, or Lean 4 test or proof
- [ ] Counts in `README.md` and docs match the actual test and theorem counts
- [ ] Security-relevant changes update [`docs/SECURITY.md`](docs/SECURITY.md)
- [ ] No keypairs, `.keys/`, `target/`, or other secrets are committed

## Security Issues

Do not open public issues for vulnerabilities. Email **becomelaired@proton.me** instead (see [SECURITY.md](SECURITY.md)).

# Laired Security

This document describes the threat model, trust assumptions, and attack-surface coverage of the Laired on-chain ETF program. For account layout and the Rust-to-Lean-4 traceability matrix, see [ARCHITECTURE.md](ARCHITECTURE.md).

## 1. Scope

- In scope: the Anchor program in [\`programs/laired/src/\`](../programs/laired/src) and its accounting math.
- Program ID (Solana Devnet): \`2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg\`.
- Out of scope: the TypeScript SDK, frontends, RPC providers, and the behavior of third-party component tokens beyond the assumptions in section 3.

## 2. What Is Immutable

After \`finalize_etf\`, the following are fixed for that on-chain ETF:

- The set of component mints and their custody vaults.
- Each component's \`units_per_share\` weight.
- The on-chain ETF's \`mint_fee_bps\` (stored on the \`EtfBasket\` at creation).
- The ETF share mint, whose mint authority is the \`EtfBasket\` PDA.

There is no instruction that adds, removes, or reweights components after finalization, and no instruction that changes an existing on-chain ETF's \`mint_fee_bps\`.

## 3. Trust Assumptions

1. **SPL Token & Token-2022 Safety Tiers.** Component custody supports both classic SPL Token and validated Token-2022 mints with two explicit per-basket safety tiers fixed at `create_etf` (`EtfBasket.allow_issuer_controlled: bool`, default `false`):
   - **Strict Trustless Mode (`allow_issuer_controlled == false`, default):** Only benign Token-2022 extensions (metadata, grouping, UI display scaling, `MintCloseAuthority`, and `DefaultAccountState::Initialized`) are permitted. All issuer-control and accounting-breaking extensions (`PermanentDelegate`, `Pausable`, `ConfidentialTransferMint`, `TransferFeeConfig`, `TransferHook`, `NonTransferable`, `DefaultAccountState::Frozen`) are hard-rejected.
   - **Regulated RWA Mode (`allow_issuer_controlled == true`, explicit opt-in):** Permits the audited issuer-control extensions carried by real Solana mainnet tokenized equities (Backed Finance xStocks: `NVDAx`, `TSLAx`, `SPYx`, `QQQx`, `COINx`, `AAPLx`, `MSTRx`) and regulated gold (Paxos `PAXG`): `PermanentDelegate`, unpaused `Pausable`, `ConfidentialTransferMint`, inactive `TransferHook` (`program_id == None`), and zero-bps `TransferFeeConfig` / `ConfidentialTransferFeeConfig` (`older_bps == 0 && newer_bps == 0`). Non-zero transfer fees, active transfer hooks, `NonTransferable`, `DefaultAccountState::Frozen`, `ConfidentialMintBurn`, and paused mints remain hard-rejected in BOTH modes. In addition, `mint_shares` and `redeem_shares` enforce exact raw `u64` pre/post vault balance delta assertions (`vault_after - vault_before == amount`) on every component transfer via `transfer_checked`.
2. **Component token issuers.** A component mint's own authorities are outside Laired's control. If a component token has a freeze authority, that issuer could freeze the custody vault token account and block transfers out of it, which would block redemptions of that component. If a component token's mint authority can inflate supply, that affects the token itself, not the vault accounting. Creators and users should choose component mints whose authorities they trust or that have revoked them.
3. **Upgrade authority.** The Devnet deployment is an upgradeable program. The upgrade authority (\`6Xt62EfTShmYDvwyVE1noaKtoG7xoMS7p49PEqtSwkkJ\` on Devnet) can replace the program bytecode. Program-level immutability claims apply to the deployed bytecode as long as it is not upgraded.
4. **Protocol authority key.** The protocol authority is trusted only within the limits in section 4.

## 4. Protocol Authority Powers

The protocol authority **can**:

- Pause or unpause **new mints** globally (\`set_global_mint_paused\`). The on-chain ETF creator can also pause or unpause mints for their own on-chain ETF (\`set_etf_mint_paused\`).
- Change the protocol authority, the treasury address, and \`max_mint_fee_bps\` (never above the 100 bps hard cap). A new fee cap only affects on-chain ETFs created afterwards.

The protocol authority **cannot**:

- Withdraw, move, or seize tokens from any custody vault. No instruction transfers vault tokens except \`redeem_shares\`, which sends them only to the redeeming holder in exchange for burned shares.
- Pause, delay, or block \`redeem_shares\`. The redeem handler never reads \`mint_paused\` or \`global_mint_paused\`.
- Change the components, weights, or mint fee of a finalized on-chain ETF.
- Mint ETF shares without the matching component deposits.

**Unconditional redemption:** any holder can burn shares and receive the exact underlying at any time, whether or not minting is paused.

## 5. Attack-Surface Coverage

| Attack | On-chain defense | Test coverage | Lean 4 coverage |
| --- | --- | --- | --- |
| Dust / rounding extraction | Amounts are \`shares * units_per_share\` with checked integer math and no division, so there is no rounding to exploit. \`shares == 0\` is rejected. Fee shares use \`floor(shares * bps / 10_000)\`, and for \`shares < 100\` at <= 100 bps the fee is 0. | SBF security test 2 (0-share, 1-unit, 99-unit, 100-unit fee boundary); e2e test 3 (0-share mint/redeem rejected) | \`no_arbitrage_with_fee\`, \`split_mint_collateral_invariant\`, \`split_redeem_collateral_invariant\`, \`feeShares_dust_zero\` |
| Bank-run ordering | Every redemption pays exactly \`shares * units_per_share_i\` from vaults that hold exactly \`total_shares * units_per_share_i\`, so the order of redemptions cannot create a shortfall. | SBF security test 3 (interleaved multi-holder stress); Rust fuzz arbitrary-order full unwinds | \`bank_run_arbitrary_order_solvent\`, \`bank_run_full_unwind\`, \`holder_claim_covered\` |
| Spoofed custody vault | \`mint_shares\` and \`redeem_shares\` require each vault remaining account to equal the component vault stored in the \`EtfBasket\` (\`InvalidVaultAccount\`) and to be writable. Vaults are PDAs derived from \`["vault", etf, component_mint]\`. | Vault checks enforced in handlers; remaining-account count must equal \`2 * component_count\` (\`InvalidRemainingAccounts\`) | Not modeled (account-level check) |
| Spoofed component mint or user token account | A component's vault is created for \`component_mint\` at \`add_component\`. SPL Token rejects transfers between token accounts of different mints, and rejects transfers not signed by the source owner. Duplicate component mints and the ETF share mint itself are rejected at \`add_component\`. | e2e test 2 (duplicate component mint rejected); SBF security test 1 (9th component rejected) | Not modeled (account-level check) |
| Stale treasury after treasury update | \`mint_shares\` requires \`treasury_etf_account.owner == protocol_config.treasury\` and that the account's mint is the ETF share mint. | SBF security test 4 (mint with stale treasury rejected) | n/a |
| Pause abuse | Pause flags gate \`mint_shares\` only. \`redeem_shares\` has no pause check. Only the authority (global) or the creator/authority (per on-chain ETF) can toggle pauses. | e2e test 5 (redeem succeeds under ETF and global pause; unauthorized pause rejected); SBF security test 4 | \`unconditional_redeemability\`, \`pause_preserves_solvency\`, \`pause_preserves_vaults_and_supply\`, \`multiTrace_unconditional_holder_redeem\` |
| Arithmetic overflow / truncation | All amount math uses \`u128\` intermediates with \`checked_*\` and \`u64::try_from\`; supply updates use \`checked_add\`/\`checked_sub\`; release builds set \`overflow-checks = true\`. | Rust unit overflow tests; Rust fuzz \`fuzz_checked_arithmetic_overflow_boundaries\` (30,000 checks near \`u64::MAX\`) | \`u64_mul_fits_u128\`, \`checkedComponentAmount_exact\`, \`checkedComponentAmount_no_undercollateralization\`, \`checkedMintSplit_no_u128_overflow\` |
| Freeze authority on ETF shares | The ETF share mint is created by \`create_etf\` with only \`mint::authority = etf\` set, so it has no freeze authority. | Code inspection of \`create_etf.rs\` | n/a |
| Freeze authority on component tokens | Not controlled by Laired. See trust assumption 2. | n/a | n/a |
| Fee manipulation | \`mint_fee_bps\` is capped by \`max_mint_fee_bps\` at creation, and \`max_mint_fee_bps\` is capped at 100. Fee shares are minted to the treasury and stay backed 1:1. | e2e tests 1, 2 (fee > cap rejected); Rust fuzz fee conservation (22,000 checks) | \`fee_share_conservation\`, \`feeShares_le_one_percent\`, \`mintWithTreasuryFee_no_dilution\`, \`treasury_unconditional_redeemability\` |
| Donation to a vault | Anyone can transfer tokens into a vault. Extra tokens only increase backing (\`vault_balance >= required\`); they cannot be withdrawn except as part of backing, and they are not claimable by donors. | Rust unit \`test_verify_component_backing\` (surplus still solvent) | \`exact_implies_solvent\` |
| Minting before finalization or modifying after | \`mint_shares\`/\`redeem_shares\` require \`finalized\`; \`add_component\` rejects finalized on-chain ETFs. | e2e test 2 | n/a |

## 6. Reproducing Verification

\`\`\`bash
./scripts/verify-all.sh
\`\`\`

This runs the Rust unit and property/fuzz tests, checks the SBF binary SHA-256, typechecks and builds \`@laired/sdk\`, runs the 15 SBF validator tests (e2e, security, events, Token-2022), and builds the Lean 4 proofs (139 theorems) with a 0 \`sorry\` / 0 \`admit\` / 0 custom \`axiom\` audit.

## 7. Responsible Disclosure

Please report suspected vulnerabilities privately to **becomelaired@proton.me**. Include the affected instruction or file, steps to reproduce, and the expected impact. Please do not open public GitHub issues for undisclosed vulnerabilities.

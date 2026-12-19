# Laired Architecture

Laired is a Solana Anchor program for permissionless, 1:1 backed **on-chain ETFs**. Anyone can create an on-chain ETF with 1 to 8 SPL token components and fixed basket weights. Users mint ETF shares by depositing the exact underlying basket, and any holder can burn shares at any time to withdraw the exact underlying.

- Program ID (Solana Devnet): \`2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg\` ([live deployment](DEVNET_DEPLOYMENT.md))
- Source: [\`programs/laired/src/\`](../programs/laired/src)
- Formal model: [\`proofs/Laired/\`](../proofs/Laired)

## 1. System Overview

| Layer | Location | Role |
| --- | --- | --- |
| On-chain program | \`programs/laired/src/\` | Account validation, custody transfers, share mint/burn, fee split, pause and config controls, Anchor events |
| Checked math | \`programs/laired/src/math.rs\` | \`compute_component_amount\`, \`compute_basket_amounts\`, \`compute_mint_split\`, \`verify_component_backing\`, \`verify_basket_backing\` |
| Formal proofs | \`proofs/\` | Lean 4 model of the protocol math and state transitions, with machine-checked invariants |
| Off-chain SDK | \`sdk/\` | PDA derivation, quote helpers, transaction builders, event parsing and subscriptions |
| Integration tests | \`tests/\` | Real SBF tests against compiled \`laired.so\` on \`solana-test-validator\` |

Core accounting rule, for every component \`i\` of an on-chain ETF:

\`\`\`
component_amount_i(shares) = shares * units_per_share_i        (exact, checked, no rounding)
vault_balance_i           >= total_shares * units_per_share_i  (1:1 backing)
\`\`\`

\`units_per_share_i\` is the number of raw base units of component \`i\` backing one raw share unit. ETF share mints use 6 decimals.

## 2. PDA and Custody Vault Topology

\`\`\`mermaid
graph TD
    P["Program 2Njr9R9S...wRSg"]
    PC["ProtocolConfig PDA<br/>seeds: ['protocol']<br/>authority, treasury,<br/>max_mint_fee_bps,<br/>global_mint_paused, etf_count"]
    E["EtfBasket PDA<br/>seeds: ['etf', etf_id_le]<br/>components[], total_shares,<br/>mint_fee_bps, mint_paused,<br/>finalized"]
    M["ETF Share Mint PDA<br/>seeds: ['etf_mint', etf]<br/>6 decimals<br/>mint authority = EtfBasket PDA<br/>freeze authority = none"]
    V0["Custody Vault 0 PDA<br/>seeds: ['vault', etf, mint_0]<br/>SPL token account<br/>owner = EtfBasket PDA"]
    V1["Custody Vault 1 PDA<br/>seeds: ['vault', etf, mint_1]"]
    VK["Custody Vault k-1 PDA<br/>seeds: ['vault', etf, mint_k-1]"]
    U["Holder ETF share accounts"]
    T["Treasury ETF share account<br/>(receives fee shares)"]

    P --> PC
    PC -. "tracks etf_count" .-> E
    E -- "mint authority" --> M
    E -- "token authority" --> V0
    E -- "token authority" --> V1
    E -- "token authority" --> VK
    M --> U
    M --> T
\`\`\`

| Account | Seeds | Notes |
| --- | --- | --- |
| \`ProtocolConfig\` | \`["protocol"]\` | Singleton. Stores authority, treasury, \`max_mint_fee_bps\` (<= 100), \`global_mint_paused\`, \`etf_count\`. |
| \`EtfBasket\` | \`["etf", etf_id.to_le_bytes()]\` | One per on-chain ETF. Holds up to 8 \`EtfComponent { mint, vault, units_per_share, decimals, bump }\`. |
| ETF share mint | \`["etf_mint", etf.key()]\` | Mint authority is the \`EtfBasket\` PDA. Only the program can mint shares, by signing with the ETF PDA seeds. |
| Custody vault | \`["vault", etf.key(), component_mint.key()]\` | SPL token account for one component, token authority is the \`EtfBasket\` PDA. |

Because every vault is owned by its \`EtfBasket\` PDA, component tokens can only leave a vault through a \`redeem_shares\` CPI signed by that PDA. The program has no instruction that transfers vault tokens anywhere else.

## 3. Instruction Lifecycle

\`\`\`mermaid
stateDiagram-v2
    [*] --> ProtocolReady: initialize_protocol
    ProtocolReady --> Draft: create_etf(etf_id, name, symbol, mint_fee_bps)
    Draft --> Draft: add_component(units_per_share)  [1..8 times]
    Draft --> Finalized: finalize_etf  [requires >= 1 component]
    Finalized --> Finalized: mint_shares(shares)
    Finalized --> Finalized: redeem_shares(shares)
    Finalized --> Finalized: set_etf_mint_paused / set_global_mint_paused
    Finalized --> Finalized: update_protocol_config
\`\`\`

| # | Instruction | Signer | Key checks and effects |
| --- | --- | --- | --- |
| 1 | \`initialize_protocol(treasury, max_mint_fee_bps)\` | authority (payer) | Creates the singleton \`ProtocolConfig\`. Rejects \`max_mint_fee_bps > 100\`. |
| 2 | \`create_etf(etf_id, name, symbol, mint_fee_bps)\` | creator (payer) | Creates \`EtfBasket\` and the ETF share mint. Validates name (1..=48 bytes), symbol (1..=12 bytes), and \`mint_fee_bps <= max_mint_fee_bps\`. Increments \`etf_count\` with checked add. |
| 3 | \`add_component(units_per_share)\` | creator | Creator only (\`has_one = creator\`). Rejects if finalized, \`units_per_share == 0\`, more than 8 components, the ETF share mint itself, or a duplicate component mint. Creates the component custody vault PDA. |
| 4 | \`finalize_etf()\` | creator | Creator only. Requires at least one component and not already finalized. Sets \`finalized = true\`; the basket is then immutable. |
| 5 | \`mint_shares(shares)\` | user | Requires finalized, \`shares > 0\`, not paused (ETF or global), and \`2 * component_count\` remaining accounts \`[user_ata_i, vault_i]\`. Each vault must equal the stored component vault and be writable. Transfers \`shares * units_per_share_i\` of each component from the user into the vault, then mints \`user_shares\` to the user and \`fee_shares\` to the treasury ETF account (whose owner must be \`protocol_config.treasury\`). \`total_shares += shares\`. |
| 6 | \`redeem_shares(shares)\` | holder | Requires finalized, \`shares > 0\`, \`shares <= total_shares\`, and the same remaining-account layout and vault checks. **Never checks any pause flag.** Burns the holder's shares, then transfers \`shares * units_per_share_i\` from each vault to the holder. \`total_shares -= shares\`. |
| 7 | \`set_etf_mint_paused(paused)\` | ETF creator or protocol authority | Toggles \`mint_paused\` for one on-chain ETF. Does not affect redemption. |
| 8 | \`set_global_mint_paused(paused)\` | protocol authority | Toggles \`global_mint_paused\`. Does not affect redemption. |
| 9 | \`update_protocol_config(new_authority, new_treasury, new_max_mint_fee_bps)\` | protocol authority | Updates authority, treasury, or the fee cap (still <= 100). Existing on-chain ETFs keep their stored \`mint_fee_bps\`. |

Fee split on mint:

\`\`\`
fee_shares  = floor(shares * mint_fee_bps / 10_000)      (mint_fee_bps <= 100)
user_shares = shares - fee_shares
user_shares + fee_shares == shares                      (fee shares are backed too)
\`\`\`

Every instruction emits a structured Anchor event (\`ProtocolInitialized\`, \`EtfCreated\`, \`ComponentAdded\`, \`EtfFinalized\`, \`SharesMinted\`, \`SharesRedeemed\`, \`EtfMintPauseUpdated\`, \`GlobalMintPauseUpdated\`, \`ProtocolConfigUpdated\`).

## 4. Rust-to-Lean-4 Traceability Matrix

The Lean 4 model uses unbounded natural numbers, except \`Bounds.lean\`, which models the checked \`u64\`/\`u128\` machine arithmetic. Account-level checks (PDA seeds, signers, remaining accounts) are covered by the SBF tests, not by the Lean model.

| On-chain invariant / Rust check | Rust location | SBF / Rust test coverage | Lean 4 file | Lean 4 theorems |
| --- | --- | --- | --- | --- |
| Empty on-chain ETF starts exactly backed and solvent | \`create_etf.rs\` (\`total_shares = 0\`) | e2e test 2 | \`Theorems.lean\`, \`TraceInvariants.lean\` | \`init_exact_backing\`, \`init_solvent\`, \`initMultiHolder_exact_valid\` |
| Mint deposits exactly \`shares * units_per_share\` and preserves 1:1 backing | \`mint_shares.rs\`, \`math.rs::compute_component_amount\` | e2e tests 3, 4; security tests 1, 3; Rust fuzz state machine | \`Theorems.lean\`, \`TraceInvariants.lean\` | \`mint_preserves_solvency\`, \`mint_preserves_exact_backing\`, \`holderMint_preserves_exact_valid\`, \`holderMintWithFee_preserves_exact_valid\` |
| Redeem returns exactly \`shares * units_per_share\` and preserves 1:1 backing | \`redeem_shares.rs\` | e2e tests 3, 4; security tests 1, 3; Rust fuzz state machine | \`Theorems.lean\`, \`TraceInvariants.lean\` | \`vault_covers_redemption\`, \`redeem_preserves_solvency\`, \`redeem_preserves_exact_backing\`, \`holderRedeem_preserves_exact_valid\` |
| Exact 1:1 backing across arbitrary multi-holder sequences | \`mint_shares.rs\`, \`redeem_shares.rs\` | security test 3; Rust fuzz state machine (14,189 randomized ops) | \`Theorems.lean\`, \`TraceInvariants.lean\` | \`step_preserves_solvency\`, \`trace_solvency_from\`, \`trace_solvency\`, \`multiStep_preserves_exact_valid\`, \`multiTrace_preserves_exact_valid\`, \`multiTrace_from_init_exact_and_solvent\` |
| Redemption ignores pause flags | \`redeem_shares.rs\` (no pause check) | e2e test 5; security test 4 | \`Theorems.lean\`, \`TraceInvariants.lean\` | \`pause_preserves_solvency\`, \`pause_preserves_vaults_and_supply\`, \`unconditional_redeemability\`, \`holderSetMintPaused_preserves_exact_valid\`, \`multiTrace_unconditional_holder_redeem\` |
| No dilution of existing shares | \`mint_shares.rs\`, \`redeem_shares.rs\` | security test 3 | \`Invariants.lean\`, \`Theorems.lean\`, \`FeeAccounting.lean\` | \`exact_implies_solvent\`, \`solvent_implies_no_dilution\`, \`zero_dilution_mint\`, \`zero_dilution_redeem\`, \`zero_dilution\`, \`mintWithTreasuryFee_no_dilution\` |
| Conservation of underlying tokens | \`mint_shares.rs\`, \`redeem_shares.rs\` | e2e test 3; Rust unit \`test_conservation_of_underlying_across_ops\` | \`Theorems.lean\`, \`TraceInvariants.lean\` | \`conservation_of_underlying_mint\`, \`conservation_of_underlying_redeem\`, \`mint_fee_collateral_conservation\` |
| Holder isolation | share accounts owned by each holder | security test 3 | \`MultiHolder.lean\`, \`FeeAccounting.lean\` | \`holder_isolation_mint\`, \`holder_isolation_redeem\`, \`mintWithTreasuryFee_isolates_others\`, \`treasury_redeem_isolates_holders\` |
| Each holder's claim is covered by the vaults | \`redeem_shares.rs\` | security test 3 | \`MultiHolder.lean\`, \`FeeAccounting.lean\` | \`balance_le_totalSupply\`, \`holder_claim_covered\`, \`treasury_claim_covered\` |
| Bank run in any redemption order stays solvent | \`redeem_shares.rs\` | security test 3; Rust fuzz full unwinds | \`MultiHolder.lean\` | \`bankRunStep_holders_eq\`, \`bank_run_arbitrary_order_solvent\`, \`bankRunStep_zero_after\`, \`bankRunStep_clears_member\`, \`sumBalances_zero\`, \`bank_run_full_unwind\` |
| Full unwind leaves zero supply and zero stranded vault dust | \`redeem_shares.rs\` | e2e tests 3, 4; security test 1; Rust fuzz full unwinds (300 randomized) | \`Theorems.lean\`, \`TraceInvariants.lean\`, \`FeeAccounting.lean\` | \`full_unwind_clears_supply\`, \`full_unwind_zero_trapped_funds\`, \`multiTrace_zero_stranded_dust\`, \`fee_mint_full_unwind_user_first\`, \`fee_mint_full_unwind_treasury_first\` |
| Zero arbitrage on mint-then-redeem round trips and split operations | \`math.rs\` | Rust fuzz \`fuzz_zero_arbitrage_round_trip\` (5,000 round trips) | \`TraceInvariants.lean\` | \`no_arbitrage_zero_fee\`, \`no_arbitrage_with_fee\`, \`no_arbitrage_strict_when_fee_positive\`, \`split_mint_collateral_invariant\`, \`split_redeem_collateral_invariant\`, \`mint_then_redeem_restores_state\` |
| Fee split conserves shares: \`user_shares + fee_shares == shares\` | \`math.rs::compute_mint_split\` | e2e test 4; Rust fuzz \`fuzz_fee_split_conservation_and_cap\` | \`Theorems.lean\`, \`Bounds.lean\`, \`FeeAccounting.lean\` | \`mint_fee_split_conserved\`, \`checkedMintSplit_exact_conservation\`, \`fee_share_conservation\`, \`feeShares_le_shares\` |
| User receives at least 1 share; fee at most 1% | \`math.rs::compute_mint_split\` | security test 2 | \`Theorems.lean\`, \`FeeAccounting.lean\` | \`mint_fee_user_positive\`, \`userShares_pos_of_valid_fee\`, \`feeShares_lt_shares_pos\`, \`feeShares_strict_upper_bound\`, \`feeShares_le_one_percent\`, \`userShares_ge_ninety_nine_percent\`, \`feeShares_dust_zero\` |
| Fee 0 bps gives no fee shares; fee monotone in bps and shares | \`math.rs::compute_mint_split\` | e2e test 3 | \`FeeAccounting.lean\` | \`feeShares_zero_bps\`, \`userShares_zero_bps\`, \`feeShares_mono_bps\`, \`userShares_antitone_bps\`, \`feeShares_mono_shares\`, \`feeShares_mul_bps_le\` |
| Fee shares accrue to treasury without diluting holders; treasury can redeem 1:1 | \`mint_shares.rs\`, \`redeem_shares.rs\` | e2e test 4 | \`FeeAccounting.lean\` | \`mintWithTreasuryFee_sumBalances\`, \`mintWithTreasuryFee_preserves_valid\`, \`mintWithTreasuryFee_exact_backing\`, \`treasury_redeem_preserves_valid\`, \`treasury_unconditional_redeemability\` |
| Checked \`u64\`/\`u128\` arithmetic with no silent truncation | \`math.rs\`, checked add/sub in handlers, \`overflow-checks = true\` | Rust unit overflow tests; Rust fuzz \`fuzz_checked_arithmetic_overflow_boundaries\` (30,000 boundary checks) | \`Bounds.lean\` | \`u64_mul_fits_u128\`, \`checkedComponentAmount_exact\`, \`checkedComponentAmount_no_undercollateralization\`, \`checkedMintSplit_no_u128_overflow\` |
| Multi-holder validity is preserved by each holder operation | \`mint_shares.rs\`, \`redeem_shares.rs\` | security test 3 | \`MultiHolder.lean\`, \`TraceInvariants.lean\` | \`holderMint_preserves_valid\`, \`holderRedeem_preserves_valid\`, \`multiHolderExactValid_implies_valid\` |
| Pause isolation: per-ETF & global mint pause block mints but never block or alter redemptions, including full multi-holder bank-run unwinds while globally paused | `mint_shares.rs`, `redeem_shares.rs`, `set_etf_mint_paused.rs`, `set_global_mint_paused.rs` | e2e test 5; security test 4 | `PauseAndGovernance.lean` | `etf_pause_blocks_mint`, `global_pause_blocks_mint`, `setEtfMintPaused_blocks_next_mint`, `setGlobalMintPaused_blocks_next_mint`, `redeem_valid_when_etf_paused`, `redeem_valid_when_globally_paused`, `pause_does_not_alter_redeem_payout`, `full_bank_run_unwind_while_globally_paused` |
| Governance non-interference: `update_protocol_config` (treasury rotation, `max_mint_fee_bps`) never alters weights, vaults, supply, balances, existing ETF fee, or any holder's 1:1 claim | `update_protocol_config.rs` | e2e test 1; security test 2 | `PauseAndGovernance.lean` | `updateProtocolConfig_preserves_weights`, `updateProtocolConfig_preserves_vaults`, `updateProtocolConfig_preserves_totalSupply`, `updateProtocolConfig_preserves_balances`, `updateProtocolConfig_preserves_holder_claim`, `updateProtocolConfig_preserves_valid`, `updateProtocolConfig_preserves_etf_mintFeeBps` |
| Immutable basket lock & mixed governance+user trace solvency: once `finalized = true`, no arbitrary sequence of admin, pause, or user ops can alter weights or break exact 1:1 backing | `finalize_etf.rs`, `add_component.rs`, `mint_shares.rs`, `redeem_shares.rs` | e2e test 2; security test 5 | `PauseAndGovernance.lean` | `finalized_blocks_weight_mutation`, `finalized_is_monotone_step`, `finalized_is_monotone_trace`, `finalized_weights_immutable_step`, `finalized_weights_immutable_trace`, `govStep_preserves_valid`, `govStep_preserves_exact_valid`, `govTrace_preserves_valid`, `govTrace_preserves_exact_valid` |
| Balance bookkeeping lemmas | n/a (model helpers) | n/a | \`MultiHolder.lean\` | \`updateBal_self\`, \`updateBal_other\`, \`mem_le_sumBalances\`, \`sumBalances_update_not_mem\`, \`sumBalances_update_add\`, \`sumBalances_update_sub\` |

## 5. Verification Layers

| Layer | Command | What it covers |
| --- | --- | --- |
| Rust unit tests | \`cargo test\` | 10 deterministic unit tests of \`math.rs\` |
| Rust property / fuzz tests | \`cargo test\` | 5 seeded randomized tests in \`programs/laired/src/fuzz.rs\` (\`#[cfg(test)]\` only) |
| SBF integration tests | \`./scripts/run-sbf-tests.sh\` | 13 tests against compiled \`laired.so\` on \`solana-test-validator\` |
| Lean 4 proofs | \`cd proofs && lake build\` | 90 theorems, audited for 0 \`sorry\`, 0 \`admit\`, 0 custom \`axiom\` |
| Everything | \`./scripts/verify-all.sh\` | All of the above plus SDK typecheck/build and the SBF binary SHA-256 |

### Rust property / fuzz suite

\`programs/laired/src/fuzz.rs\` uses a deterministic SplitMix64 PRNG with fixed seeds, so results are reproducible and no extra crates are needed. It calls the production math functions directly.

| Test | Randomized work | Properties checked |
| --- | --- | --- |
| \`fuzz_multi_holder_state_machine_10k_ops\` | 120 scenarios, **14,189 operations** (6,374 mints, 7,815 redeems, including 2,601 mint-then-redeem round trips) | 1 to 16 holders plus treasury; 1 to 8 components; component decimals 0 to 9; \`mint_fee_bps\` 0 to 100; exact 1:1 vault backing and \`sum(holder + treasury balances) == total_shares\` after every operation; fee conservation and 1% cap; round trips never return more collateral than deposited; arbitrary-order full unwind to 0 supply and 0 vault balances |
| \`fuzz_arbitrary_order_full_unwind_zero_dust\` | 300 randomized full unwinds | Every slot redeems in a shuffled order (sometimes split into partial steps); ends at 0 shares, 0 balances, 0 vault dust |
| \`fuzz_fee_split_conservation_and_cap\` | 22,000 checks | \`user_shares + fee_shares == shares\`, \`user_shares >= 1\`, fee <= 1%, fee > 100 bps rejected |
| \`fuzz_zero_arbitrage_round_trip\` | 5,000 round trips | User payout <= deposit for every component; user payout + treasury payout == deposit |
| \`fuzz_checked_arithmetic_overflow_boundaries\` | 30,000 boundary checks | At \`floor(u64::MAX / ups)\` the result is exact; one above fails; random pairs near \`u64::MAX\` match \`u128\` math or fail exactly when the product exceeds \`u64::MAX\`; backing checks never wrap |

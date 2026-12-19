//! Deterministic, seeded property-based / randomized state-machine fuzz tests.
//!
//! This module is compiled only under \`#[cfg(test)]\`, so it never affects the
//! compiled SBF binary. It drives the production math in \`crate::math\`
//! (\`compute_component_amount\`, \`compute_basket_amounts\`, \`compute_mint_split\`,
//! \`verify_component_backing\`, \`verify_basket_backing\`) through randomized
//! multi-holder mint/redeem traces and checks the protocol invariants after
//! every single operation.
//!
//! The PRNG is SplitMix64 with fixed seeds, so every run is bit-for-bit
//! reproducible and needs no external crates or network access.

use crate::math::{
    compute_basket_amounts, compute_component_amount, compute_mint_split,
    verify_basket_backing, verify_component_backing,
};
use crate::state::{MAX_COMPONENTS, MAX_PROTOCOL_FEE_BPS};

/// SplitMix64 deterministic PRNG.
struct Rng(u64);

impl Rng {
    fn new(seed: u64) -> Self {
        Rng(seed)
    }

    fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    /// Uniform integer in [lo, hi] (inclusive).
    fn range(&mut self, lo: u64, hi: u64) -> u64 {
        assert!(lo <= hi);
        let span = hi - lo;
        if span == u64::MAX {
            return self.next_u64();
        }
        lo + self.next_u64() % (span + 1)
    }

    fn below(&mut self, n: usize) -> usize {
        (self.next_u64() % n as u64) as usize
    }

    fn chance(&mut self, pct: u64) -> bool {
        self.range(0, 99) < pct
    }

    fn shuffle<T>(&mut self, xs: &mut [T]) {
        for i in (1..xs.len()).rev() {
            let j = self.below(i + 1);
            xs.swap(i, j);
        }
    }
}

const MAX_HOLDERS: usize = 16;
const TREASURY: usize = MAX_HOLDERS; // index of the treasury balance slot
const SLOTS: usize = MAX_HOLDERS + 1;

/// Simulated finalized on-chain ETF driven exclusively through production math.
#[derive(Clone, Debug)]
struct Sim {
    n: usize,
    ups: [u64; MAX_COMPONENTS],
    decimals: [u8; MAX_COMPONENTS],
    fee_bps: u16,
    total_shares: u64,
    vaults: [u64; MAX_COMPONENTS],
    /// slots 0..MAX_HOLDERS are holders, slot TREASURY is the protocol treasury
    balances: [u64; SLOTS],
}

impl Sim {
    fn random(rng: &mut Rng, max_ups: u64) -> Self {
        let n = rng.range(1, MAX_COMPONENTS as u64) as usize;
        let mut ups = [0u64; MAX_COMPONENTS];
        let mut decimals = [0u8; MAX_COMPONENTS];
        for i in 0..n {
            decimals[i] = rng.range(0, 9) as u8;
            ups[i] = rng.range(1, max_ups);
        }
        Sim {
            n,
            ups,
            decimals,
            fee_bps: rng.range(0, MAX_PROTOCOL_FEE_BPS as u64) as u16,
            total_shares: 0,
            vaults: [0u64; MAX_COMPONENTS],
            balances: [0u64; SLOTS],
        }
    }

    fn sum_balances(&self) -> u64 {
        self.balances.iter().sum()
    }

    /// Checks exact 1:1 backing, supply accounting and the backing verifier.
    fn check_invariants(&self, ctx: &str) {
        assert_eq!(
            self.sum_balances(),
            self.total_shares,
            "{ctx}: sum of holder + treasury balances != total_shares"
        );
        for i in 0..self.n {
            let required = (self.total_shares as u128) * (self.ups[i] as u128);
            assert_eq!(
                self.vaults[i] as u128, required,
                "{ctx}: vault {i} (decimals {}) not exactly 1:1 backed",
                self.decimals[i]
            );
            assert!(verify_component_backing(self.vaults[i], self.total_shares, self.ups[i]).is_ok());
        }
        assert!(verify_basket_backing(&self.vaults[..self.n], self.total_shares, &self.ups[..self.n]).is_ok());
        assert!(self.fee_bps <= MAX_PROTOCOL_FEE_BPS);
    }

    /// Mint \`shares\` for holder \`h\` through the production math.
    /// Returns (deposited per component, user_shares, fee_shares).
    fn mint(&mut self, h: usize, shares: u64, ctx: &str) -> (Vec<u64>, u64, u64) {
        assert!(h < MAX_HOLDERS);
        let deposits = compute_basket_amounts(shares, &self.ups[..self.n]).expect("deposit amounts");
        let (user_shares, fee_shares) = compute_mint_split(shares, self.fee_bps).expect("fee split");

        // Fee conservation and strict 100 bps cap.
        assert_eq!(user_shares + fee_shares, shares, "{ctx}: fee split does not conserve shares");
        assert!(user_shares >= 1, "{ctx}: user received zero shares");
        assert!(
            (fee_shares as u128) * 10_000 <= (shares as u128) * (self.fee_bps as u128),
            "{ctx}: fee exceeds configured bps"
        );
        assert!(
            (fee_shares as u128) * 100 <= shares as u128,
            "{ctx}: fee exceeds the 100 bps hard cap"
        );

        for i in 0..self.n {
            self.vaults[i] = self.vaults[i].checked_add(deposits[i]).expect("vault add");
        }
        self.balances[h] += user_shares;
        self.balances[TREASURY] += fee_shares;
        self.total_shares = self.total_shares.checked_add(shares).expect("supply add");
        (deposits, user_shares, fee_shares)
    }

    /// Redeem \`shares\` from slot \`slot\` (holder or treasury). Returns the payout per component.
    fn redeem(&mut self, slot: usize, shares: u64, ctx: &str) -> Vec<u64> {
        assert!(shares >= 1 && shares <= self.balances[slot], "{ctx}: invalid redeem size");
        let payouts = if shares > 0 {
            compute_basket_amounts(shares, &self.ups[..self.n]).expect("payout amounts")
        } else {
            vec![0; self.n]
        };
        self.balances[slot] -= shares;
        for i in 0..self.n {
            self.vaults[i] = self.vaults[i].checked_sub(payouts[i]).expect("vault sub");
        }
        self.total_shares -= shares;
        payouts
    }

    /// Full unwind: every non-empty slot redeems its entire balance in the given order.
    fn full_unwind(&mut self, order: &mut [usize], rng: &mut Rng, ctx: &str) {
        rng.shuffle(order);
        for &slot in order.iter() {
            let bal = self.balances[slot];
            if bal > 0 {
                // Optionally redeem in two partial steps before the rest.
                if bal > 1 && rng.chance(30) {
                    let part = rng.range(1, bal - 1);
                    self.redeem(slot, part, ctx);
                    self.check_invariants(ctx);
                }
                let rest = self.balances[slot];
                self.redeem(slot, rest, ctx);
                self.check_invariants(ctx);
            }
        }
        assert_eq!(self.total_shares, 0, "{ctx}: supply not zero after full unwind");
        for slot in 0..SLOTS {
            assert_eq!(self.balances[slot], 0, "{ctx}: slot {slot} not cleared");
        }
        for i in 0..self.n {
            assert_eq!(self.vaults[i], 0, "{ctx}: stranded dust in vault {i}");
        }
    }
}

fn slots() -> Vec<usize> {
    (0..SLOTS).collect()
}

#[test]
fn fuzz_multi_holder_state_machine_10k_ops() {
    let mut ops = 0u64;
    let mut mints = 0u64;
    let mut redeems = 0u64;
    let mut round_trips = 0u64;
    let mut scenarios = 0u64;

    for seed in 0..120u64 {
        let mut rng = Rng::new(0x1A18_ED00_0000_0000 ^ seed.wrapping_mul(0xD1B5_4A32_D192_ED03));
        let max_ups = match seed % 4 {
            0 => 1,
            1 => 1_000,
            2 => 1_000_000_000,
            _ => 1_000_000_000_000,
        };
        let mut sim = Sim::random(&mut rng, max_ups);
        let holders = rng.range(1, MAX_HOLDERS as u64) as usize;
        let ctx = format!("seed {seed}");
        sim.check_invariants(&ctx);
        scenarios += 1;

        for _ in 0..100 {
            let h = rng.below(holders);
            if sim.total_shares == 0 || rng.chance(55) {
                // Mint with a size biased toward dust, small and large values.
                let shares = match rng.below(4) {
                    0 => rng.range(1, 150),
                    1 => rng.range(1, 10_000),
                    2 => rng.range(1, 1_000_000_000),
                    _ => 1,
                };
                // Keep vault products inside u64 for this scenario.
                let max_ups_i = sim.ups[..sim.n].iter().copied().max().unwrap();
                if (sim.total_shares as u128 + shares as u128) * (max_ups_i as u128) > u64::MAX as u128 {
                    continue;
                }
                let (deposits, user_shares, _fee) = sim.mint(h, shares, &ctx);
                sim.check_invariants(&ctx);
                ops += 1;
                mints += 1;

                // Zero-arbitrage: immediately redeeming the received user shares
                // never returns more collateral than was deposited.
                if rng.chance(40) {
                    let payouts = sim.redeem(h, user_shares, &ctx);
                    for i in 0..sim.n {
                        assert!(payouts[i] <= deposits[i], "{ctx}: round trip returned more collateral");
                        assert_eq!(payouts[i] as u128, user_shares as u128 * sim.ups[i] as u128);
                    }
                    sim.check_invariants(&ctx);
                    ops += 1;
                    redeems += 1;
                    round_trips += 1;
                }
            } else {
                // Redeem from a random non-empty slot (holders or treasury).
                let non_empty: Vec<usize> = (0..SLOTS).filter(|&s| sim.balances[s] > 0).collect();
                let slot = non_empty[rng.below(non_empty.len())];
                let bal = sim.balances[slot];
                let shares = if rng.chance(25) { bal } else { rng.range(1, bal) };
                sim.redeem(slot, shares, &ctx);
                sim.check_invariants(&ctx);
                ops += 1;
                redeems += 1;
            }
        }

        // Arbitrary-order full unwind must leave zero supply and zero vault dust.
        let mut order = slots();
        sim.full_unwind(&mut order, &mut rng, &ctx);
    }

    println!(
        "fuzz_multi_holder_state_machine_10k_ops: {scenarios} scenarios, {ops} randomized ops ({mints} mints, {redeems} redeems, {round_trips} mint->redeem round trips)"
    );
    assert!(ops >= 10_000, "expected 10,000+ randomized operations, got {ops}");
}

#[test]
fn fuzz_arbitrary_order_full_unwind_zero_dust() {
    let mut unwinds = 0u64;
    for seed in 0..300u64 {
        let mut rng = Rng::new(0xF011_0A1D_0000_0000 ^ seed);
        let mut sim = Sim::random(&mut rng, 1_000_000);
        let holders = rng.range(1, MAX_HOLDERS as u64) as usize;
        let ctx = format!("unwind seed {seed}");
        for _ in 0..rng.range(1, 60) {
            let h = rng.below(holders);
            let shares = rng.range(1, 1_000_000);
            sim.mint(h, shares, &ctx);
            sim.check_invariants(&ctx);
        }
        let mut order = slots();
        sim.full_unwind(&mut order, &mut rng, &ctx);
        unwinds += 1;
    }
    println!("fuzz_arbitrary_order_full_unwind_zero_dust: {unwinds} randomized full unwinds");
}

#[test]
fn fuzz_fee_split_conservation_and_cap() {
    let mut rng = Rng::new(0xFEE5_0000_0000_0001);
    let mut checks = 0u64;
    for _ in 0..20_000 {
        let shares = match rng.below(3) {
            0 => rng.range(1, 200),
            1 => rng.range(1, u32::MAX as u64),
            _ => rng.range(1, u64::MAX),
        };
        let bps = rng.range(0, 100) as u16;
        let (u, f) = compute_mint_split(shares, bps).unwrap();
        assert_eq!(u as u128 + f as u128, shares as u128);
        assert_eq!(f as u128, (shares as u128 * bps as u128) / 10_000);
        assert!(u >= 1);
        assert!((f as u128) * 100 <= shares as u128);
        if bps == 0 {
            assert_eq!((u, f), (shares, 0));
        }
        checks += 1;
    }
    // Fees above the 100 bps hard cap are always rejected.
    for _ in 0..2_000 {
        let shares = rng.range(1, u64::MAX);
        let bps = rng.range(101, u16::MAX as u64) as u16;
        assert!(compute_mint_split(shares, bps).is_err());
        checks += 1;
    }
    assert!(compute_mint_split(0, 50).is_err());
    println!("fuzz_fee_split_conservation_and_cap: {checks} randomized checks");
}

#[test]
fn fuzz_zero_arbitrage_round_trip() {
    let mut rng = Rng::new(0xA2B1_72A6_E000_0001);
    let mut trips = 0u64;
    for _ in 0..5_000 {
        let n = rng.range(1, MAX_COMPONENTS as u64) as usize;
        let ups: Vec<u64> = (0..n).map(|_| rng.range(1, 1_000_000_000)).collect();
        let max_ups = *ups.iter().max().unwrap();
        let shares = rng.range(1, (u64::MAX / max_ups).min(1_000_000_000_000));
        let bps = rng.range(0, 100) as u16;
        let deposits = compute_basket_amounts(shares, &ups).unwrap();
        let (user_shares, fee_shares) = compute_mint_split(shares, bps).unwrap();
        let back = compute_basket_amounts(user_shares, &ups).unwrap();
        for i in 0..n {
            assert!(back[i] <= deposits[i], "round trip profit on component {i}");
        }
        // Holder + treasury together redeem exactly what was deposited.
        let t = if fee_shares > 0 { compute_basket_amounts(fee_shares, &ups).unwrap() } else { vec![0; n] };
        for i in 0..n {
            assert_eq!(back[i] as u128 + t[i] as u128, deposits[i] as u128);
        }
        trips += 1;
    }
    println!("fuzz_zero_arbitrage_round_trip: {trips} randomized round trips");
}

#[test]
fn fuzz_checked_arithmetic_overflow_boundaries() {
    let mut rng = Rng::new(0x0B0D_0000_0000_0001);
    let mut checks = 0u64;

    // Exact boundary: shares * ups == u64::MAX succeeds, u64::MAX + 1 fails.
    for _ in 0..5_000 {
        let ups = rng.range(1, 1_000_000);
        let max_ok = u64::MAX / ups;
        assert_eq!(compute_component_amount(max_ok, ups).unwrap() as u128, max_ok as u128 * ups as u128);
        if max_ok < u64::MAX {
            assert!(compute_component_amount(max_ok + 1, ups).is_err());
        }
        checks += 1;
    }

    // Random pairs near u64::MAX: result matches u128 math or errors exactly when it exceeds u64.
    for _ in 0..20_000 {
        let shares = if rng.chance(50) { u64::MAX - rng.range(0, 1 << 32) } else { rng.range(1, u64::MAX) };
        let ups = if rng.chance(50) { u64::MAX - rng.range(0, 1 << 32) } else { rng.range(1, u64::MAX) };
        let product = shares as u128 * ups as u128;
        match compute_component_amount(shares, ups) {
            Ok(v) => {
                assert!(product <= u64::MAX as u128);
                assert_eq!(v as u128, product);
            }
            Err(_) => assert!(product > u64::MAX as u128),
        }
        checks += 1;
    }

    // Backing verifier near u64::MAX never wraps.
    for _ in 0..5_000 {
        let supply = u64::MAX - rng.range(0, 1 << 20);
        let ups = rng.range(1, 1 << 20);
        let required = supply as u128 * ups as u128;
        let vault = if rng.chance(50) { u64::MAX } else { rng.range(0, u64::MAX) };
        assert_eq!(verify_component_backing(vault, supply, ups).is_ok(), vault as u128 >= required);
        checks += 1;
    }

    // Zero inputs are rejected.
    assert!(compute_component_amount(0, 1).is_err());
    assert!(compute_component_amount(1, 0).is_err());
    println!("fuzz_checked_arithmetic_overflow_boundaries: {checks} randomized boundary checks");
}

#[test]
fn fuzz_token2022_extension_validator() {
    use anchor_spl::token_2022::spl_token_2022::extension::ExtensionType;
    use crate::token2022::validate_extension_list;

    let benign = [
        ExtensionType::MetadataPointer,
        ExtensionType::TokenMetadata,
        ExtensionType::GroupPointer,
        ExtensionType::TokenGroup,
        ExtensionType::GroupMemberPointer,
        ExtensionType::TokenGroupMember,
        ExtensionType::ScaledUiAmount,
        ExtensionType::InterestBearingConfig,
        ExtensionType::MintCloseAuthority,
        ExtensionType::DefaultAccountState,
    ];
    let dangerous = [
        ExtensionType::TransferFeeConfig,
        ExtensionType::PermanentDelegate,
        ExtensionType::NonTransferable,
        ExtensionType::TransferHook,
        ExtensionType::ConfidentialTransferMint,
        ExtensionType::ConfidentialTransferFeeConfig,
        ExtensionType::ConfidentialMintBurn,
        ExtensionType::Pausable,
    ];

    let mut rng = Rng::new(0x7022_2022_0000_0001);
    let mut checked = 0u64;

    for _ in 0..5_000 {
        let mut exts = Vec::new();
        for &b in &benign {
            if rng.chance(30) {
                exts.push(b);
            }
        }
        let has_dangerous = rng.chance(50);
        if has_dangerous {
            let d = dangerous[rng.range(0, (dangerous.len() - 1) as u64) as usize];
            exts.push(d);
        }
        let has_das = exts.contains(&ExtensionType::DefaultAccountState);
        let default_frozen = has_das && rng.chance(40);

        let res = validate_extension_list(&exts, default_frozen);
        if has_dangerous || default_frozen {
            assert!(res.is_err(), "expected rejection for exts={exts:?} frozen={default_frozen}");
        } else {
            assert!(res.is_ok(), "expected acceptance for benign exts={exts:?}");
        }
        checked += 1;
    }
    println!("fuzz_token2022_extension_validator: {checked} randomized extension combinations");
}

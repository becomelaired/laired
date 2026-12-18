use anchor_lang::prelude::*;
use crate::errors::LairedError;
use crate::state::{BPS_DENOMINATOR, MAX_PROTOCOL_FEE_BPS};

/// Computes the exact raw component token amount required to mint or returned on redeem:
///   amount = shares * units_per_share
/// Uses checked u128 arithmetic with zero rounding or truncation.
pub fn compute_component_amount(shares: u64, units_per_share: u64) -> Result<u64> {
    require!(shares > 0, LairedError::ZeroShares);
    require!(units_per_share > 0, LairedError::ZeroUnitsPerShare);

    let product = (shares as u128)
        .checked_mul(units_per_share as u128)
        .ok_or(LairedError::MathOverflow)?;

    u64::try_from(product).map_err(|_| error!(LairedError::MathOverflow))
}

/// Computes all component amounts for a basket slice in a single pass.
pub fn compute_basket_amounts(shares: u64, units_per_share_list: &[u64]) -> Result<Vec<u64>> {
    require!(shares > 0, LairedError::ZeroShares);
    let mut out = Vec::with_capacity(units_per_share_list.len());
    for &ups in units_per_share_list {
        out.push(compute_component_amount(shares, ups)?);
    }
    Ok(out)
}

/// Splits total minted shares into (user_shares, fee_shares) such that:
///   user_shares + fee_shares == shares
///   user_shares >= 1 (guaranteed whenever shares >= 1 and mint_fee_bps <= 100)
/// Every share minted (both user and treasury) is backed 1:1 by custody vaults.
pub fn compute_mint_split(shares: u64, mint_fee_bps: u16) -> Result<(u64, u64)> {
    require!(shares > 0, LairedError::ZeroShares);
    require!(mint_fee_bps <= MAX_PROTOCOL_FEE_BPS, LairedError::FeeTooHigh);

    if mint_fee_bps == 0 {
        return Ok((shares, 0));
    }

    let fee_u128 = (shares as u128)
        .checked_mul(mint_fee_bps as u128)
        .ok_or(LairedError::MathOverflow)?
        / BPS_DENOMINATOR;

    let fee_shares = u64::try_from(fee_u128).map_err(|_| error!(LairedError::MathOverflow))?;
    let user_shares = shares
        .checked_sub(fee_shares)
        .ok_or(LairedError::MathOverflow)?;

    require!(user_shares > 0, LairedError::ZeroShares);
    Ok((user_shares, fee_shares))
}

/// Verifies the 1:1 solvency invariant for a single component:
///   vault_balance >= total_shares * units_per_share
pub fn verify_component_backing(
    vault_balance: u64,
    total_shares: u64,
    units_per_share: u64,
) -> Result<()> {
    let required = (total_shares as u128)
        .checked_mul(units_per_share as u128)
        .ok_or(LairedError::MathOverflow)?;

    require!(
        (vault_balance as u128) >= required,
        LairedError::BackingInvariantViolated
    );
    Ok(())
}

/// Verifies 1:1 solvency across all components in a basket.
pub fn verify_basket_backing(
    vault_balances: &[u64],
    total_shares: u64,
    units_per_share_list: &[u64],
) -> Result<()> {
    require!(
        vault_balances.len() == units_per_share_list.len(),
        LairedError::InvalidRemainingAccounts
    );
    for (&vb, &ups) in vault_balances.iter().zip(units_per_share_list.iter()) {
        verify_component_backing(vb, total_shares, ups)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_compute_component_amount_exact() {
        assert_eq!(compute_component_amount(1, 100).unwrap(), 100);
        assert_eq!(compute_component_amount(1_000_000, 100).unwrap(), 100_000_000);
        assert_eq!(compute_component_amount(500, 25_000).unwrap(), 12_500_000);
    }

    #[test]
    fn test_compute_component_amount_rejects_zero() {
        assert!(compute_component_amount(0, 100).is_err());
        assert!(compute_component_amount(100, 0).is_err());
    }

    #[test]
    fn test_compute_component_amount_overflow_safe() {
        assert!(compute_component_amount(u64::MAX, 2).is_err());
        assert!(compute_component_amount(1 << 40, 1 << 30).is_err());
        assert_eq!(compute_component_amount(u64::MAX, 1).unwrap(), u64::MAX);
    }

    #[test]
    fn test_compute_basket_amounts() {
        let weights = [100u64, 250, 1, 50_000];
        let res = compute_basket_amounts(1_000, &weights).unwrap();
        assert_eq!(res, vec![100_000, 250_000, 1_000, 50_000_000]);
    }

    #[test]
    fn test_compute_mint_split_zero_fee() {
        assert_eq!(compute_mint_split(1, 0).unwrap(), (1, 0));
        assert_eq!(compute_mint_split(1_000_000, 0).unwrap(), (1_000_000, 0));
    }

    #[test]
    fn test_compute_mint_split_conservation_and_bounds() {
        // Max fee: 100 bps (1%)
        let (u, f) = compute_mint_split(10_000, 100).unwrap();
        assert_eq!(u, 9_900);
        assert_eq!(f, 100);
        assert_eq!(u + f, 10_000);

        // Dust shares still guarantee user_shares >= 1
        let (u1, f1) = compute_mint_split(1, 100).unwrap();
        assert_eq!((u1, f1), (1, 0));

        // 25 bps (0.25%)
        let (u2, f2) = compute_mint_split(1_000_000, 25).unwrap();
        assert_eq!(u2, 997_500);
        assert_eq!(f2, 2_500);
        assert_eq!(u2 + f2, 1_000_000);

        // Large shares near u64::MAX do not overflow u128 intermediate
        let (um, fm) = compute_mint_split(u64::MAX, 100).unwrap();
        assert_eq!(um + fm, u64::MAX);
        assert!(um > 0);
    }

    #[test]
    fn test_compute_mint_split_rejects_excess_fee() {
        assert!(compute_mint_split(10_000, 101).is_err());
        assert!(compute_mint_split(10_000, 5_000).is_err());
    }

    #[test]
    fn test_verify_component_backing() {
        assert!(verify_component_backing(0, 0, 100).is_ok());
        assert!(verify_component_backing(1_000, 10, 100).is_ok());
        // Surplus donation to vault still satisfies solvency
        assert!(verify_component_backing(1_500, 10, 100).is_ok());
        // Undercollateralized vault fails
        assert!(verify_component_backing(999, 10, 100).is_err());
    }

    #[test]
    fn test_full_mint_redeem_lifecycle_and_unwind() {
        let weights = [100u64, 500, 25];
        let mut vaults = [0u64; 3];
        let mut total_shares = 0u64;

        // Initial solvency
        assert!(verify_basket_backing(&vaults, total_shares, &weights).is_ok());

        // Mint 1: 1_000 shares at 50 bps fee
        let s1 = 1_000u64;
        let in1 = compute_basket_amounts(s1, &weights).unwrap();
        let (u1, f1) = compute_mint_split(s1, 50).unwrap();
        assert_eq!(u1 + f1, s1);
        for i in 0..3 {
            vaults[i] += in1[i];
        }
        total_shares += s1;
        assert!(verify_basket_backing(&vaults, total_shares, &weights).is_ok());

        // Mint 2: 2_500 shares
        let s2 = 2_500u64;
        let in2 = compute_basket_amounts(s2, &weights).unwrap();
        for i in 0..3 {
            vaults[i] += in2[i];
        }
        total_shares += s2;
        assert!(verify_basket_backing(&vaults, total_shares, &weights).is_ok());

        // Partial redeem: 1_200 shares
        let r1 = 1_200u64;
        let out1 = compute_basket_amounts(r1, &weights).unwrap();
        for i in 0..3 {
            vaults[i] -= out1[i];
        }
        total_shares -= r1;
        assert!(verify_basket_backing(&vaults, total_shares, &weights).is_ok());

        // Full unwind of remaining shares
        let r2 = total_shares;
        let out2 = compute_basket_amounts(r2, &weights).unwrap();
        for i in 0..3 {
            vaults[i] -= out2[i];
        }
        total_shares -= r2;
        assert_eq!(total_shares, 0);
        assert_eq!(vaults, [0, 0, 0]);
        assert!(verify_basket_backing(&vaults, total_shares, &weights).is_ok());
    }

    #[test]
    fn test_conservation_of_underlying_across_ops() {
        let weights = [42u64, 1_337];
        let mut user = [100_000u64, 5_000_000];
        let mut vault = [0u64, 0];
        let initial_total = [user[0] + vault[0], user[1] + vault[1]];

        let mint_s = 1_000u64;
        let req = compute_basket_amounts(mint_s, &weights).unwrap();
        for i in 0..2 {
            user[i] -= req[i];
            vault[i] += req[i];
            assert_eq!(user[i] + vault[i], initial_total[i]);
        }

        let redeem_s = 600u64;
        let ret = compute_basket_amounts(redeem_s, &weights).unwrap();
        for i in 0..2 {
            vault[i] -= ret[i];
            user[i] += ret[i];
            assert_eq!(user[i] + vault[i], initial_total[i]);
        }
    }
}

use anchor_lang::prelude::*;
use anchor_spl::token::{self, Burn, Mint, Token, TokenAccount};
use anchor_spl::token_2022::Token2022;

use crate::errors::LairedError;
use crate::events::SharesRedeemed;
use crate::math::compute_component_amount;
use crate::state::{EtfBasket, ETF_MINT_SEED, ETF_SEED};
use crate::token2022::transfer_component_tokens;

/// Burns `shares` ETF tokens and releases exact 1:1 underlying components from custody vaults.
/// Supports mixed classic SPL Token and safe Token-2022 components.
///
/// UNCONDITIONAL REDEEMABILITY: This instruction NEVER checks `mint_paused` or
/// `global_mint_paused`. Any share holder can always redeem at any time.
///
/// `remaining_accounts` must contain `2 * etf.component_count` accounts ordered as pairs:
///   [user_component_ata_0, vault_0, user_component_ata_1, vault_1, ...]
#[derive(Accounts)]
pub struct RedeemShares<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    #[account(
        mut,
        seeds = [ETF_SEED, &etf.etf_id.to_le_bytes()],
        bump = etf.bump,
    )]
    pub etf: Box<Account<'info, EtfBasket>>,

    #[account(
        mut,
        seeds = [ETF_MINT_SEED, etf.key().as_ref()],
        bump = etf.etf_mint_bump,
        address = etf.etf_mint,
    )]
    pub etf_mint: Account<'info, Mint>,

    #[account(
        mut,
        token::mint = etf_mint,
        token::authority = user,
    )]
    pub user_etf_account: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub token_2022_program: Program<'info, Token2022>,
}

pub fn handle_redeem_shares<'info>(
    ctx: Context<'info, RedeemShares<'info>>,
    shares: u64,
) -> Result<()> {
    let etf = &ctx.accounts.etf;

    require!(etf.finalized, LairedError::EtfNotFinalized);
    require!(shares > 0, LairedError::ZeroShares);
    require!(
        shares <= etf.total_shares,
        LairedError::InsufficientTotalShares
    );

    let component_count = etf.component_count as usize;
    require!(
        ctx.remaining_accounts.len() == component_count * 2,
        LairedError::InvalidRemainingAccounts
    );

    // 1. Burn user's ETF shares first.
    let burn_accounts = Burn {
        mint: ctx.accounts.etf_mint.to_account_info(),
        from: ctx.accounts.user_etf_account.to_account_info(),
        authority: ctx.accounts.user.to_account_info(),
    };
    token::burn(
        CpiContext::new(ctx.accounts.token_program.key(), burn_accounts),
        shares,
    )?;

    // 2. Release exact 1:1 underlying components from custody vaults to user ATAs.
    let etf_id_bytes = etf.etf_id.to_le_bytes();
    let signer_seeds: &[&[&[u8]]] = &[&[ETF_SEED, &etf_id_bytes, &[etf.bump]]];

    for i in 0..component_count {
        let component = etf.components[i];
        let user_ata = &ctx.remaining_accounts[i * 2];
        let vault = &ctx.remaining_accounts[i * 2 + 1];

        require_keys_eq!(vault.key(), component.vault, LairedError::InvalidVaultAccount);
        require!(
            user_ata.is_writable && vault.is_writable,
            LairedError::AccountNotWritable
        );

        let amount = compute_component_amount(shares, component.units_per_share)?;

        transfer_component_tokens(
            vault.owner,
            vault.to_account_info(),
            user_ata.to_account_info(),
            ctx.accounts.etf.to_account_info(),
            &ctx.accounts.token_program,
            &ctx.accounts.token_2022_program,
            signer_seeds,
            amount,
        )?;
    }

    // 3. Decrement tracked circulating share supply.
    let etf_mut = &mut ctx.accounts.etf;
    etf_mut.total_shares = etf_mut
        .total_shares
        .checked_sub(shares)
        .ok_or(LairedError::MathOverflow)?;

    emit!(SharesRedeemed {
        etf: etf_mut.key(),
        etf_id: etf_mut.etf_id,
        user: ctx.accounts.user.key(),
        shares_burned: shares,
        new_total_shares: etf_mut.total_shares,
    });

    Ok(())
}

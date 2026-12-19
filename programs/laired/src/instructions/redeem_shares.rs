use anchor_lang::prelude::*;
use anchor_spl::token::{self, Burn, Mint, Token, TokenAccount};
use anchor_spl::token_2022::Token2022;

use crate::errors::LairedError;
use crate::events::SharesRedeemed;
use crate::math::compute_component_amount;
use crate::state::{EtfBasket, ETF_MINT_SEED, ETF_SEED};
use crate::token2022::{
    read_token_account_amount, transfer_component_tokens, transfer_component_tokens_checked,
};

/// Burns `shares` ETF tokens and releases exact 1:1 underlying components from custody vaults.
/// Supports mixed classic SPL Token and validated Token-2022 components.
///
/// UNCONDITIONAL REDEEMABILITY: This instruction NEVER checks `mint_paused` or
/// `global_mint_paused`. Any share holder can always redeem at any time.
///
/// `remaining_accounts` layout:
/// - Strict Trustless baskets (`allow_issuer_controlled == false`):
///   - `2 * component_count`: [user_ata_0, vault_0, ...], OR
///   - `3 * component_count`: [user_ata_0, vault_0, mint_0, ...] (`transfer_checked`)
/// - Regulated RWA baskets (`allow_issuer_controlled == true`):
///   - `3 * component_count`: [user_ata_0, vault_0, mint_0, ...] (`transfer_checked`)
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
    let use_checked = ctx.remaining_accounts.len() == component_count * 3;
    require!(
        use_checked
            || (!etf.allow_issuer_controlled
                && ctx.remaining_accounts.len() == component_count * 2),
        LairedError::InvalidRemainingAccounts
    );
    let stride = if use_checked { 3 } else { 2 };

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

    // 2. Release exact 1:1 underlying components from custody vaults to user ATAs,
    //    asserting exact raw u64 vault balance delta on every transfer.
    let etf_id_bytes = etf.etf_id.to_le_bytes();
    let signer_seeds: &[&[&[u8]]] = &[&[ETF_SEED, &etf_id_bytes, &[etf.bump]]];

    for i in 0..component_count {
        let component = etf.components[i];
        let user_ata = &ctx.remaining_accounts[i * stride];
        let vault = &ctx.remaining_accounts[i * stride + 1];

        require_keys_eq!(vault.key(), component.vault, LairedError::InvalidVaultAccount);
        require!(
            user_ata.is_writable && vault.is_writable,
            LairedError::AccountNotWritable
        );

        let amount = compute_component_amount(shares, component.units_per_share)?;
        let vault_before = read_token_account_amount(vault)?;

        if use_checked {
            let mint = &ctx.remaining_accounts[i * stride + 2];
            require_keys_eq!(
                mint.key(),
                component.mint,
                LairedError::InvalidComponentMintAccount
            );
            transfer_component_tokens_checked(
                vault.owner,
                vault.to_account_info(),
                mint.to_account_info(),
                user_ata.to_account_info(),
                ctx.accounts.etf.to_account_info(),
                &ctx.accounts.token_program,
                &ctx.accounts.token_2022_program,
                signer_seeds,
                amount,
                component.decimals,
            )?;
        } else {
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

        let vault_after = read_token_account_amount(vault)?;
        require!(
            vault_before.checked_sub(vault_after) == Some(amount),
            LairedError::BackingInvariantViolated
        );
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

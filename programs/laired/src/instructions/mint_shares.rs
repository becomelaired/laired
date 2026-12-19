use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, MintTo, Token, TokenAccount};
use anchor_spl::token_2022::Token2022;

use crate::errors::LairedError;
use crate::events::SharesMinted;
use crate::math::{compute_component_amount, compute_mint_split};
use crate::state::{EtfBasket, ProtocolConfig, ETF_MINT_SEED, ETF_SEED, PROTOCOL_SEED};
use crate::token2022::{
    read_token_account_amount, transfer_component_tokens, transfer_component_tokens_checked,
};

/// Mints `shares` ETF tokens backed 1:1 by exact underlying component deposits.
/// Supports mixed classic SPL Token and validated Token-2022 components.
///
/// `remaining_accounts` layout:
/// - Strict Trustless baskets (`allow_issuer_controlled == false`):
///   - `2 * component_count`: [user_ata_0, vault_0, ...] (legacy `transfer`), OR
///   - `3 * component_count`: [user_ata_0, vault_0, mint_0, ...] (`transfer_checked`)
/// - Regulated RWA baskets (`allow_issuer_controlled == true`):
///   - `3 * component_count`: [user_ata_0, vault_0, mint_0, ...] (`transfer_checked`)
#[derive(Accounts)]
pub struct MintShares<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    #[account(
        seeds = [PROTOCOL_SEED],
        bump = protocol_config.bump,
    )]
    pub protocol_config: Account<'info, ProtocolConfig>,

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

    /// Treasury ETF token account receiving protocol mint fee shares when fee_shares > 0.
    #[account(
        mut,
        token::mint = etf_mint,
        constraint = treasury_etf_account.owner == protocol_config.treasury @ LairedError::InvalidTreasuryAccount,
    )]
    pub treasury_etf_account: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub token_2022_program: Program<'info, Token2022>,
}

pub fn handle_mint_shares<'info>(
    ctx: Context<'info, MintShares<'info>>,
    shares: u64,
) -> Result<()> {
    let config = &ctx.accounts.protocol_config;
    let etf = &ctx.accounts.etf;

    require!(etf.finalized, LairedError::EtfNotFinalized);
    require!(shares > 0, LairedError::ZeroShares);
    require!(
        !config.global_mint_paused && !etf.mint_paused,
        LairedError::MintPaused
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

    // 1. Transfer exact 1:1 backing of every component from user ATAs into custody vaults,
    //    asserting exact raw u64 vault balance delta on every transfer.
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
                user_ata.to_account_info(),
                mint.to_account_info(),
                vault.to_account_info(),
                ctx.accounts.user.to_account_info(),
                &ctx.accounts.token_program,
                &ctx.accounts.token_2022_program,
                &[],
                amount,
                component.decimals,
            )?;
        } else {
            transfer_component_tokens(
                vault.owner,
                user_ata.to_account_info(),
                vault.to_account_info(),
                ctx.accounts.user.to_account_info(),
                &ctx.accounts.token_program,
                &ctx.accounts.token_2022_program,
                &[],
                amount,
            )?;
        }

        let vault_after = read_token_account_amount(vault)?;
        require!(
            vault_after.checked_sub(vault_before) == Some(amount),
            LairedError::BackingInvariantViolated
        );
    }

    // 2. Mint shares (user_shares + fee_shares == shares), preserving strict 1:1 backing.
    let (user_shares, fee_shares) = compute_mint_split(shares, etf.mint_fee_bps)?;

    let etf_id_bytes = etf.etf_id.to_le_bytes();
    let signer_seeds: &[&[&[u8]]] = &[&[ETF_SEED, &etf_id_bytes, &[etf.bump]]];

    let mint_to_user = MintTo {
        mint: ctx.accounts.etf_mint.to_account_info(),
        to: ctx.accounts.user_etf_account.to_account_info(),
        authority: ctx.accounts.etf.to_account_info(),
    };
    token::mint_to(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            mint_to_user,
            signer_seeds,
        ),
        user_shares,
    )?;

    if fee_shares > 0 {
        let mint_to_treasury = MintTo {
            mint: ctx.accounts.etf_mint.to_account_info(),
            to: ctx.accounts.treasury_etf_account.to_account_info(),
            authority: ctx.accounts.etf.to_account_info(),
        };
        token::mint_to(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                mint_to_treasury,
                signer_seeds,
            ),
            fee_shares,
        )?;
    }

    // 3. Update tracked circulating share supply.
    let etf_mut = &mut ctx.accounts.etf;
    etf_mut.total_shares = etf_mut
        .total_shares
        .checked_add(shares)
        .ok_or(LairedError::MathOverflow)?;

    emit!(SharesMinted {
        etf: etf_mut.key(),
        etf_id: etf_mut.etf_id,
        user: ctx.accounts.user.key(),
        total_shares_minted: shares,
        user_shares,
        fee_shares,
        new_total_shares: etf_mut.total_shares,
    });

    Ok(())
}

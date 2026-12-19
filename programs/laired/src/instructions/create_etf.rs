use anchor_lang::prelude::*;
use anchor_spl::token::{Mint as SplMint, Token};
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};

use crate::errors::LairedError;
use crate::events::{ComponentAdded, EtfCreated, EtfFinalized};
use crate::state::{
    EtfBasket, EtfComponent, ProtocolConfig, ETF_MINT_SEED, ETF_SEED, ETF_SHARE_DECIMALS,
    MAX_COMPONENTS, MAX_NAME_LEN, MAX_SYMBOL_LEN, PROTOCOL_SEED, VAULT_SEED,
};
use crate::token2022::validate_component_mint;

#[derive(Accounts)]
#[instruction(etf_id: u64)]
pub struct CreateEtf<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    #[account(
        mut,
        seeds = [PROTOCOL_SEED],
        bump = protocol_config.bump,
    )]
    pub protocol_config: Account<'info, ProtocolConfig>,

    #[account(
        init,
        payer = creator,
        space = 8 + EtfBasket::INIT_SPACE,
        seeds = [ETF_SEED, &etf_id.to_le_bytes()],
        bump,
    )]
    pub etf: Box<Account<'info, EtfBasket>>,

    #[account(
        init,
        payer = creator,
        mint::decimals = ETF_SHARE_DECIMALS,
        mint::authority = etf,
        seeds = [ETF_MINT_SEED, etf.key().as_ref()],
        bump,
    )]
    pub etf_mint: Account<'info, SplMint>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

pub fn handle_create_etf(
    ctx: Context<CreateEtf>,
    etf_id: u64,
    name: String,
    symbol: String,
    mint_fee_bps: u16,
    allow_issuer_controlled: bool,
) -> Result<()> {
    require!(
        !name.is_empty() && name.len() <= MAX_NAME_LEN,
        LairedError::InvalidName
    );
    require!(
        !symbol.is_empty() && symbol.len() <= MAX_SYMBOL_LEN,
        LairedError::InvalidSymbol
    );
    require!(
        mint_fee_bps <= ctx.accounts.protocol_config.max_mint_fee_bps,
        LairedError::FeeTooHigh
    );

    let etf = &mut ctx.accounts.etf;
    etf.etf_id = etf_id;
    etf.creator = ctx.accounts.creator.key();
    etf.name = name.clone();
    etf.symbol = symbol.clone();
    etf.etf_mint = ctx.accounts.etf_mint.key();
    etf.total_shares = 0;
    etf.mint_fee_bps = mint_fee_bps;
    etf.mint_paused = false;
    etf.finalized = false;
    etf.component_count = 0;
    etf.components = [EtfComponent::default(); MAX_COMPONENTS];
    etf.etf_mint_bump = ctx.bumps.etf_mint;
    etf.bump = ctx.bumps.etf;
    etf.allow_issuer_controlled = allow_issuer_controlled;

    let config = &mut ctx.accounts.protocol_config;
    config.etf_count = config
        .etf_count
        .checked_add(1)
        .ok_or(LairedError::MathOverflow)?;

    emit!(EtfCreated {
        etf: etf.key(),
        etf_id,
        creator: etf.creator,
        etf_mint: etf.etf_mint,
        name,
        symbol,
        mint_fee_bps,
        allow_issuer_controlled,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct AddComponent<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    #[account(
        mut,
        has_one = creator @ LairedError::Unauthorized,
        seeds = [ETF_SEED, &etf.etf_id.to_le_bytes()],
        bump = etf.bump,
    )]
    pub etf: Box<Account<'info, EtfBasket>>,

    #[account(
        mint::token_program = token_program,
    )]
    pub component_mint: InterfaceAccount<'info, Mint>,

    #[account(
        init,
        payer = creator,
        token::mint = component_mint,
        token::authority = etf,
        token::token_program = token_program,
        seeds = [VAULT_SEED, etf.key().as_ref(), component_mint.key().as_ref()],
        bump,
    )]
    pub vault: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

pub fn handle_add_component(
    ctx: Context<AddComponent>,
    units_per_share: u64,
) -> Result<()> {
    let etf = &mut ctx.accounts.etf;
    require!(!etf.finalized, LairedError::EtfAlreadyFinalized);
    require!(units_per_share > 0, LairedError::ZeroUnitsPerShare);

    let idx = etf.component_count as usize;
    require!(idx < MAX_COMPONENTS, LairedError::MaxComponentsReached);

    let mint_key = ctx.accounts.component_mint.key();
    require!(mint_key != etf.etf_mint, LairedError::InvalidComponentMint);
    require!(
        !etf.has_component_mint(&mint_key),
        LairedError::DuplicateComponentMint
    );

    // Enforce 1:1 custody safety on Token-2022 mint extensions according to the basket's
    // explicit safety tier (strict trustless by default; opt-in Regulated RWA mode when set).
    validate_component_mint(
        &ctx.accounts.component_mint.to_account_info(),
        etf.allow_issuer_controlled,
    )?;

    let vault_key = ctx.accounts.vault.key();
    let decimals = ctx.accounts.component_mint.decimals;

    etf.components[idx] = EtfComponent {
        mint: mint_key,
        vault: vault_key,
        units_per_share,
        decimals,
        bump: ctx.bumps.vault,
    };
    etf.component_count = etf
        .component_count
        .checked_add(1)
        .ok_or(LairedError::MathOverflow)?;

    emit!(ComponentAdded {
        etf: etf.key(),
        etf_id: etf.etf_id,
        index: idx as u8,
        mint: mint_key,
        vault: vault_key,
        units_per_share,
        decimals,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct FinalizeEtf<'info> {
    pub creator: Signer<'info>,

    #[account(
        mut,
        has_one = creator @ LairedError::Unauthorized,
        seeds = [ETF_SEED, &etf.etf_id.to_le_bytes()],
        bump = etf.bump,
    )]
    pub etf: Box<Account<'info, EtfBasket>>,
}

pub fn handle_finalize_etf(ctx: Context<FinalizeEtf>) -> Result<()> {
    let etf = &mut ctx.accounts.etf;
    require!(!etf.finalized, LairedError::EtfAlreadyFinalized);
    require!(etf.component_count >= 1, LairedError::EmptyBasket);

    etf.finalized = true;

    emit!(EtfFinalized {
        etf: etf.key(),
        etf_id: etf.etf_id,
        component_count: etf.component_count,
    });

    Ok(())
}

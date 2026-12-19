use anchor_lang::prelude::*;

use crate::errors::LairedError;
use crate::events::{EtfMintPauseUpdated, GlobalMintPauseUpdated, ProtocolConfigUpdated};
use crate::state::{EtfBasket, ProtocolConfig, ETF_SEED, MAX_PROTOCOL_FEE_BPS, PROTOCOL_SEED};

/// Pauses or unpauses minting for a single ETF.
/// Redemptions can NEVER be paused.
#[derive(Accounts)]
pub struct SetEtfMintPaused<'info> {
    pub caller: Signer<'info>,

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
}

pub fn handle_set_etf_mint_paused(ctx: Context<SetEtfMintPaused>, paused: bool) -> Result<()> {
    let caller = ctx.accounts.caller.key();
    let is_creator = caller == ctx.accounts.etf.creator;
    let is_authority = caller == ctx.accounts.protocol_config.authority;
    require!(is_creator || is_authority, LairedError::Unauthorized);

    let etf = &mut ctx.accounts.etf;
    etf.mint_paused = paused;

    emit!(EtfMintPauseUpdated {
        etf: etf.key(),
        etf_id: etf.etf_id,
        mint_paused: paused,
        updated_by: caller,
    });

    Ok(())
}

/// Pauses or unpauses minting across all ETFs globally.
/// Redemptions can NEVER be paused.
#[derive(Accounts)]
pub struct SetGlobalMintPaused<'info> {
    pub authority: Signer<'info>,

    #[account(
        mut,
        has_one = authority @ LairedError::Unauthorized,
        seeds = [PROTOCOL_SEED],
        bump = protocol_config.bump,
    )]
    pub protocol_config: Account<'info, ProtocolConfig>,
}

pub fn handle_set_global_mint_paused(
    ctx: Context<SetGlobalMintPaused>,
    paused: bool,
) -> Result<()> {
    let config = &mut ctx.accounts.protocol_config;
    config.global_mint_paused = paused;

    emit!(GlobalMintPauseUpdated {
        global_mint_paused: paused,
        updated_by: ctx.accounts.authority.key(),
    });

    Ok(())
}

/// Updates protocol authority, treasury, or max_mint_fee_bps (hard-capped <= 100 bps).
#[derive(Accounts)]
pub struct UpdateProtocolConfig<'info> {
    pub authority: Signer<'info>,

    #[account(
        mut,
        has_one = authority @ LairedError::Unauthorized,
        seeds = [PROTOCOL_SEED],
        bump = protocol_config.bump,
    )]
    pub protocol_config: Account<'info, ProtocolConfig>,
}

pub fn handle_update_protocol_config(
    ctx: Context<UpdateProtocolConfig>,
    new_authority: Option<Pubkey>,
    new_treasury: Option<Pubkey>,
    new_max_mint_fee_bps: Option<u16>,
) -> Result<()> {
    let config = &mut ctx.accounts.protocol_config;

    if let Some(fee) = new_max_mint_fee_bps {
        require!(fee <= MAX_PROTOCOL_FEE_BPS, LairedError::FeeTooHigh);
        config.max_mint_fee_bps = fee;
    }
    if let Some(treasury) = new_treasury {
        config.treasury = treasury;
    }
    if let Some(authority) = new_authority {
        config.authority = authority;
    }

    emit!(ProtocolConfigUpdated {
        authority: config.authority,
        treasury: config.treasury,
        max_mint_fee_bps: config.max_mint_fee_bps,
    });

    Ok(())
}

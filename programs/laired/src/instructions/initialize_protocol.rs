use anchor_lang::prelude::*;
use crate::errors::LairedError;
use crate::events::ProtocolInitialized;
use crate::state::{ProtocolConfig, MAX_PROTOCOL_FEE_BPS, PROTOCOL_SEED};

#[derive(Accounts)]
pub struct InitializeProtocol<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        init,
        payer = authority,
        space = 8 + ProtocolConfig::INIT_SPACE,
        seeds = [PROTOCOL_SEED],
        bump,
    )]
    pub protocol_config: Account<'info, ProtocolConfig>,

    pub system_program: Program<'info, System>,
}

pub fn handle_initialize_protocol(
    ctx: Context<InitializeProtocol>,
    treasury: Pubkey,
    max_mint_fee_bps: u16,
) -> Result<()> {
    require!(max_mint_fee_bps <= MAX_PROTOCOL_FEE_BPS, LairedError::FeeTooHigh);

    let config = &mut ctx.accounts.protocol_config;
    config.authority = ctx.accounts.authority.key();
    config.treasury = treasury;
    config.max_mint_fee_bps = max_mint_fee_bps;
    config.global_mint_paused = false;
    config.etf_count = 0;
    config.bump = ctx.bumps.protocol_config;

    emit!(ProtocolInitialized {
        authority: config.authority,
        treasury: config.treasury,
        max_mint_fee_bps: config.max_mint_fee_bps,
    });

    Ok(())
}

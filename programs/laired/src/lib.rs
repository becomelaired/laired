pub mod errors;
pub mod events;
pub mod instructions;
pub mod math;
pub mod state;
pub mod token2022;

#[cfg(test)]
mod fuzz;

use anchor_lang::prelude::*;

pub use errors::*;
pub use events::*;
pub use instructions::*;
pub use math::*;
pub use state::*;
pub use token2022::*;

declare_id!("2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg");

#[program]
pub mod laired {
    use super::*;

    pub fn initialize_protocol(
        ctx: Context<InitializeProtocol>,
        treasury: Pubkey,
        max_mint_fee_bps: u16,
    ) -> Result<()> {
        instructions::initialize_protocol::handle_initialize_protocol(
            ctx,
            treasury,
            max_mint_fee_bps,
        )
    }

    pub fn create_etf(
        ctx: Context<CreateEtf>,
        etf_id: u64,
        name: String,
        symbol: String,
        mint_fee_bps: u16,
        allow_issuer_controlled: bool,
    ) -> Result<()> {
        instructions::create_etf::handle_create_etf(
            ctx,
            etf_id,
            name,
            symbol,
            mint_fee_bps,
            allow_issuer_controlled,
        )
    }

    pub fn add_component(ctx: Context<AddComponent>, units_per_share: u64) -> Result<()> {
        instructions::create_etf::handle_add_component(ctx, units_per_share)
    }

    pub fn finalize_etf(ctx: Context<FinalizeEtf>) -> Result<()> {
        instructions::create_etf::handle_finalize_etf(ctx)
    }

    pub fn mint_shares<'info>(
        ctx: Context<'info, MintShares<'info>>,
        shares: u64,
    ) -> Result<()> {
        instructions::mint_shares::handle_mint_shares(ctx, shares)
    }

    pub fn redeem_shares<'info>(
        ctx: Context<'info, RedeemShares<'info>>,
        shares: u64,
    ) -> Result<()> {
        instructions::redeem_shares::handle_redeem_shares(ctx, shares)
    }

    pub fn set_etf_mint_paused(ctx: Context<SetEtfMintPaused>, paused: bool) -> Result<()> {
        instructions::admin::handle_set_etf_mint_paused(ctx, paused)
    }

    pub fn set_global_mint_paused(ctx: Context<SetGlobalMintPaused>, paused: bool) -> Result<()> {
        instructions::admin::handle_set_global_mint_paused(ctx, paused)
    }

    pub fn update_protocol_config(
        ctx: Context<UpdateProtocolConfig>,
        new_authority: Option<Pubkey>,
        new_treasury: Option<Pubkey>,
        new_max_mint_fee_bps: Option<u16>,
    ) -> Result<()> {
        instructions::admin::handle_update_protocol_config(
            ctx,
            new_authority,
            new_treasury,
            new_max_mint_fee_bps,
        )
    }
}

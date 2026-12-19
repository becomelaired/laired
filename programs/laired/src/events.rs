use anchor_lang::prelude::*;

#[event]
pub struct ProtocolInitialized {
    pub authority: Pubkey,
    pub treasury: Pubkey,
    pub max_mint_fee_bps: u16,
}

#[event]
pub struct ProtocolConfigUpdated {
    pub authority: Pubkey,
    pub treasury: Pubkey,
    pub max_mint_fee_bps: u16,
}

#[event]
pub struct EtfCreated {
    pub etf: Pubkey,
    pub etf_id: u64,
    pub creator: Pubkey,
    pub etf_mint: Pubkey,
    pub name: String,
    pub symbol: String,
    pub mint_fee_bps: u16,
    pub allow_issuer_controlled: bool,
}

#[event]
pub struct ComponentAdded {
    pub etf: Pubkey,
    pub etf_id: u64,
    pub index: u8,
    pub mint: Pubkey,
    pub vault: Pubkey,
    pub units_per_share: u64,
    pub decimals: u8,
}

#[event]
pub struct EtfFinalized {
    pub etf: Pubkey,
    pub etf_id: u64,
    pub component_count: u8,
}

#[event]
pub struct SharesMinted {
    pub etf: Pubkey,
    pub etf_id: u64,
    pub user: Pubkey,
    pub total_shares_minted: u64,
    pub user_shares: u64,
    pub fee_shares: u64,
    pub new_total_shares: u64,
}

#[event]
pub struct SharesRedeemed {
    pub etf: Pubkey,
    pub etf_id: u64,
    pub user: Pubkey,
    pub shares_burned: u64,
    pub new_total_shares: u64,
}

#[event]
pub struct EtfMintPauseUpdated {
    pub etf: Pubkey,
    pub etf_id: u64,
    pub mint_paused: bool,
    pub updated_by: Pubkey,
}

#[event]
pub struct GlobalMintPauseUpdated {
    pub global_mint_paused: bool,
    pub updated_by: Pubkey,
}

use anchor_lang::prelude::*;

pub const PROTOCOL_SEED: &[u8] = b"protocol";
pub const ETF_SEED: &[u8] = b"etf";
pub const ETF_MINT_SEED: &[u8] = b"etf_mint";
pub const VAULT_SEED: &[u8] = b"vault";

pub const MAX_COMPONENTS: usize = 8;
pub const MAX_PROTOCOL_FEE_BPS: u16 = 100; // Hard cap: 1.00%
pub const BPS_DENOMINATOR: u128 = 10_000;
pub const ETF_SHARE_DECIMALS: u8 = 6;
pub const MAX_NAME_LEN: usize = 48;
pub const MAX_SYMBOL_LEN: usize = 12;

#[account]
#[derive(InitSpace)]
pub struct ProtocolConfig {
    pub authority: Pubkey,
    pub treasury: Pubkey,
    pub max_mint_fee_bps: u16,
    pub global_mint_paused: bool,
    pub etf_count: u64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, Default, PartialEq, Eq, InitSpace)]
pub struct EtfComponent {
    pub mint: Pubkey,
    pub vault: Pubkey,
    /// Exact raw base units of this component SPL token backing 1 raw share unit of etf_mint.
    /// Since ETF shares have 6 decimals, 1 whole UI ETF share requires 10^6 * units_per_share raw base units.
    pub units_per_share: u64,
    pub decimals: u8,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct EtfBasket {
    pub etf_id: u64,
    pub creator: Pubkey,
    #[max_len(48)]
    pub name: String,
    #[max_len(12)]
    pub symbol: String,
    pub etf_mint: Pubkey,
    pub total_shares: u64,
    pub mint_fee_bps: u16,
    pub mint_paused: bool,
    pub finalized: bool,
    pub component_count: u8,
    pub components: [EtfComponent; MAX_COMPONENTS],
    pub etf_mint_bump: u8,
    pub bump: u8,
    /// Explicit per-basket opt-in for Regulated RWA Token-2022 assets carrying issuer-control
    /// extensions (e.g. Backed xStocks NVDAx/TSLAx/SPYx and Paxos PAXG).
    /// Default is false (Strict Trustless 1:1 mode).
    pub allow_issuer_controlled: bool,
}

impl EtfBasket {
    pub fn active_components(&self) -> &[EtfComponent] {
        &self.components[..self.component_count as usize]
    }

    pub fn has_component_mint(&self, mint: &Pubkey) -> bool {
        self.active_components().iter().any(|c| &c.mint == mint)
    }
}

use anchor_lang::prelude::*;

#[error_code]
pub enum LairedError {
    #[msg("Unauthorized caller for this operation")]
    Unauthorized,
    #[msg("Mint fee basis points exceeds protocol maximum (100 bps)")]
    FeeTooHigh,
    #[msg("ETF name must be between 1 and 48 bytes")]
    InvalidName,
    #[msg("ETF symbol must be between 1 and 12 bytes")]
    InvalidSymbol,
    #[msg("Component units_per_share must be greater than zero")]
    ZeroUnitsPerShare,
    #[msg("ETF basket already has the maximum number of components (8)")]
    MaxComponentsReached,
    #[msg("Duplicate component mint in ETF basket")]
    DuplicateComponentMint,
    #[msg("Component mint cannot be the ETF share mint itself")]
    InvalidComponentMint,
    #[msg("ETF basket is already finalized and immutable")]
    EtfAlreadyFinalized,
    #[msg("ETF basket must be finalized before minting or redeeming")]
    EtfNotFinalized,
    #[msg("ETF basket must have at least one component before finalization")]
    EmptyBasket,
    #[msg("Share amount must be greater than zero")]
    ZeroShares,
    #[msg("Minting is currently paused for this ETF or globally")]
    MintPaused,
    #[msg("Insufficient total shares in circulation for redemption")]
    InsufficientTotalShares,
    #[msg("Remaining accounts count must equal 2 * component_count")]
    InvalidRemainingAccounts,
    #[msg("Vault account does not match ETF component custody vault PDA")]
    InvalidVaultAccount,
    #[msg("Vault account must be writable")]
    AccountNotWritable,
    #[msg("Treasury ETF token account owner or mint mismatch")]
    InvalidTreasuryAccount,
    #[msg("Arithmetic overflow or underflow")]
    MathOverflow,
    #[msg("Custody vault balance violates 1:1 backing invariant")]
    BackingInvariantViolated,
    #[msg("Token-2022 mint carries an extension that violates 1:1 custody safety")]
    UnsupportedTokenExtension,
    #[msg("Account is not owned by a supported SPL token program")]
    InvalidTokenProgram,
    #[msg("Component mint account in remaining accounts does not match ETF component mint")]
    InvalidComponentMintAccount,
}

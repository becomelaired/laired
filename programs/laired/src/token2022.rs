use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token};
use anchor_spl::token_2022::{
    spl_token_2022::{
        self,
        extension::{
            default_account_state::DefaultAccountState,
            pausable::PausableConfig,
            transfer_fee::TransferFeeConfig,
            transfer_hook::TransferHook,
            BaseStateWithExtensions, ExtensionType, StateWithExtensions,
        },
        state::{AccountState, Mint as Spl2022Mint},
    },
    Token2022,
};

use crate::errors::LairedError;

/// Parsed Token-2022 mint extension parameters inspected at `add_component`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct MintExtensionAudit {
    pub default_state_frozen: bool,
    pub has_nonzero_transfer_fee: bool,
    pub has_active_transfer_hook: bool,
    pub is_paused: bool,
}

/// Returns true iff a Token-2022 mint extension is strictly benign for 1:1 trustless custody vaults.
///
/// Allowed extensions only affect metadata, grouping, UI display scaling, or closing a
/// zero-supply mint; none of them can skim transfers, seize vault balances, trap funds,
/// or execute arbitrary CPIs during redemption.
pub fn is_safe_mint_extension(ext: ExtensionType, default_state_frozen: bool) -> bool {
    match ext {
        ExtensionType::MetadataPointer
        | ExtensionType::TokenMetadata
        | ExtensionType::GroupPointer
        | ExtensionType::TokenGroup
        | ExtensionType::GroupMemberPointer
        | ExtensionType::TokenGroupMember
        | ExtensionType::ScaledUiAmount
        | ExtensionType::InterestBearingConfig
        | ExtensionType::MintCloseAuthority => true,
        ExtensionType::DefaultAccountState => !default_state_frozen,
        _ => false,
    }
}

/// Returns true iff a Token-2022 mint extension is permitted in opt-in Regulated RWA mode
/// (`allow_issuer_controlled == true`).
///
/// Regulated RWA mode permits the audited issuer-control extensions carried by real Solana
/// mainnet tokenized equities (Backed xStocks: NVDAx, TSLAx, SPYx, QQQx, COINx, AAPLx, MSTRx)
/// and regulated commodities (Paxos PAXG):
/// - PermanentDelegate (regulated issuer compliance/recovery authority)
/// - Pausable when currently unpaused (regulated market-halt/compliance control)
/// - ConfidentialTransferMint (dormant on standard non-confidential vault PDAs)
/// - TransferHook ONLY when `program_id == None` (inactive placeholder, zero CPIs)
/// - TransferFeeConfig / ConfidentialTransferFeeConfig ONLY when both older and newer
///   transfer fee basis points are 0 (exact 1:1 u64 transfer, also verified at runtime in
///   `mint_shares` / `redeem_shares` via exact pre/post vault balance delta assertions)
///
/// Accounting-breaking or fund-trapping configurations remain HARD-REJECTED in BOTH modes:
/// - Any non-zero TransferFeeConfig (`transfer_fee_basis_points > 0`)
/// - Any active TransferHook (`program_id.is_some()`)
/// - NonTransferable
/// - DefaultAccountState initialized to Frozen
/// - ConfidentialMintBurn
/// - Pausable when currently paused
pub fn is_regulated_rwa_mint_extension(ext: ExtensionType, audit: MintExtensionAudit) -> bool {
    if is_safe_mint_extension(ext, audit.default_state_frozen) {
        return true;
    }
    match ext {
        ExtensionType::PermanentDelegate | ExtensionType::ConfidentialTransferMint => true,
        ExtensionType::Pausable => !audit.is_paused,
        ExtensionType::TransferHook => !audit.has_active_transfer_hook,
        ExtensionType::TransferFeeConfig | ExtensionType::ConfidentialTransferFeeConfig => {
            !audit.has_nonzero_transfer_fee
        }
        _ => false,
    }
}

/// Validates a slice of Token-2022 mint extensions against Laired's strict 1:1 trustless policy.
pub fn validate_extension_list(
    extensions: &[ExtensionType],
    default_state_frozen: bool,
) -> Result<()> {
    validate_extension_list_with_mode(
        extensions,
        MintExtensionAudit {
            default_state_frozen,
            ..MintExtensionAudit::default()
        },
        false,
    )
}

/// Validates a slice of Token-2022 mint extensions against either Strict Trustless mode
/// (`allow_issuer_controlled == false`) or opt-in Regulated RWA mode (`allow_issuer_controlled == true`).
pub fn validate_extension_list_with_mode(
    extensions: &[ExtensionType],
    audit: MintExtensionAudit,
    allow_issuer_controlled: bool,
) -> Result<()> {
    for &ext in extensions {
        let allowed = if allow_issuer_controlled {
            is_regulated_rwa_mint_extension(ext, audit)
        } else {
            is_safe_mint_extension(ext, audit.default_state_frozen)
        };
        require!(allowed, LairedError::UnsupportedTokenExtension);
    }
    Ok(())
}

/// Validates that a component mint is either a classic SPL Token mint or a Token-2022 mint
/// carrying only extensions allowed by the basket's safety mode.
pub fn validate_component_mint(
    mint_info: &AccountInfo,
    allow_issuer_controlled: bool,
) -> Result<()> {
    if mint_info.owner == &anchor_spl::token::ID {
        return Ok(());
    }
    if mint_info.owner != &spl_token_2022::ID {
        return Err(LairedError::InvalidTokenProgram.into());
    }

    let data = mint_info.try_borrow_data()?;
    let mint_state = StateWithExtensions::<Spl2022Mint>::unpack(&data)
        .map_err(|_| error!(LairedError::InvalidComponentMint))?;
    let extensions = mint_state
        .get_extension_types()
        .map_err(|_| error!(LairedError::UnsupportedTokenExtension))?;

    let default_state_frozen = match mint_state.get_extension::<DefaultAccountState>() {
        Ok(das) => das.state == u8::from(AccountState::Frozen),
        Err(_) => false,
    };

    let has_nonzero_transfer_fee = match mint_state.get_extension::<TransferFeeConfig>() {
        Ok(tfc) => {
            u16::from(tfc.older_transfer_fee.transfer_fee_basis_points) > 0
                || u16::from(tfc.newer_transfer_fee.transfer_fee_basis_points) > 0
        }
        Err(_) => false,
    };

    let has_active_transfer_hook = match mint_state.get_extension::<TransferHook>() {
        Ok(hook) => Option::<Pubkey>::from(hook.program_id).is_some(),
        Err(_) => false,
    };

    let is_paused = match mint_state.get_extension::<PausableConfig>() {
        Ok(pausable) => bool::from(pausable.paused),
        Err(_) => false,
    };

    let audit = MintExtensionAudit {
        default_state_frozen,
        has_nonzero_transfer_fee,
        has_active_transfer_hook,
        is_paused,
    };

    validate_extension_list_with_mode(&extensions, audit, allow_issuer_controlled)
}

/// Reads the exact raw `u64` token balance from a classic SPL Token or Token-2022 account.
/// Both programs store `amount: u64` (little-endian) at byte offsets `64..72`.
pub fn read_token_account_amount(account: &AccountInfo) -> Result<u64> {
    let data = account.try_borrow_data()?;
    require!(data.len() >= 72, LairedError::InvalidVaultAccount);
    let bytes: [u8; 8] = data[64..72]
        .try_into()
        .map_err(|_| error!(LairedError::InvalidVaultAccount))?;
    Ok(u64::from_le_bytes(bytes))
}

/// Transfers exact raw base units of a component token via legacy 2-account `transfer`
/// (classic SPL Token or strict Token-2022 without mint-required extensions).
#[allow(deprecated)]
pub fn transfer_component_tokens<'info>(
    vault_owner: &Pubkey,
    from: AccountInfo<'info>,
    to: AccountInfo<'info>,
    authority: AccountInfo<'info>,
    token_program: &Program<'info, Token>,
    token_2022_program: &Program<'info, Token2022>,
    signer_seeds: &[&[&[u8]]],
    amount: u64,
) -> Result<()> {
    if *vault_owner == token_program.key() {
        let accounts = token::Transfer {
            from,
            to,
            authority,
        };
        let cpi_ctx = if signer_seeds.is_empty() {
            CpiContext::new(token_program.key(), accounts)
        } else {
            CpiContext::new_with_signer(token_program.key(), accounts, signer_seeds)
        };
        token::transfer(cpi_ctx, amount)
    } else if *vault_owner == token_2022_program.key() {
        let accounts = anchor_spl::token_2022::Transfer {
            from,
            to,
            authority,
        };
        let cpi_ctx = if signer_seeds.is_empty() {
            CpiContext::new(token_2022_program.key(), accounts)
        } else {
            CpiContext::new_with_signer(token_2022_program.key(), accounts, signer_seeds)
        };
        anchor_spl::token_2022::transfer(cpi_ctx, amount)
    } else {
        Err(LairedError::InvalidTokenProgram.into())
    }
}

/// Transfers exact raw base units of a component token via `transfer_checked` (3 accounts per
/// component: source, dest, mint). Required by Token-2022 for mints carrying TransferFeeConfig,
/// TransferHook, or Pausable extensions (such as Backed xStocks and Paxos PAXG).
pub fn transfer_component_tokens_checked<'info>(
    vault_owner: &Pubkey,
    from: AccountInfo<'info>,
    mint: AccountInfo<'info>,
    to: AccountInfo<'info>,
    authority: AccountInfo<'info>,
    token_program: &Program<'info, Token>,
    token_2022_program: &Program<'info, Token2022>,
    signer_seeds: &[&[&[u8]]],
    amount: u64,
    decimals: u8,
) -> Result<()> {
    if *vault_owner == token_program.key() {
        let accounts = token::TransferChecked {
            from,
            mint,
            to,
            authority,
        };
        let cpi_ctx = if signer_seeds.is_empty() {
            CpiContext::new(token_program.key(), accounts)
        } else {
            CpiContext::new_with_signer(token_program.key(), accounts, signer_seeds)
        };
        token::transfer_checked(cpi_ctx, amount, decimals)
    } else if *vault_owner == token_2022_program.key() {
        let accounts = anchor_spl::token_2022::TransferChecked {
            from,
            mint,
            to,
            authority,
        };
        let cpi_ctx = if signer_seeds.is_empty() {
            CpiContext::new(token_2022_program.key(), accounts)
        } else {
            CpiContext::new_with_signer(token_2022_program.key(), accounts, signer_seeds)
        };
        anchor_spl::token_2022::transfer_checked(cpi_ctx, amount, decimals)
    } else {
        Err(LairedError::InvalidTokenProgram.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_benign_token2022_extensions() {
        let benign = [
            ExtensionType::MetadataPointer,
            ExtensionType::TokenMetadata,
            ExtensionType::GroupPointer,
            ExtensionType::TokenGroup,
            ExtensionType::GroupMemberPointer,
            ExtensionType::TokenGroupMember,
            ExtensionType::ScaledUiAmount,
            ExtensionType::InterestBearingConfig,
            ExtensionType::MintCloseAuthority,
            ExtensionType::DefaultAccountState,
        ];
        assert!(validate_extension_list(&benign, false).is_ok());
    }

    #[test]
    fn allows_empty_extension_list() {
        assert!(validate_extension_list(&[], false).is_ok());
    }

    #[test]
    fn rejects_transfer_fee_config_in_strict_mode() {
        assert!(validate_extension_list(
            &[ExtensionType::MetadataPointer, ExtensionType::TransferFeeConfig],
            false,
        )
        .is_err());
    }

    #[test]
    fn rejects_permanent_delegate_in_strict_mode() {
        assert!(validate_extension_list(&[ExtensionType::PermanentDelegate], false).is_err());
    }

    #[test]
    fn rejects_non_transferable_in_both_modes() {
        assert!(validate_extension_list(&[ExtensionType::NonTransferable], false).is_err());
        assert!(validate_extension_list_with_mode(
            &[ExtensionType::NonTransferable],
            MintExtensionAudit::default(),
            true,
        )
        .is_err());
    }

    #[test]
    fn rejects_transfer_hook_in_strict_mode() {
        assert!(validate_extension_list(&[ExtensionType::TransferHook], false).is_err());
    }

    #[test]
    fn rejects_default_account_state_frozen_in_both_modes() {
        assert!(validate_extension_list(&[ExtensionType::DefaultAccountState], true).is_err());
        assert!(validate_extension_list_with_mode(
            &[ExtensionType::DefaultAccountState],
            MintExtensionAudit {
                default_state_frozen: true,
                ..MintExtensionAudit::default()
            },
            true,
        )
        .is_err());
    }

    #[test]
    fn rejects_confidential_extensions_in_strict_mode() {
        assert!(
            validate_extension_list(&[ExtensionType::ConfidentialTransferMint], false).is_err()
        );
        assert!(
            validate_extension_list(&[ExtensionType::ConfidentialTransferFeeConfig], false)
                .is_err()
        );
        assert!(validate_extension_list(&[ExtensionType::ConfidentialMintBurn], false).is_err());
    }

    #[test]
    fn rejects_pausable_extension_in_strict_mode() {
        assert!(validate_extension_list(&[ExtensionType::Pausable], false).is_err());
    }

    #[test]
    fn regulated_rwa_allows_xstocks_profile() {
        // Exact mainnet extension set of Backed Finance xStocks (NVDAx, TSLAx, SPYx, QQQx, COINx, AAPLx, MSTRx)
        let xstock_exts = [
            ExtensionType::MetadataPointer,
            ExtensionType::PermanentDelegate,
            ExtensionType::DefaultAccountState,
            ExtensionType::ScaledUiAmount,
            ExtensionType::Pausable,
            ExtensionType::ConfidentialTransferMint,
            ExtensionType::TransferHook,
            ExtensionType::TokenMetadata,
        ];
        let audit = MintExtensionAudit {
            default_state_frozen: false,
            has_nonzero_transfer_fee: false,
            has_active_transfer_hook: false, // program_id == None on mainnet xStocks
            is_paused: false,
        };
        assert!(validate_extension_list_with_mode(&xstock_exts, audit, false).is_err());
        assert!(validate_extension_list_with_mode(&xstock_exts, audit, true).is_ok());
    }

    #[test]
    fn regulated_rwa_allows_paxg_zero_fee_profile() {
        // Exact mainnet extension set of Paxos Gold (PAXG) with 0 bps transfer fee and null transfer hook
        let paxg_exts = [
            ExtensionType::MintCloseAuthority,
            ExtensionType::PermanentDelegate,
            ExtensionType::TransferFeeConfig,
            ExtensionType::ConfidentialTransferMint,
            ExtensionType::ConfidentialTransferFeeConfig,
            ExtensionType::TransferHook,
            ExtensionType::MetadataPointer,
            ExtensionType::TokenMetadata,
        ];
        let audit = MintExtensionAudit {
            default_state_frozen: false,
            has_nonzero_transfer_fee: false, // 0 bps on mainnet PAXG
            has_active_transfer_hook: false, // program_id == None on mainnet PAXG
            is_paused: false,
        };
        assert!(validate_extension_list_with_mode(&paxg_exts, audit, false).is_err());
        assert!(validate_extension_list_with_mode(&paxg_exts, audit, true).is_ok());
    }

    #[test]
    fn regulated_rwa_still_rejects_nonzero_transfer_fee() {
        let audit = MintExtensionAudit {
            has_nonzero_transfer_fee: true,
            ..MintExtensionAudit::default()
        };
        assert!(validate_extension_list_with_mode(
            &[ExtensionType::PermanentDelegate, ExtensionType::TransferFeeConfig],
            audit,
            true,
        )
        .is_err());
    }

    #[test]
    fn regulated_rwa_still_rejects_active_transfer_hook() {
        let audit = MintExtensionAudit {
            has_active_transfer_hook: true,
            ..MintExtensionAudit::default()
        };
        assert!(validate_extension_list_with_mode(
            &[ExtensionType::PermanentDelegate, ExtensionType::TransferHook],
            audit,
            true,
        )
        .is_err());
    }

    #[test]
    fn regulated_rwa_rejects_currently_paused_mint() {
        let audit = MintExtensionAudit {
            is_paused: true,
            ..MintExtensionAudit::default()
        };
        assert!(validate_extension_list_with_mode(
            &[ExtensionType::PermanentDelegate, ExtensionType::Pausable],
            audit,
            true,
        )
        .is_err());
    }

    #[test]
    fn regulated_rwa_still_rejects_confidential_mint_burn() {
        assert!(validate_extension_list_with_mode(
            &[ExtensionType::ConfidentialMintBurn],
            MintExtensionAudit::default(),
            true,
        )
        .is_err());
    }
}

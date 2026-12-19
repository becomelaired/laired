use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token};
use anchor_spl::token_2022::{
    spl_token_2022::{
        self,
        extension::{
            default_account_state::DefaultAccountState, BaseStateWithExtensions, ExtensionType,
            StateWithExtensions,
        },
        state::{AccountState, Mint as Spl2022Mint},
    },
    Token2022,
};

use crate::errors::LairedError;

/// Returns true iff a Token-2022 mint extension is strictly benign for 1:1 custody vaults.
///
/// Allowed extensions only affect metadata, grouping, UI display scaling, or closing a
/// zero-supply mint; none of them can skim transfers, seize vault balances, trap funds,
/// or execute arbitrary CPIs during redemption.
///
/// Explicitly rejected extensions include:
/// - TransferFeeConfig (skims transfers and breaks vault_balance == total_shares * units_per_share)
/// - PermanentDelegate (allows third-party withdrawal/burn from custody vaults)
/// - NonTransferable (traps funds in custody vault and blocks redemption)
/// - TransferHook (arbitrary CPI could DoS unconditional redemption)
/// - ConfidentialTransferMint / ConfidentialTransferFeeConfig / ConfidentialMintBurn
/// - Pausable (external freeze/pause of transfers could DoS redemption)
/// - DefaultAccountState when initialized to Frozen (checked separately)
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

/// Validates a slice of Token-2022 mint extensions against Laired's strict 1:1 custody policy.
pub fn validate_extension_list(
    extensions: &[ExtensionType],
    default_state_frozen: bool,
) -> Result<()> {
    for &ext in extensions {
        require!(
            is_safe_mint_extension(ext, default_state_frozen),
            LairedError::UnsupportedTokenExtension
        );
    }
    Ok(())
}

/// Validates that a component mint is either a classic SPL Token mint or a Token-2022 mint
/// carrying only safe, non-custody-breaking extensions.
pub fn validate_component_mint(mint_info: &AccountInfo) -> Result<()> {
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

    validate_extension_list(&extensions, default_state_frozen)
}

/// Transfers exact raw base units of a component token by routing the CPI to the exact
/// SPL token program (classic SPL Token or Token-2022) that owns the custody vault.
///
/// Safe with `transfer` (2 accounts per component) because `validate_component_mint`
/// rejects `TransferFeeConfig` and `TransferHook` at `add_component`, allowing up to
/// 8-component mixed SPL + Token-2022 baskets to fit inside a single 1232-byte legacy tx.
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
    fn rejects_transfer_fee_config() {
        assert!(validate_extension_list(
            &[ExtensionType::MetadataPointer, ExtensionType::TransferFeeConfig],
            false,
        )
        .is_err());
    }

    #[test]
    fn rejects_permanent_delegate() {
        assert!(validate_extension_list(&[ExtensionType::PermanentDelegate], false).is_err());
    }

    #[test]
    fn rejects_non_transferable() {
        assert!(validate_extension_list(&[ExtensionType::NonTransferable], false).is_err());
    }

    #[test]
    fn rejects_transfer_hook() {
        assert!(validate_extension_list(&[ExtensionType::TransferHook], false).is_err());
    }

    #[test]
    fn rejects_default_account_state_frozen() {
        assert!(validate_extension_list(&[ExtensionType::DefaultAccountState], true).is_err());
    }

    #[test]
    fn rejects_confidential_extensions() {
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
    fn rejects_pausable_extension() {
        assert!(validate_extension_list(&[ExtensionType::Pausable], false).is_err());
    }
}

import Laired.Model
import Laired.Invariants

namespace Laired

/-- SPL token program standard of a component mint. -/
inductive TokenStandard where
  | classicSpl
  | token2022
  deriving Repr, DecidableEq

/-- Per-basket Token-2022 custody safety tier (mirrors `EtfBasket.allow_issuer_controlled`). -/
inductive SafetyMode where
  | strictTrustless
  | regulatedRwa
  deriving Repr, DecidableEq

/-- Token-2022 mint extensions modeled for Laired's 1:1 custody safety validator. -/
inductive Token2022Ext where
  | metadataPointer
  | tokenMetadata
  | groupPointer
  | tokenGroup
  | groupMemberPointer
  | tokenGroupMember
  | scaledUiAmount
  | interestBearingConfig
  | mintCloseAuthority
  | defaultAccountStateInitialized
  | defaultAccountStateFrozen
  | transferFeeConfig
  | transferFeeConfigZero
  | permanentDelegate
  | nonTransferable
  | transferHook
  | transferHookInactive
  | confidentialTransferMint
  | confidentialTransferFeeConfig
  | confidentialTransferFeeConfigZero
  | confidentialMintBurn
  | pausable
  | pausablePaused
  deriving Repr, DecidableEq

/-- Exact Lean mirror of `is_safe_mint_extension` in `programs/laired/src/token2022.rs`. -/
def isSafeExt : Token2022Ext → Bool
  | .metadataPointer                   => true
  | .tokenMetadata                     => true
  | .groupPointer                      => true
  | .tokenGroup                        => true
  | .groupMemberPointer                => true
  | .tokenGroupMember                  => true
  | .scaledUiAmount                    => true
  | .interestBearingConfig             => true
  | .mintCloseAuthority                => true
  | .defaultAccountStateInitialized    => true
  | .defaultAccountStateFrozen         => false
  | .transferFeeConfig                 => false
  | .transferFeeConfigZero             => false
  | .permanentDelegate                 => false
  | .nonTransferable                   => false
  | .transferHook                      => false
  | .transferHookInactive              => false
  | .confidentialTransferMint          => false
  | .confidentialTransferFeeConfig     => false
  | .confidentialTransferFeeConfigZero => false
  | .confidentialMintBurn              => false
  | .pausable                          => false
  | .pausablePaused                    => false

/-- Exact Lean mirror of `is_regulated_rwa_mint_extension` in `programs/laired/src/token2022.rs`.
    Permits audited issuer-control extensions used by real mainnet tokenized equities (Backed
    xStocks) and regulated gold (Paxos PAXG) while keeping non-zero transfer fees, active
    transfer hooks, non-transferable locks, default-frozen states, and paused mints rejected. -/
def isRegulatedRwaExt : Token2022Ext → Bool
  | .metadataPointer                   => true
  | .tokenMetadata                     => true
  | .groupPointer                      => true
  | .tokenGroup                        => true
  | .groupMemberPointer                => true
  | .tokenGroupMember                  => true
  | .scaledUiAmount                    => true
  | .interestBearingConfig             => true
  | .mintCloseAuthority                => true
  | .defaultAccountStateInitialized    => true
  | .defaultAccountStateFrozen         => false
  | .transferFeeConfig                 => false
  | .transferFeeConfigZero             => true
  | .permanentDelegate                 => true
  | .nonTransferable                   => false
  | .transferHook                      => false
  | .transferHookInactive              => true
  | .confidentialTransferMint          => true
  | .confidentialTransferFeeConfig     => false
  | .confidentialTransferFeeConfigZero => true
  | .confidentialMintBurn              => false
  | .pausable                          => true
  | .pausablePaused                    => false

/-- On-chain component mint metadata and transfer semantics. -/
structure MintSpec where
  standard             : TokenStandard
  extensions           : List Token2022Ext
  transferFeeBps       : Nat
  hasPermanentDelegate : Bool
  transferable         : Bool
  hasTransferHook      : Bool
  defaultFrozen        : Bool
  pausable             : Bool
  deriving Repr, DecidableEq

/-- Soundness link between Token-2022 runtime semantics and the mint's extension list.
    Classic SPL mints have no extensions and fixed safe transfer semantics; Token-2022 mints
    can only exhibit a dangerous behavior if the corresponding extension is present. -/
structure MintSpecWellFormed (m : MintSpec) : Prop where
  classic_clean :
    m.standard = .classicSpl →
      m.transferFeeBps = 0 ∧
      m.hasPermanentDelegate = false ∧
      m.transferable = true ∧
      m.hasTransferHook = false ∧
      m.defaultFrozen = false ∧
      m.pausable = false
  fee_requires_ext :
    m.standard = .token2022 → m.transferFeeBps > 0 → .transferFeeConfig ∈ m.extensions
  delegate_requires_ext :
    m.standard = .token2022 → m.hasPermanentDelegate = true → .permanentDelegate ∈ m.extensions
  nontransferable_requires_ext :
    m.standard = .token2022 → m.transferable = false → .nonTransferable ∈ m.extensions
  hook_requires_ext :
    m.standard = .token2022 → m.hasTransferHook = true → .transferHook ∈ m.extensions
  frozen_requires_ext :
    m.standard = .token2022 → m.defaultFrozen = true → .defaultAccountStateFrozen ∈ m.extensions
  pausable_requires_ext :
    m.standard = .token2022 → m.pausable = true → .pausable ∈ m.extensions

/-- Exact Lean mirror of `validate_component_mint` in Strict Trustless mode. -/
def validateMint (m : MintSpec) : Bool :=
  match m.standard with
  | .classicSpl => true
  | .token2022  => m.extensions.all isSafeExt

/-- Exact Lean mirror of `validate_component_mint` parameterized by `SafetyMode`. -/
def validateMintWithMode (mode : SafetyMode) (m : MintSpec) : Bool :=
  match m.standard with
  | .classicSpl => true
  | .token2022 =>
    match mode with
    | .strictTrustless => m.extensions.all isSafeExt
    | .regulatedRwa    => m.extensions.all isRegulatedRwaExt

/-- Net tokens received by a destination account after applying a Token-2022 transfer fee. -/
def netReceived (amount feeBps : Nat) : Nat :=
  amount - (amount * feeBps) / bpsDenominator

/-- Every classic SPL Token mint passes `validateMint`. -/
theorem classic_spl_always_valid (m : MintSpec) (h : m.standard = .classicSpl) :
    validateMint m = true := by
  simp [validateMint, h]

/-- Helper: if `validateMint m = true` for a Token-2022 mint, every extension in `m.extensions` is safe. -/
theorem valid_token2022_all_exts_safe {m : MintSpec}
    (hstd : m.standard = .token2022)
    (hval : validateMint m = true)
    {e : Token2022Ext} (hmem : e ∈ m.extensions) :
    isSafeExt e = true := by
  simp [validateMint, hstd, List.all_eq_true] at hval
  exact hval e hmem

/-- Any well-formed component mint passing `validateMint` has zero transfer fee. -/
theorem valid_mint_zero_transfer_fee {m : MintSpec}
    (hwf : MintSpecWellFormed m) (hval : validateMint m = true) :
    m.transferFeeBps = 0 := by
  cases hstd : m.standard with
  | classicSpl => exact (hwf.classic_clean hstd).1
  | token2022 =>
    cases hfee : m.transferFeeBps with
    | zero => rfl
    | succ k =>
      have hpos : m.transferFeeBps > 0 := by omega
      have hmem : .transferFeeConfig ∈ m.extensions := hwf.fee_requires_ext hstd hpos
      have hsafe := valid_token2022_all_exts_safe hstd hval hmem
      simp [isSafeExt] at hsafe

/-- Any well-formed component mint passing `validateMint` has no permanent delegate. -/
theorem valid_mint_no_permanent_delegate {m : MintSpec}
    (hwf : MintSpecWellFormed m) (hval : validateMint m = true) :
    m.hasPermanentDelegate = false := by
  cases hstd : m.standard with
  | classicSpl => exact (hwf.classic_clean hstd).2.1
  | token2022 =>
    cases hdel : m.hasPermanentDelegate with
    | false => rfl
    | true =>
      have hmem : .permanentDelegate ∈ m.extensions := hwf.delegate_requires_ext hstd hdel
      have hsafe := valid_token2022_all_exts_safe hstd hval hmem
      simp [isSafeExt] at hsafe

/-- Any well-formed component mint passing `validateMint` is transferable. -/
theorem valid_mint_transferable {m : MintSpec}
    (hwf : MintSpecWellFormed m) (hval : validateMint m = true) :
    m.transferable = true := by
  cases hstd : m.standard with
  | classicSpl => exact (hwf.classic_clean hstd).2.2.1
  | token2022 =>
    cases htr : m.transferable with
    | true => rfl
    | false =>
      have hmem : .nonTransferable ∈ m.extensions := hwf.nontransferable_requires_ext hstd htr
      have hsafe := valid_token2022_all_exts_safe hstd hval hmem
      simp [isSafeExt] at hsafe

/-- Any well-formed component mint passing `validateMint` has no transfer hook. -/
theorem valid_mint_no_transfer_hook {m : MintSpec}
    (hwf : MintSpecWellFormed m) (hval : validateMint m = true) :
    m.hasTransferHook = false := by
  cases hstd : m.standard with
  | classicSpl => exact (hwf.classic_clean hstd).2.2.2.1
  | token2022 =>
    cases hhk : m.hasTransferHook with
    | false => rfl
    | true =>
      have hmem : .transferHook ∈ m.extensions := hwf.hook_requires_ext hstd hhk
      have hsafe := valid_token2022_all_exts_safe hstd hval hmem
      simp [isSafeExt] at hsafe

/-- Any well-formed component mint passing `validateMint` does not default new accounts to Frozen. -/
theorem valid_mint_not_default_frozen {m : MintSpec}
    (hwf : MintSpecWellFormed m) (hval : validateMint m = true) :
    m.defaultFrozen = false := by
  cases hstd : m.standard with
  | classicSpl => exact (hwf.classic_clean hstd).2.2.2.2.1
  | token2022 =>
    cases hfrz : m.defaultFrozen with
    | false => rfl
    | true =>
      have hmem : .defaultAccountStateFrozen ∈ m.extensions := hwf.frozen_requires_ext hstd hfrz
      have hsafe := valid_token2022_all_exts_safe hstd hval hmem
      simp [isSafeExt] at hsafe

/-- Any well-formed component mint passing `validateMint` is not externally pausable. -/
theorem valid_mint_not_pausable {m : MintSpec}
    (hwf : MintSpecWellFormed m) (hval : validateMint m = true) :
    m.pausable = false := by
  cases hstd : m.standard with
  | classicSpl => exact (hwf.classic_clean hstd).2.2.2.2.2
  | token2022 =>
    cases hp : m.pausable with
    | false => rfl
    | true =>
      have hmem : .pausable ∈ m.extensions := hwf.pausable_requires_ext hstd hp
      have hsafe := valid_token2022_all_exts_safe hstd hval hmem
      simp [isSafeExt] at hsafe

/-- Token-2022 mints carrying `transferFeeConfig` are always rejected in Strict mode. -/
theorem transfer_fee_rejected (m : MintSpec)
    (hstd : m.standard = .token2022) (hmem : .transferFeeConfig ∈ m.extensions) :
    validateMint m = false := by
  cases hval : validateMint m with
  | false => rfl
  | true =>
    have hsafe := valid_token2022_all_exts_safe hstd hval hmem
    simp [isSafeExt] at hsafe

/-- Token-2022 mints carrying `permanentDelegate` are always rejected in Strict mode. -/
theorem permanent_delegate_rejected (m : MintSpec)
    (hstd : m.standard = .token2022) (hmem : .permanentDelegate ∈ m.extensions) :
    validateMint m = false := by
  cases hval : validateMint m with
  | false => rfl
  | true =>
    have hsafe := valid_token2022_all_exts_safe hstd hval hmem
    simp [isSafeExt] at hsafe

/-- Token-2022 mints carrying `nonTransferable` are always rejected in Strict mode. -/
theorem non_transferable_rejected (m : MintSpec)
    (hstd : m.standard = .token2022) (hmem : .nonTransferable ∈ m.extensions) :
    validateMint m = false := by
  cases hval : validateMint m with
  | false => rfl
  | true =>
    have hsafe := valid_token2022_all_exts_safe hstd hval hmem
    simp [isSafeExt] at hsafe

/-- Token-2022 mints carrying `transferHook` are always rejected in Strict mode. -/
theorem transfer_hook_rejected (m : MintSpec)
    (hstd : m.standard = .token2022) (hmem : .transferHook ∈ m.extensions) :
    validateMint m = false := by
  cases hval : validateMint m with
  | false => rfl
  | true =>
    have hsafe := valid_token2022_all_exts_safe hstd hval hmem
    simp [isSafeExt] at hsafe

/-- Token-2022 mints carrying `defaultAccountStateFrozen` are always rejected in Strict mode. -/
theorem default_frozen_rejected (m : MintSpec)
    (hstd : m.standard = .token2022) (hmem : .defaultAccountStateFrozen ∈ m.extensions) :
    validateMint m = false := by
  cases hval : validateMint m with
  | false => rfl
  | true =>
    have hsafe := valid_token2022_all_exts_safe hstd hval hmem
    simp [isSafeExt] at hsafe

/-- Token-2022 mints carrying `confidentialTransferMint` are always rejected in Strict mode. -/
theorem confidential_transfer_rejected (m : MintSpec)
    (hstd : m.standard = .token2022) (hmem : .confidentialTransferMint ∈ m.extensions) :
    validateMint m = false := by
  cases hval : validateMint m with
  | false => rfl
  | true =>
    have hsafe := valid_token2022_all_exts_safe hstd hval hmem
    simp [isSafeExt] at hsafe

/-- Zero transfer fee guarantees exact 1:1 transfer delivery with zero skim. -/
theorem netReceived_eq_amount_of_zero_fee (amount : Nat) :
    netReceived amount 0 = amount := by
  simp [netReceived]

/-! ### Regulated RWA Opt-In Safety Mode Theorems -/

/-- `validateMintWithMode .strictTrustless` is definitionally identical to `validateMint`. -/
theorem strict_mode_eq_validateMint (m : MintSpec) :
    validateMintWithMode .strictTrustless m = validateMint m := by
  cases m.standard <;> rfl

/-- Every extension permitted in Strict Trustless mode is also permitted in Regulated RWA mode. -/
theorem strict_ext_implies_regulated_ext (e : Token2022Ext) (h : isSafeExt e = true) :
    isRegulatedRwaExt e = true := by
  cases e <;> simp_all [isSafeExt, isRegulatedRwaExt]

/-- Every component mint admitted in Strict Trustless mode is also admitted in Regulated RWA mode. -/
theorem strict_implies_regulated_mint {m : MintSpec}
    (h : validateMintWithMode .strictTrustless m = true) :
    validateMintWithMode .regulatedRwa m = true := by
  cases hstd : m.standard with
  | classicSpl => simp [validateMintWithMode, hstd]
  | token2022 =>
    simp [validateMintWithMode, hstd, List.all_eq_true] at h ⊢
    intro e hmem
    exact strict_ext_implies_regulated_ext e (h e hmem)

/-- Helper: if `validateMintWithMode .regulatedRwa m = true` for a Token-2022 mint, every
    extension in `m.extensions` satisfies `isRegulatedRwaExt`. -/
theorem regulated_token2022_all_exts_allowed {m : MintSpec}
    (hstd : m.standard = .token2022)
    (hval : validateMintWithMode .regulatedRwa m = true)
    {e : Token2022Ext} (hmem : e ∈ m.extensions) :
    isRegulatedRwaExt e = true := by
  simp [validateMintWithMode, hstd, List.all_eq_true] at hval
  exact hval e hmem

/-- Even in Regulated RWA mode, every admitted well-formed mint has zero transfer fee. -/
theorem regulated_rwa_zero_transfer_fee {m : MintSpec}
    (hwf : MintSpecWellFormed m) (hval : validateMintWithMode .regulatedRwa m = true) :
    m.transferFeeBps = 0 := by
  cases hstd : m.standard with
  | classicSpl => exact (hwf.classic_clean hstd).1
  | token2022 =>
    cases hfee : m.transferFeeBps with
    | zero => rfl
    | succ k =>
      have hpos : m.transferFeeBps > 0 := by omega
      have hmem : .transferFeeConfig ∈ m.extensions := hwf.fee_requires_ext hstd hpos
      have hall := regulated_token2022_all_exts_allowed hstd hval hmem
      simp [isRegulatedRwaExt] at hall

/-- Even in Regulated RWA mode, every admitted well-formed mint is transferable. -/
theorem regulated_rwa_transferable {m : MintSpec}
    (hwf : MintSpecWellFormed m) (hval : validateMintWithMode .regulatedRwa m = true) :
    m.transferable = true := by
  cases hstd : m.standard with
  | classicSpl => exact (hwf.classic_clean hstd).2.2.1
  | token2022 =>
    cases htr : m.transferable with
    | true => rfl
    | false =>
      have hmem : .nonTransferable ∈ m.extensions := hwf.nontransferable_requires_ext hstd htr
      have hall := regulated_token2022_all_exts_allowed hstd hval hmem
      simp [isRegulatedRwaExt] at hall

/-- Even in Regulated RWA mode, every admitted well-formed mint has no active transfer hook. -/
theorem regulated_rwa_no_active_transfer_hook {m : MintSpec}
    (hwf : MintSpecWellFormed m) (hval : validateMintWithMode .regulatedRwa m = true) :
    m.hasTransferHook = false := by
  cases hstd : m.standard with
  | classicSpl => exact (hwf.classic_clean hstd).2.2.2.1
  | token2022 =>
    cases hhk : m.hasTransferHook with
    | false => rfl
    | true =>
      have hmem : .transferHook ∈ m.extensions := hwf.hook_requires_ext hstd hhk
      have hall := regulated_token2022_all_exts_allowed hstd hval hmem
      simp [isRegulatedRwaExt] at hall

/-- Even in Regulated RWA mode, every admitted well-formed mint does not default accounts to Frozen. -/
theorem regulated_rwa_not_default_frozen {m : MintSpec}
    (hwf : MintSpecWellFormed m) (hval : validateMintWithMode .regulatedRwa m = true) :
    m.defaultFrozen = false := by
  cases hstd : m.standard with
  | classicSpl => exact (hwf.classic_clean hstd).2.2.2.2.1
  | token2022 =>
    cases hfrz : m.defaultFrozen with
    | false => rfl
    | true =>
      have hmem : .defaultAccountStateFrozen ∈ m.extensions := hwf.frozen_requires_ext hstd hfrz
      have hall := regulated_token2022_all_exts_allowed hstd hval hmem
      simp [isRegulatedRwaExt] at hall

/-- Token-2022 mints carrying a non-zero `transferFeeConfig` are rejected even in Regulated RWA mode. -/
theorem regulated_rwa_nonzero_transfer_fee_rejected (m : MintSpec)
    (hstd : m.standard = .token2022) (hmem : .transferFeeConfig ∈ m.extensions) :
    validateMintWithMode .regulatedRwa m = false := by
  cases hval : validateMintWithMode .regulatedRwa m with
  | false => rfl
  | true =>
    have hall := regulated_token2022_all_exts_allowed hstd hval hmem
    simp [isRegulatedRwaExt] at hall

/-- Token-2022 mints carrying an active `transferHook` are rejected even in Regulated RWA mode. -/
theorem regulated_rwa_active_transfer_hook_rejected (m : MintSpec)
    (hstd : m.standard = .token2022) (hmem : .transferHook ∈ m.extensions) :
    validateMintWithMode .regulatedRwa m = false := by
  cases hval : validateMintWithMode .regulatedRwa m with
  | false => rfl
  | true =>
    have hall := regulated_token2022_all_exts_allowed hstd hval hmem
    simp [isRegulatedRwaExt] at hall

/-- Token-2022 mints carrying `nonTransferable` are rejected even in Regulated RWA mode. -/
theorem regulated_rwa_non_transferable_rejected (m : MintSpec)
    (hstd : m.standard = .token2022) (hmem : .nonTransferable ∈ m.extensions) :
    validateMintWithMode .regulatedRwa m = false := by
  cases hval : validateMintWithMode .regulatedRwa m with
  | false => rfl
  | true =>
    have hall := regulated_token2022_all_exts_allowed hstd hval hmem
    simp [isRegulatedRwaExt] at hall

/-- Token-2022 mints carrying `pausablePaused` are rejected even in Regulated RWA mode. -/
theorem regulated_rwa_paused_rejected (m : MintSpec)
    (hstd : m.standard = .token2022) (hmem : .pausablePaused ∈ m.extensions) :
    validateMintWithMode .regulatedRwa m = false := by
  cases hval : validateMintWithMode .regulatedRwa m with
  | false => rfl
  | true =>
    have hall := regulated_token2022_all_exts_allowed hstd hval hmem
    simp [isRegulatedRwaExt] at hall

/-- Mixed SPL + Token-2022 basket state: an `EtfState` paired with component `MintSpec`s. -/
structure MixedBasketState (n : Nat) where
  etf   : EtfState n
  mints : Fin n → MintSpec

/-- All component mints in a mixed basket are well-formed and pass Strict Trustless `validateMint`. -/
def ValidatedMixedBasket {n : Nat} (mb : MixedBasketState n) : Prop :=
  ∀ i : Fin n, MintSpecWellFormed (mb.mints i) ∧ validateMint (mb.mints i) = true

/-- All component mints in a mixed basket are well-formed and pass Regulated RWA mode. -/
def ValidatedRegulatedRwaBasket {n : Nat} (mb : MixedBasketState n) : Prop :=
  ∀ i : Fin n, MintSpecWellFormed (mb.mints i) ∧
    validateMintWithMode .regulatedRwa (mb.mints i) = true

/-- Every Strict Trustless validated basket is also a valid Regulated RWA basket. -/
theorem strict_basket_implies_regulated_basket {n : Nat} {mb : MixedBasketState n}
    (hmb : ValidatedMixedBasket mb) :
    ValidatedRegulatedRwaBasket mb := by
  intro i
  have ⟨hwf, hval⟩ := hmb i
  refine ⟨hwf, strict_implies_regulated_mint ?_⟩
  rw [strict_mode_eq_validateMint]
  exact hval

/-- Mixed-basket mint transition where each component deposit is subject to its mint's transfer fee. -/
def applyMixedMint {n : Nat} (mb : MixedBasketState n) (s : Nat) : MixedBasketState n :=
  { mb with
    etf := { mb.etf with
      vaults := fun i =>
        mb.etf.vaults i + netReceived (requiredAmount mb.etf s i) (mb.mints i).transferFeeBps
      totalSupply := mb.etf.totalSupply + s } }

/-- Mixed-basket redeem transition releasing `requiredAmount` from each component vault. -/
def applyMixedRedeem {n : Nat} (mb : MixedBasketState n) (s : Nat) : MixedBasketState n :=
  { mb with
    etf := applyRedeem mb.etf s }

/-- Mixed-basket step function for protocol operations. -/
def mixedStep {n : Nat} (mb : MixedBasketState n) : Op → MixedBasketState n
  | Op.mint s          => applyMixedMint mb s
  | Op.redeem s        => applyMixedRedeem mb s
  | Op.setMintPaused p => { mb with etf := applySetMintPaused mb.etf p }

/-- Multi-step valid trace on a mixed SPL + Token-2022 basket. -/
inductive ValidMixedTrace {n : Nat} : MixedBasketState n → List Op → MixedBasketState n → Prop
  | nil (mb : MixedBasketState n) : ValidMixedTrace mb [] mb
  | cons {mb mb' : MixedBasketState n} {op : Op} {ops : List Op}
      (hvalid : ValidOp mb.etf op)
      (hrest : ValidMixedTrace (mixedStep mb op) ops mb') :
      ValidMixedTrace mb (op :: ops) mb'

/-- Minting on a validated mixed SPL + Token-2022 basket preserves `ExactBacking`. -/
theorem mixed_basket_mint_preserves_exact_backing {n : Nat} {mb : MixedBasketState n} {s : Nat}
    (hmb : ValidatedMixedBasket mb)
    (hex : ExactBacking mb.etf) :
    ExactBacking (applyMixedMint mb s).etf := by
  intro i
  have ⟨hwf, hval⟩ := hmb i
  have hfee : (mb.mints i).transferFeeBps = 0 := valid_mint_zero_transfer_fee hwf hval
  simp only [applyMixedMint, requiredAmount, hfee, netReceived_eq_amount_of_zero_fee]
  rw [hex i, Nat.add_mul]

/-- Minting on a validated Regulated RWA basket preserves exact 1:1 `ExactBacking` with zero fee skim. -/
theorem regulated_rwa_mint_preserves_exact_backing {n : Nat} {mb : MixedBasketState n} {s : Nat}
    (hmb : ValidatedRegulatedRwaBasket mb)
    (hex : ExactBacking mb.etf) :
    ExactBacking (applyMixedMint mb s).etf := by
  intro i
  have ⟨hwf, hval⟩ := hmb i
  have hfee : (mb.mints i).transferFeeBps = 0 := regulated_rwa_zero_transfer_fee hwf hval
  simp only [applyMixedMint, requiredAmount, hfee, netReceived_eq_amount_of_zero_fee]
  rw [hex i, Nat.add_mul]

/-- Redeeming on a validated mixed SPL + Token-2022 basket preserves `ExactBacking`. -/
theorem mixed_basket_redeem_preserves_exact_backing {n : Nat} {mb : MixedBasketState n} {s : Nat}
    (hex : ExactBacking mb.etf)
    (_hle : s ≤ mb.etf.totalSupply) :
    ExactBacking (applyMixedRedeem mb s).etf := by
  intro i
  simp only [applyMixedRedeem, applyRedeem, requiredAmount]
  rw [hex i, Nat.sub_mul]

/-- Redeeming from a validated mixed SPL + Token-2022 basket delivers the exact underlying amount
    to the redeemer with zero transfer-fee skim and zero transfer-hook DoS. -/
theorem mixed_basket_redeem_exact_delivery {n : Nat} {mb : MixedBasketState n}
    (hmb : ValidatedMixedBasket mb) (s : Nat) (i : Fin n) :
    netReceived (requiredAmount mb.etf s i) (mb.mints i).transferFeeBps =
      s * mb.etf.weights i ∧
    (mb.mints i).transferable = true ∧
    (mb.mints i).hasTransferHook = false ∧
    (mb.mints i).hasPermanentDelegate = false := by
  have ⟨hwf, hval⟩ := hmb i
  have hfee := valid_mint_zero_transfer_fee hwf hval
  refine ⟨?_, valid_mint_transferable hwf hval, valid_mint_no_transfer_hook hwf hval,
    valid_mint_no_permanent_delegate hwf hval⟩
  simp [requiredAmount, hfee, netReceived_eq_amount_of_zero_fee]

/-- Unconditional redeemability holds on validated mixed SPL + Token-2022 baskets even when paused. -/
theorem mixed_basket_unconditional_redeem {n : Nat} {mb : MixedBasketState n} {s : Nat}
    (hpos : s > 0) (hle : s ≤ mb.etf.totalSupply) :
    ValidOp mb.etf (Op.redeem s) :=
  ⟨hpos, hle⟩

/-- Any valid multi-step trace on a validated mixed SPL + Token-2022 basket preserves
    `ExactBacking` and `Solvent` at every state. -/
theorem mixed_basket_trace_preserves_exact_backing {n : Nat}
    {mb mb' : MixedBasketState n} {ops : List Op}
    (hmb : ValidatedMixedBasket mb)
    (hex : ExactBacking mb.etf)
    (htr : ValidMixedTrace mb ops mb') :
    ExactBacking mb'.etf ∧ Solvent mb'.etf := by
  induction htr with
  | nil st => exact ⟨hex, exact_implies_solvent hex⟩
  | @cons st st' op rest hvalid hrest ih =>
    cases op with
    | mint s =>
      have hmb' : ValidatedMixedBasket (applyMixedMint st s) := hmb
      have hex' := mixed_basket_mint_preserves_exact_backing (s := s) hmb hex
      exact ih hmb' hex'
    | redeem s =>
      have hmb' : ValidatedMixedBasket (applyMixedRedeem st s) := hmb
      have hex' := mixed_basket_redeem_preserves_exact_backing hex hvalid.2
      exact ih hmb' hex'
    | setMintPaused p =>
      have hmb' : ValidatedMixedBasket { st with etf := applySetMintPaused st.etf p } := hmb
      have hex' : ExactBacking (applySetMintPaused st.etf p) := hex
      exact ih hmb' hex'

/-- Any valid multi-step trace on a validated Regulated RWA basket preserves exact 1:1
    `ExactBacking` and `Solvent` across all mint, redeem, and pause operations (absent
    external issuer permanent-delegate intervention). -/
theorem regulated_rwa_trace_preserves_exact_backing {n : Nat}
    {mb mb' : MixedBasketState n} {ops : List Op}
    (hmb : ValidatedRegulatedRwaBasket mb)
    (hex : ExactBacking mb.etf)
    (htr : ValidMixedTrace mb ops mb') :
    ExactBacking mb'.etf ∧ Solvent mb'.etf := by
  induction htr with
  | nil st => exact ⟨hex, exact_implies_solvent hex⟩
  | @cons st st' op rest hvalid hrest ih =>
    cases op with
    | mint s =>
      have hmb' : ValidatedRegulatedRwaBasket (applyMixedMint st s) := hmb
      have hex' := regulated_rwa_mint_preserves_exact_backing (s := s) hmb hex
      exact ih hmb' hex'
    | redeem s =>
      have hmb' : ValidatedRegulatedRwaBasket (applyMixedRedeem st s) := hmb
      have hex' := mixed_basket_redeem_preserves_exact_backing hex hvalid.2
      exact ih hmb' hex'
    | setMintPaused p =>
      have hmb' : ValidatedRegulatedRwaBasket { st with etf := applySetMintPaused st.etf p } := hmb
      have hex' : ExactBacking (applySetMintPaused st.etf p) := hex
      exact ih hmb' hex'

end Laired

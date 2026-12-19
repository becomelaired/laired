import Laired.Model
import Laired.Invariants
import Laired.Theorems
import Laired.MultiHolder

namespace Laired

/-!
# Laired Zero-Arbitrage & Multi-Holder Trace Invariants

Proves:
1. **Zero-Arbitrage / No-Free-Lunch**: across any mint-then-redeem cycle (with or
   without mint fees), a user can never extract more underlying collateral than
   they deposited, and splitting mints or redemptions into arbitrary chunks yields
   zero rounding profit.
2. **Multi-Holder Multi-Component Trace Solvency**: across any arbitrary finite
   sequence (`List MultiHolderOp`) of valid mints (zero-fee or fee-split to
   treasury), redemptions, and pause toggles across multiple holders and multiple
   basket components, exact 1:1 vault backing and holder share conservation hold
   at every reachable state, with zero stranded dust on full unwind.
-/

/-! ## Part 1: Zero-Arbitrage & Split-Invariance -/

/-- Theorem T1 (Zero-Fee Mint-Then-Redeem Zero Arbitrage):
    When `mintFeeBps = 0`, minting `s` shares and immediately redeeming the received
    user shares returns the exact collateral deposited for every component `i`. -/
theorem no_arbitrage_zero_fee {n : Nat} (st : EtfState n) (s : Nat) (i : Fin n) :
    requiredAmount (applyMint st s) (userShares s 0) i = requiredAmount st s i := by
  simp [requiredAmount, applyMint, userShares, feeShares]

/-- Theorem T2 (Fee-Bearing Mint-Then-Redeem No-Free-Lunch):
    For any `feeBps`, a user who deposits collateral for `s` shares and redeems all
    `userShares s feeBps` they receive can NEVER extract more underlying collateral
    than they deposited, for every basket component `i`. -/
theorem no_arbitrage_with_fee {n : Nat} (st : EtfState n) (s feeBps : Nat) (i : Fin n) :
    requiredAmount (applyMint st s) (userShares s feeBps) i ≤ requiredAmount st s i := by
  simp only [requiredAmount, applyMint, userShares]
  exact Nat.mul_le_mul_right (st.weights i) (Nat.sub_le s (feeShares s feeBps))

/-- Theorem T3 (Strict Loss When Fee Is Positive):
    Whenever `feeShares s feeBps > 0` and component `i` has positive weight, a user's
    mint-then-redeem round trip returns strictly less collateral than deposited. -/
theorem no_arbitrage_strict_when_fee_positive {n : Nat} (st : EtfState n)
    (s feeBps : Nat) (i : Fin n)
    (hfee : feeShares s feeBps > 0)
    (hfle : feeShares s feeBps ≤ s)
    (hw : st.weights i > 0) :
    requiredAmount (applyMint st s) (userShares s feeBps) i < requiredAmount st s i := by
  simp only [requiredAmount, applyMint, userShares]
  have hlt : s - feeShares s feeBps < s := by omega
  exact Nat.mul_lt_mul_of_pos_right hlt hw

/-- Theorem T4 (User + Treasury Collateral Conservation):
    Redeeming the user's share split and the treasury's fee split returns the exact
    underlying collateral originally deposited for `s` shares, with zero dust created
    or destroyed. -/
theorem mint_fee_collateral_conservation {n : Nat} (st : EtfState n)
    (s feeBps : Nat) (i : Fin n) (hfee : feeBps ≤ maxProtocolFeeBps) :
    requiredAmount st (userShares s feeBps) i + requiredAmount st (feeShares s feeBps) i =
      requiredAmount st s i := by
  have hsplit := mint_fee_split_conserved s feeBps hfee
  simp only [requiredAmount]
  rw [← Nat.add_mul, hsplit]

/-- Theorem T5 (Split-Mint Invariance / Anti-Dust-Splitting):
    Splitting a mint of `s₁ + s₂` shares into two separate mints of `s₁` and `s₂`
    requires the exact same underlying collateral for every component `i`. -/
theorem split_mint_collateral_invariant {n : Nat} (st : EtfState n)
    (s₁ s₂ : Nat) (i : Fin n) :
    requiredAmount st s₁ i + requiredAmount (applyMint st s₁) s₂ i =
      requiredAmount st (s₁ + s₂) i := by
  simp only [requiredAmount, applyMint]
  rw [Nat.add_mul]

/-- Theorem T6 (Split-Redeem Invariance / Anti-Dust-Splitting):
    Splitting a redemption of `s₁ + s₂` shares into two separate redemptions of `s₁`
    and `s₂` returns the exact same underlying collateral for every component `i`. -/
theorem split_redeem_collateral_invariant {n : Nat} (st : EtfState n)
    (s₁ s₂ : Nat) (i : Fin n) :
    requiredAmount st s₁ i + requiredAmount (applyRedeem st s₁) s₂ i =
      requiredAmount st (s₁ + s₂) i := by
  simp only [requiredAmount, applyRedeem]
  rw [Nat.add_mul]

/-- Theorem T7 (Mint-Then-Redeem Full Round-Trip State Restoration):
    Minting `s` shares and then redeeming all `s` shares leaves every custody vault
    balance and `totalSupply` identical to the pre-mint state. -/
theorem mint_then_redeem_restores_state {n : Nat} (st : EtfState n) (s : Nat) :
    (applyRedeem (applyMint st s) s).totalSupply = st.totalSupply ∧
    (∀ i : Fin n, (applyRedeem (applyMint st s) s).vaults i = st.vaults i) := by
  constructor
  · simp [applyRedeem, applyMint]
  · intro i
    simp [applyRedeem, applyMint, requiredAmount]

/-! ## Part 2: Multi-Holder Multi-Component Trace Solvency & Conservation -/

/-- Exact 1:1 backing + distinct holder list + exact share supply conservation. -/
def MultiHolderExactValid {n : Nat} (ms : MultiHolderState n) : Prop :=
  ExactBacking ms.etf ∧
  NodupList ms.holders ∧
  sumBalances ms.holders ms.balances = ms.etf.totalSupply

/-- Exact multi-holder validity implies `MultiHolderValid` (and therefore `Solvent`). -/
theorem multiHolderExactValid_implies_valid {n : Nat} {ms : MultiHolderState n}
    (h : MultiHolderExactValid ms) : MultiHolderValid ms :=
  ⟨exact_implies_solvent h.1, h.2.1, h.2.2⟩

/-- Initial empty multi-holder ETF state for a finite list of holders. -/
def initMultiHolder {n : Nat} (weights : Fin n → Nat) (mintFeeBps : Nat)
    (holders : List Nat) : MultiHolderState n :=
  { etf := initEtf weights mintFeeBps
    holders := holders
    balances := fun _ => 0 }

/-- Multi-holder mint with fee split between user `h` and `treasury`. -/
def holderMintWithFee {n : Nat} (ms : MultiHolderState n)
    (h treasury s : Nat) : MultiHolderState n :=
  let u := userShares s ms.etf.mintFeeBps
  let f := feeShares s ms.etf.mintFeeBps
  let bal1 := updateBal ms.balances h (ms.balances h + u)
  let bal2 := updateBal bal1 treasury (bal1 treasury + f)
  { ms with
    etf := applyMint ms.etf s
    balances := bal2 }

/-- Multi-holder pause toggle (only gates minting; redemptions stay open). -/
def holderSetMintPaused {n : Nat} (ms : MultiHolderState n) (p : Bool) : MultiHolderState n :=
  { ms with etf := applySetMintPaused ms.etf p }

/-- Protocol operations in the multi-holder, multi-component model. -/
inductive MultiHolderOp where
  | mint (h : Nat) (s : Nat)
  | mintWithFee (h : Nat) (treasury : Nat) (s : Nat)
  | redeem (h : Nat) (s : Nat)
  | setMintPaused (p : Bool)
  deriving Repr, DecidableEq

/-- Preconditions for each multi-holder operation.
    Notice `redeem` has NO `mintPaused` guard (unconditional anytime redeemability). -/
def ValidMultiOp {n : Nat} (ms : MultiHolderState n) : MultiHolderOp → Prop
  | MultiHolderOp.mint h s =>
      h ∈ ms.holders ∧ s > 0 ∧ ms.etf.mintPaused = false
  | MultiHolderOp.mintWithFee h treasury s =>
      h ∈ ms.holders ∧ treasury ∈ ms.holders ∧ s > 0 ∧
      ms.etf.mintPaused = false ∧ ms.etf.mintFeeBps ≤ maxProtocolFeeBps
  | MultiHolderOp.redeem h s =>
      h ∈ ms.holders ∧ s > 0 ∧ s ≤ ms.balances h
  | MultiHolderOp.setMintPaused _ =>
      True

/-- Execute one multi-holder operation. -/
def multiStep {n : Nat} (ms : MultiHolderState n) : MultiHolderOp → MultiHolderState n
  | MultiHolderOp.mint h s                => holderMint ms h s
  | MultiHolderOp.mintWithFee h tr s      => holderMintWithFee ms h tr s
  | MultiHolderOp.redeem h s              => holderRedeem ms h s
  | MultiHolderOp.setMintPaused p         => holderSetMintPaused ms p

/-- Arbitrary finite valid execution trace across multiple holders and components. -/
inductive ValidMultiTrace {n : Nat} :
    MultiHolderState n → List MultiHolderOp → MultiHolderState n → Prop
  | nil (ms : MultiHolderState n) : ValidMultiTrace ms [] ms
  | cons {ms ms' : MultiHolderState n} {op : MultiHolderOp} {ops : List MultiHolderOp}
      (hvalid : ValidMultiOp ms op)
      (hrest : ValidMultiTrace (multiStep ms op) ops ms') :
      ValidMultiTrace ms (op :: ops) ms'

/-- Theorem T8 (Initial Multi-Holder State Exact Validity):
    Any freshly initialized multi-holder ETF with distinct holder IDs satisfies
    `MultiHolderExactValid`. -/
theorem initMultiHolder_exact_valid {n : Nat} (weights : Fin n → Nat)
    (mintFeeBps : Nat) (holders : List Nat) (hnodup : NodupList holders) :
    MultiHolderExactValid (initMultiHolder weights mintFeeBps holders) := by
  refine ⟨init_exact_backing weights mintFeeBps, hnodup, ?_⟩
  exact sumBalances_zero (fun _ _ => rfl)

/-- Theorem T9 (Holder Mint Preserves Exact 1:1 Backing and Conservation): -/
theorem holderMint_preserves_exact_valid {n : Nat} (ms : MultiHolderState n) (h s : Nat)
    (hvalid : MultiHolderExactValid ms) (hmem : h ∈ ms.holders) :
    MultiHolderExactValid (holderMint ms h s) := by
  rcases hvalid with ⟨hexact, hnodup, hsum⟩
  refine ⟨mint_preserves_exact_backing ms.etf s hexact, hnodup, ?_⟩
  change sumBalances ms.holders (updateBal ms.balances h (ms.balances h + s)) =
    ms.etf.totalSupply + s
  rw [sumBalances_update_add hnodup hmem, hsum]

/-- Theorem T10 (Fee-Splitting Mint Preserves Exact 1:1 Backing and Conservation):
    Whether `h = treasury` or `h ≠ treasury`, splitting `s` shares into `userShares`
    for `h` and `feeShares` for `treasury` preserves exact 1:1 vault backing and exact
    holder share conservation across all components. -/
theorem holderMintWithFee_preserves_exact_valid {n : Nat} (ms : MultiHolderState n)
    (h treasury s : Nat)
    (hvalid : MultiHolderExactValid ms)
    (hmem : h ∈ ms.holders)
    (htmem : treasury ∈ ms.holders)
    (hfee : ms.etf.mintFeeBps ≤ maxProtocolFeeBps) :
    MultiHolderExactValid (holderMintWithFee ms h treasury s) := by
  rcases hvalid with ⟨hexact, hnodup, hsum⟩
  refine ⟨mint_preserves_exact_backing ms.etf s hexact, hnodup, ?_⟩
  simp only [holderMintWithFee, applyMint]
  rw [sumBalances_update_add hnodup htmem]
  rw [sumBalances_update_add hnodup hmem]
  have hsplit : userShares s ms.etf.mintFeeBps + feeShares s ms.etf.mintFeeBps = s :=
    mint_fee_split_conserved s ms.etf.mintFeeBps hfee
  omega

/-- Theorem T11 (Holder Redeem Preserves Exact 1:1 Backing and Conservation): -/
theorem holderRedeem_preserves_exact_valid {n : Nat} (ms : MultiHolderState n) (h s : Nat)
    (hvalid : MultiHolderExactValid ms) (hmem : h ∈ ms.holders) (hle : s ≤ ms.balances h) :
    MultiHolderExactValid (holderRedeem ms h s) := by
  rcases hvalid with ⟨hexact, hnodup, hsum⟩
  have hsupply : s ≤ ms.etf.totalSupply := by
    have hbal := balance_le_totalSupply (multiHolderExactValid_implies_valid ⟨hexact, hnodup, hsum⟩) hmem
    omega
  refine ⟨redeem_preserves_exact_backing ms.etf s hexact hsupply, hnodup, ?_⟩
  change sumBalances ms.holders (updateBal ms.balances h (ms.balances h - s)) =
    ms.etf.totalSupply - s
  rw [sumBalances_update_sub hnodup hmem hle, hsum]

/-- Theorem T12 (Pause Toggle Preserves Exact 1:1 Backing and Conservation): -/
theorem holderSetMintPaused_preserves_exact_valid {n : Nat} (ms : MultiHolderState n) (p : Bool)
    (hvalid : MultiHolderExactValid ms) :
    MultiHolderExactValid (holderSetMintPaused ms p) := by
  rcases hvalid with ⟨hexact, hnodup, hsum⟩
  exact ⟨hexact, hnodup, hsum⟩

/-- Theorem T13 (Single-Step Multi-Holder Invariant Preservation): -/
theorem multiStep_preserves_exact_valid {n : Nat} (ms : MultiHolderState n) (op : MultiHolderOp)
    (hvalid : MultiHolderExactValid ms) (hop : ValidMultiOp ms op) :
    MultiHolderExactValid (multiStep ms op) := by
  cases op with
  | mint h s =>
    exact holderMint_preserves_exact_valid ms h s hvalid hop.1
  | mintWithFee h tr s =>
    exact holderMintWithFee_preserves_exact_valid ms h tr s hvalid hop.1 hop.2.1 hop.2.2.2.2
  | redeem h s =>
    exact holderRedeem_preserves_exact_valid ms h s hvalid hop.1 hop.2.2
  | setMintPaused p =>
    exact holderSetMintPaused_preserves_exact_valid ms p hvalid

/-- Theorem T14 (Arbitrary-Length Multi-Holder Trace Exact Solvency & Conservation):
    Across ANY finite sequence `ops : List MultiHolderOp` of valid mints, fee-split
    mints, redemptions, and pause toggles, exact 1:1 vault backing and exact holder
    share conservation hold at the resulting state. -/
theorem multiTrace_preserves_exact_valid {n : Nat}
    {ms ms' : MultiHolderState n} {ops : List MultiHolderOp}
    (htrace : ValidMultiTrace ms ops ms')
    (hvalid : MultiHolderExactValid ms) :
    MultiHolderExactValid ms' := by
  induction htrace with
  | nil _ => exact hvalid
  | cons hop _ ih =>
    exact ih (multiStep_preserves_exact_valid _ _ hvalid hop)

/-- Theorem T15 (Reachable Multi-Holder Trace Solvency from Empty Init):
    Starting from an empty multi-holder ETF, EVERY state reachable via any valid
    sequence of multi-holder operations satisfies `ExactBacking`, `Solvent`, and
    exact holder share conservation. -/
theorem multiTrace_from_init_exact_and_solvent {n : Nat}
    (weights : Fin n → Nat) (mintFeeBps : Nat) (holders : List Nat)
    (hnodup : NodupList holders)
    {ops : List MultiHolderOp} {ms' : MultiHolderState n}
    (htrace : ValidMultiTrace (initMultiHolder weights mintFeeBps holders) ops ms') :
    ExactBacking ms'.etf ∧
    Solvent ms'.etf ∧
    sumBalances ms'.holders ms'.balances = ms'.etf.totalSupply := by
  have hex := multiTrace_preserves_exact_valid htrace
    (initMultiHolder_exact_valid weights mintFeeBps holders hnodup)
  exact ⟨hex.1, exact_implies_solvent hex.1, hex.2.2⟩

/-- Theorem T16 (Zero Stranded Dust on Full Unwind After Any Trace):
    If a reachable multi-holder state unwinds to `totalSupply = 0`, then EVERY
    component vault balance is identically `0` and EVERY holder's balance is `0`. -/
theorem multiTrace_zero_stranded_dust {n : Nat} {ms : MultiHolderState n}
    (hvalid : MultiHolderExactValid ms)
    (hzero : ms.etf.totalSupply = 0) :
    (∀ i : Fin n, ms.etf.vaults i = 0) ∧
    (∀ h, h ∈ ms.holders → ms.balances h = 0) := by
  constructor
  · intro i
    have hvi := hvalid.1 i
    rw [hzero, Nat.zero_mul] at hvi
    exact hvi
  · intro h hmem
    have hle := balance_le_totalSupply (multiHolderExactValid_implies_valid hvalid) hmem
    omega

/-- Theorem T17 (Unconditional Multi-Holder Redeemability Along Any Trace):
    At ANY state reachable from init, every holder with positive balance can validly
    redeem their entire share balance (even if `mintPaused = true`), and every custody
    vault covers their full redemption 100%. -/
theorem multiTrace_unconditional_holder_redeem {n : Nat} {ms : MultiHolderState n}
    (hvalid : MultiHolderExactValid ms)
    {h : Nat} (hmem : h ∈ ms.holders) (hpos : ms.balances h > 0) :
    ValidMultiOp ms (MultiHolderOp.redeem h (ms.balances h)) ∧
    (∀ i : Fin n, requiredAmount ms.etf (ms.balances h) i ≤ ms.etf.vaults i) := by
  constructor
  · exact ⟨hmem, hpos, Nat.le_refl _⟩
  · exact holder_claim_covered (multiHolderExactValid_implies_valid hvalid) hmem

end Laired

import Laired.Model
import Laired.Invariants
import Laired.Theorems

namespace Laired

/-- Sum of balances over a finite list of holder IDs. -/
def sumBalances (hs : List Nat) (bal : Nat → Nat) : Nat :=
  match hs with
  | [] => 0
  | h :: rest => bal h + sumBalances rest bal

/-- Multi-holder ETF state pairing the on-chain ETF state with a finite set of distinct holders. -/
structure MultiHolderState (n : Nat) where
  etf      : EtfState n
  holders  : List Nat
  balances : Nat → Nat

/-- Distinctness predicate on holder IDs. -/
def NodupList : List Nat → Prop
  | [] => True
  | h :: rest => h ∉ rest ∧ NodupList rest

/-- Well-formedness and 1:1 solvency invariant for a multi-holder ETF. -/
def MultiHolderValid {n : Nat} (ms : MultiHolderState n) : Prop :=
  Solvent ms.etf ∧
  NodupList ms.holders ∧
  sumBalances ms.holders ms.balances = ms.etf.totalSupply

/-- Updating a single holder's balance. -/
def updateBal (bal : Nat → Nat) (target : Nat) (newVal : Nat) : Nat → Nat :=
  fun h => if h = target then newVal else bal h

@[simp]
theorem updateBal_self (bal : Nat → Nat) (target newVal : Nat) :
    updateBal bal target newVal target = newVal := by
  simp [updateBal]

theorem updateBal_other (bal : Nat → Nat) {target h : Nat} (newVal : Nat) (hne : h ≠ target) :
    updateBal bal target newVal h = bal h := by
  simp [updateBal, hne]

/-- Multi-holder mint: holder `h` mints `s` shares. -/
def holderMint {n : Nat} (ms : MultiHolderState n) (h : Nat) (s : Nat) : MultiHolderState n :=
  { ms with
    etf := applyMint ms.etf s
    balances := updateBal ms.balances h (ms.balances h + s) }

/-- Multi-holder redeem: holder `h` redeems `s` shares. -/
def holderRedeem {n : Nat} (ms : MultiHolderState n) (h : Nat) (s : Nat) : MultiHolderState n :=
  { ms with
    etf := applyRedeem ms.etf s
    balances := updateBal ms.balances h (ms.balances h - s) }

/-- Helper: any member's balance is bounded by the total sum of balances. -/
theorem mem_le_sumBalances {hs : List Nat} {bal : Nat → Nat} {h : Nat}
    (hmem : h ∈ hs) :
    bal h ≤ sumBalances hs bal := by
  induction hs with
  | nil => cases hmem
  | cons x rest ih =>
    simp only [sumBalances]
    cases hmem with
    | head => exact Nat.le_add_right _ _
    | tail _ htail =>
      exact Nat.le_trans (ih htail) (Nat.le_add_left _ _)

/-- Helper: updating a holder not in `hs` does not change `sumBalances`. -/
theorem sumBalances_update_not_mem {hs : List Nat} {bal : Nat → Nat} {target newVal : Nat}
    (hnot : target ∉ hs) :
    sumBalances hs (updateBal bal target newVal) = sumBalances hs bal := by
  induction hs with
  | nil => rfl
  | cons x rest ih =>
    have hne : x ≠ target := fun heq => hnot (heq ▸ List.Mem.head rest)
    have hnotRest : target ∉ rest := fun hmem => hnot (List.Mem.tail x hmem)
    simp only [sumBalances, updateBal_other bal newVal hne]
    rw [ih hnotRest]

/-- Helper: increasing a distinct member's balance by `s` increases `sumBalances` by `s`. -/
theorem sumBalances_update_add {hs : List Nat} {bal : Nat → Nat} {target s : Nat}
    (hnodup : NodupList hs) (hmem : target ∈ hs) :
    sumBalances hs (updateBal bal target (bal target + s)) = sumBalances hs bal + s := by
  induction hs with
  | nil => cases hmem
  | cons x rest ih =>
    rcases hnodup with ⟨hxnot, hrestNodup⟩
    simp only [sumBalances]
    cases hmem with
    | head =>
      rw [updateBal_self, sumBalances_update_not_mem hxnot]
      omega
    | tail _ htail =>
      have hne : x ≠ target := fun heq => hxnot (heq ▸ htail)
      rw [updateBal_other bal (bal target + s) hne, ih hrestNodup htail]
      omega

/-- Helper: decreasing a distinct member's balance by `s ≤ bal target` decreases `sumBalances` by `s`. -/
theorem sumBalances_update_sub {hs : List Nat} {bal : Nat → Nat} {target s : Nat}
    (hnodup : NodupList hs) (hmem : target ∈ hs) (hle : s ≤ bal target) :
    sumBalances hs (updateBal bal target (bal target - s)) = sumBalances hs bal - s := by
  induction hs with
  | nil => cases hmem
  | cons x rest ih =>
    rcases hnodup with ⟨hxnot, hrestNodup⟩
    simp only [sumBalances]
    cases hmem with
    | head =>
      rw [updateBal_self, sumBalances_update_not_mem hxnot]
      omega
    | tail _ htail =>
      have hne : x ≠ target := fun heq => hxnot (heq ▸ htail)
      have hmemLe : bal target ≤ sumBalances rest bal := mem_le_sumBalances htail
      rw [updateBal_other bal (bal target - s) hne, ih hrestNodup htail]
      omega

/-- Theorem M1: Every holder's share balance is bounded by `totalSupply`. -/
theorem balance_le_totalSupply {n : Nat} {ms : MultiHolderState n} {h : Nat}
    (hvalid : MultiHolderValid ms) (hmem : h ∈ ms.holders) :
    ms.balances h ≤ ms.etf.totalSupply := by
  rcases hvalid with ⟨_, _, hsum⟩
  rw [← hsum]
  exact mem_le_sumBalances hmem

/-- Theorem M2: Every holder's full 1:1 underlying claim is always covered by every vault,
    regardless of `mintPaused`. -/
theorem holder_claim_covered {n : Nat} {ms : MultiHolderState n} {h : Nat}
    (hvalid : MultiHolderValid ms) (hmem : h ∈ ms.holders) (i : Fin n) :
    requiredAmount ms.etf (ms.balances h) i ≤ ms.etf.vaults i := by
  have hle : ms.balances h ≤ ms.etf.totalSupply := balance_le_totalSupply hvalid hmem
  exact vault_covers_redemption ms.etf (ms.balances h) hvalid.1 hle i

/-- Theorem M3: Holder mint preserves multi-holder validity. -/
theorem holderMint_preserves_valid {n : Nat} {ms : MultiHolderState n} {h s : Nat}
    (hvalid : MultiHolderValid ms) (hmem : h ∈ ms.holders) :
    MultiHolderValid (holderMint ms h s) := by
  rcases hvalid with ⟨hsol, hnodup, hsum⟩
  refine ⟨mint_preserves_solvency ms.etf s hsol, hnodup, ?_⟩
  simp only [holderMint, applyMint]
  rw [sumBalances_update_add hnodup hmem, hsum]

/-- Theorem M4: Holder redeem preserves multi-holder validity. -/
theorem holderRedeem_preserves_valid {n : Nat} {ms : MultiHolderState n} {h s : Nat}
    (hvalid : MultiHolderValid ms) (hmem : h ∈ ms.holders) (hle : s ≤ ms.balances h) :
    MultiHolderValid (holderRedeem ms h s) := by
  have hsup : s ≤ ms.etf.totalSupply :=
    Nat.le_trans hle (balance_le_totalSupply hvalid hmem)
  rcases hvalid with ⟨hsol, hnodup, hsum⟩
  refine ⟨redeem_preserves_solvency ms.etf s hsol hsup, hnodup, ?_⟩
  simp only [holderRedeem, applyRedeem]
  rw [sumBalances_update_sub hnodup hmem hle, hsum]

/-- Theorem M5 (Holder Isolation under Mint):
    Holder `h₁` minting `s` shares never alters another holder `h₂ ≠ h₁`'s balance
    and never reduces `h₂`'s guaranteed 1:1 underlying claim in any vault. -/
theorem holder_isolation_mint {n : Nat} {ms : MultiHolderState n} {h₁ h₂ s : Nat}
    (hvalid : MultiHolderValid ms) (hmem₁ : h₁ ∈ ms.holders) (hmem₂ : h₂ ∈ ms.holders)
    (hne : h₂ ≠ h₁) :
    (holderMint ms h₁ s).balances h₂ = ms.balances h₂ ∧
    ∀ i : Fin n, requiredAmount (holderMint ms h₁ s).etf (ms.balances h₂) i ≤
      (holderMint ms h₁ s).etf.vaults i := by
  have hvalid' := holderMint_preserves_valid hvalid hmem₁ (s := s)
  have hbal : (holderMint ms h₁ s).balances h₂ = ms.balances h₂ :=
    updateBal_other ms.balances (ms.balances h₁ + s) hne
  refine ⟨hbal, ?_⟩
  intro i
  rw [← hbal]
  exact holder_claim_covered hvalid' hmem₂ i

/-- Theorem M6 (Holder Isolation under Redeem):
    Holder `h₁` redeeming `s ≤ ms.balances h₁` shares never alters another holder `h₂ ≠ h₁`'s
    balance and never reduces `h₂`'s guaranteed 1:1 underlying claim in any vault. -/
theorem holder_isolation_redeem {n : Nat} {ms : MultiHolderState n} {h₁ h₂ s : Nat}
    (hvalid : MultiHolderValid ms) (hmem₁ : h₁ ∈ ms.holders) (hmem₂ : h₂ ∈ ms.holders)
    (hne : h₂ ≠ h₁) (hle : s ≤ ms.balances h₁) :
    (holderRedeem ms h₁ s).balances h₂ = ms.balances h₂ ∧
    ∀ i : Fin n, requiredAmount (holderRedeem ms h₁ s).etf (ms.balances h₂) i ≤
      (holderRedeem ms h₁ s).etf.vaults i := by
  have hvalid' := holderRedeem_preserves_valid hvalid hmem₁ hle
  have hbal : (holderRedeem ms h₁ s).balances h₂ = ms.balances h₂ :=
    updateBal_other ms.balances (ms.balances h₁ - s) hne
  refine ⟨hbal, ?_⟩
  intro i
  rw [← hbal]
  exact holder_claim_covered hvalid' hmem₂ i

/-- Sequentially redeem the full balance of every holder in an arbitrary `order`. -/
def bankRunStep {n : Nat} (ms : MultiHolderState n) (order : List Nat) : MultiHolderState n :=
  match order with
  | [] => ms
  | h :: rest => bankRunStep (holderRedeem ms h (ms.balances h)) rest

/-- Every step in a bank-run full-redemption schedule is covered by every custody vault. -/
def BankRunCovered {n : Nat} (ms : MultiHolderState n) (order : List Nat) : Prop :=
  match order with
  | [] => True
  | h :: rest =>
    (∀ i : Fin n, requiredAmount ms.etf (ms.balances h) i ≤ ms.etf.vaults i) ∧
    ms.balances h ≤ ms.etf.totalSupply ∧
    BankRunCovered (holderRedeem ms h (ms.balances h)) rest

/-- Helper: `bankRunStep` preserves the holder list. -/
theorem bankRunStep_holders_eq {n : Nat} (ms : MultiHolderState n) (order : List Nat) :
    (bankRunStep ms order).holders = ms.holders := by
  induction order generalizing ms with
  | nil => rfl
  | cons x rest ih => exact ih (holderRedeem ms x (ms.balances x))

/-- Theorem M7 (Arbitrary-Order Bank-Run Solvency):
    Starting from ANY valid multi-holder state (even with `mintPaused = true`),
    any subset or arbitrary ordering `order` of holders can each redeem 100% of their
    balance with ZERO shortfall at every step, preserving solvency throughout. -/
theorem bank_run_arbitrary_order_solvent {n : Nat} (ms : MultiHolderState n) (order : List Nat)
    (hvalid : MultiHolderValid ms) (hsub : ∀ h, h ∈ order → h ∈ ms.holders) :
    BankRunCovered ms order ∧ MultiHolderValid (bankRunStep ms order) := by
  induction order generalizing ms with
  | nil =>
    exact ⟨trivial, hvalid⟩
  | cons h rest ih =>
    have hmem : h ∈ ms.holders := hsub h (List.Mem.head rest)
    have hcov : ∀ i : Fin n, requiredAmount ms.etf (ms.balances h) i ≤ ms.etf.vaults i :=
      holder_claim_covered hvalid hmem
    have hle : ms.balances h ≤ ms.etf.totalSupply := balance_le_totalSupply hvalid hmem
    have hvalidNext : MultiHolderValid (holderRedeem ms h (ms.balances h)) :=
      holderRedeem_preserves_valid hvalid hmem (Nat.le_refl _)
    have hsubRest : ∀ x, x ∈ rest → x ∈ (holderRedeem ms h (ms.balances h)).holders := by
      intro x hx
      exact hsub x (List.Mem.tail h hx)
    have ⟨hcovRest, hvalidFinal⟩ := ih (holderRedeem ms h (ms.balances h)) hvalidNext hsubRest
    exact ⟨⟨hcov, hle, hcovRest⟩, hvalidFinal⟩

/-- Helper: after a holder redeems their full balance, their balance is 0 and stays 0. -/
theorem bankRunStep_zero_after {n : Nat} (ms : MultiHolderState n) (order : List Nat) (h : Nat)
    (hzero : ms.balances h = 0) :
    (bankRunStep ms order).balances h = 0 := by
  induction order generalizing ms with
  | nil => exact hzero
  | cons x rest ih =>
    apply ih
    simp only [holderRedeem, updateBal]
    split
    · omega
    · exact hzero

/-- Helper: every holder appearing in `order` ends with balance 0 after `bankRunStep`. -/
theorem bankRunStep_clears_member {n : Nat} (ms : MultiHolderState n) (order : List Nat) {h : Nat}
    (hmem : h ∈ order) :
    (bankRunStep ms order).balances h = 0 := by
  induction order generalizing ms with
  | nil => cases hmem
  | cons x rest ih =>
    cases hmem with
    | head =>
      simp only [bankRunStep]
      apply bankRunStep_zero_after
      change updateBal ms.balances h (ms.balances h - ms.balances h) h = 0
      rw [updateBal_self]
      omega
    | tail _ htail =>
      exact ih (holderRedeem ms x (ms.balances x)) htail

/-- Helper: if all balances on `hs` are 0, their sum is 0. -/
theorem sumBalances_zero {hs : List Nat} {bal : Nat → Nat}
    (hall : ∀ h, h ∈ hs → bal h = 0) :
    sumBalances hs bal = 0 := by
  induction hs with
  | nil => rfl
  | cons x rest ih =>
    simp only [sumBalances, hall x (List.Mem.head rest)]
    rw [ih (fun y hy => hall y (List.Mem.tail x hy))]

/-- Theorem M8 (Full Bank-Run Unwind in Any Order):
    If `order` contains every holder in `ms.holders` (in ANY permutation/order),
    then after `bankRunStep ms order`, `totalSupply = 0`, every holder's balance is `0`,
    and every single redemption step was 100% covered with zero shortfall. -/
theorem bank_run_full_unwind {n : Nat} (ms : MultiHolderState n) (order : List Nat)
    (hvalid : MultiHolderValid ms)
    (hsub : ∀ h, h ∈ order → h ∈ ms.holders)
    (hcover : ∀ h, h ∈ ms.holders → h ∈ order) :
    BankRunCovered ms order ∧
    (bankRunStep ms order).etf.totalSupply = 0 ∧
    (∀ h, h ∈ ms.holders → (bankRunStep ms order).balances h = 0) ∧
    Solvent (bankRunStep ms order).etf := by
  have ⟨hcov, hvalidEnd⟩ := bank_run_arbitrary_order_solvent ms order hvalid hsub
  have hallZero : ∀ h, h ∈ ms.holders → (bankRunStep ms order).balances h = 0 :=
    fun h hmem => bankRunStep_clears_member ms order (hcover h hmem)
  have hsupplyZero : (bankRunStep ms order).etf.totalSupply = 0 := by
    rcases hvalidEnd with ⟨_, _, hsum⟩
    rw [← hsum, bankRunStep_holders_eq]
    exact sumBalances_zero hallZero
  exact ⟨hcov, hsupplyZero, hallZero, hvalidEnd.1⟩

end Laired

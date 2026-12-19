import Laired.Model

namespace Laired

/-- Exact machine integer upper bounds matching Rust `u64::MAX` and `u128::MAX`. -/
def MAX_U64 : Nat := 2 ^ 64 - 1
def MAX_U128 : Nat := 2 ^ 128 - 1

/-- Exact model of `programs/laired/src/math.rs::compute_component_amount`.
    Returns `some (shares * ups)` iff `shares > 0`, `ups > 0`, and the exact product
    fits in `u64`; otherwise `none` (Anchor returns `Err`). -/
def checkedComponentAmount (shares ups : Nat) : Option Nat :=
  if shares > 0 ∧ ups > 0 ∧ shares * ups ≤ MAX_U64 then
    some (shares * ups)
  else
    none

/-- Exact model of `programs/laired/src/math.rs::compute_mint_split`.
    Returns `some (user_shares, fee_shares)` iff `0 < shares ≤ MAX_U64` and
    `feeBps ≤ maxProtocolFeeBps (100)`; otherwise `none`. -/
def checkedMintSplit (shares feeBps : Nat) : Option (Nat × Nat) :=
  if shares > 0 ∧ shares ≤ MAX_U64 ∧ feeBps ≤ maxProtocolFeeBps then
    let fee := (shares * feeBps) / bpsDenominator
    some (shares - fee, fee)
  else
    none

/-- Theorem B1: Multiplying any two `u64` values NEVER overflows `u128`. -/
theorem u64_mul_fits_u128 (a b : Nat) (ha : a ≤ MAX_U64) (hb : b ≤ MAX_U64) :
    a * b ≤ MAX_U128 := by
  have h1 : a * b ≤ MAX_U64 * MAX_U64 := Nat.mul_le_mul ha hb
  have h2 : MAX_U64 * MAX_U64 ≤ MAX_U128 := by decide
  exact Nat.le_trans h1 h2

/-- Theorem B2: `checkedComponentAmount` never silently truncates or overflows `u64`.
    Whenever it returns `some amt`, `amt` equals the exact mathematical product `shares * ups`,
    is strictly positive, and fits in `u64`. -/
theorem checkedComponentAmount_exact {shares ups amt : Nat}
    (h : checkedComponentAmount shares ups = some amt) :
    amt = shares * ups ∧ amt > 0 ∧ amt ≤ MAX_U64 := by
  unfold checkedComponentAmount at h
  split at h
  · rename_i hcond
    injection h with heq
    subst heq
    exact ⟨rfl, Nat.mul_pos hcond.1 hcond.2.1, hcond.2.2⟩
  · cases h

/-- Theorem B3: Zero under-collateralization in checked component math.
    Depositing `amt` returned by `checkedComponentAmount` increases the vault by the
    exact mathematical backing `shares * ups`, preserving `vault ≥ totalSupply * ups`. -/
theorem checkedComponentAmount_no_undercollateralization
    {vault totalSupply shares ups amt : Nat}
    (hsol : vault ≥ totalSupply * ups)
    (h : checkedComponentAmount shares ups = some amt) :
    vault + amt ≥ (totalSupply + shares) * ups := by
  have ⟨heq, _, _⟩ := checkedComponentAmount_exact h
  rw [heq, Nat.add_mul]
  exact Nat.add_le_add_right hsol (shares * ups)

/-- Theorem B4: Intermediate `u128` fee calculation in `compute_mint_split` NEVER overflows
    `u128`, and the resulting `fee_shares` always fits in `u64`. -/
theorem checkedMintSplit_no_u128_overflow (shares feeBps : Nat)
    (hs : shares ≤ MAX_U64) (hf : feeBps ≤ maxProtocolFeeBps) :
    shares * feeBps ≤ MAX_U128 ∧ (shares * feeBps) / bpsDenominator ≤ MAX_U64 := by
  have hfeeU64 : feeBps ≤ MAX_U64 := by
    have h100 : maxProtocolFeeBps ≤ MAX_U64 := by decide
    exact Nat.le_trans hf h100
  constructor
  · exact u64_mul_fits_u128 shares feeBps hs hfeeU64
  · unfold maxProtocolFeeBps bpsDenominator at *
    have h1 : shares * feeBps ≤ shares * 100 := Nat.mul_le_mul_left shares hf
    have h2 : (shares * feeBps) / 10000 ≤ shares := by omega
    exact Nat.le_trans h2 hs

/-- Theorem B5: Whenever `checkedMintSplit` succeeds, `user_shares + fee_shares = shares`,
    `user_shares > 0`, and both outputs fit strictly inside `u64` (zero inflation, zero truncation). -/
theorem checkedMintSplit_exact_conservation {shares feeBps u f : Nat}
    (h : checkedMintSplit shares feeBps = some (u, f)) :
    u + f = shares ∧ u > 0 ∧ u ≤ MAX_U64 ∧ f ≤ MAX_U64 := by
  unfold checkedMintSplit at h
  split at h
  · rename_i hcond
    rcases hcond with ⟨hpos, hmax, hfee⟩
    injection h with heq
    have hu : u = shares - (shares * feeBps) / bpsDenominator := by
      simpa using congrArg Prod.fst heq.symm
    have hf : f = (shares * feeBps) / bpsDenominator := by
      simpa using congrArg Prod.snd heq.symm
    subst hu
    subst hf
    unfold maxProtocolFeeBps bpsDenominator at *
    have hmul : shares * feeBps ≤ shares * 100 := Nat.mul_le_mul_left shares hfee
    refine ⟨?_, ?_, ?_, ?_⟩ <;> omega
  · cases h

end Laired

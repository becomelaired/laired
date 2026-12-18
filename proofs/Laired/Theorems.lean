import Laired.Model
import Laired.Invariants

namespace Laired

/-! ## 1. Initialization Solvency -/

/-- Theorem 1: An initialized empty ETF satisfies both exact 1:1 backing and solvency. -/
theorem init_exact_backing {n : Nat} (weights : Fin n → Nat) (mintFeeBps : Nat) :
    ExactBacking (initEtf weights mintFeeBps) := by
  intro i
  simp [initEtf]

theorem init_solvent {n : Nat} (weights : Fin n → Nat) (mintFeeBps : Nat) :
    Solvent (initEtf weights mintFeeBps) :=
  exact_implies_solvent (init_exact_backing weights mintFeeBps)

/-! ## 2. Mint Preserves Solvency & Exact Backing -/

/-- Theorem 2a: Every mint preserves 1:1 backing solvency for every component. -/
theorem mint_preserves_solvency {n : Nat} (st : EtfState n) (s : Nat)
    (hsol : Solvent st) :
    Solvent (applyMint st s) := by
  intro i
  simp only [applyMint, requiredAmount]
  have hi : st.totalSupply * st.weights i ≤ st.vaults i := hsol i
  rw [Nat.add_mul]
  exact Nat.add_le_add_right hi (s * st.weights i)

/-- Theorem 2b: Under exact backing, minting preserves exact equality. -/
theorem mint_preserves_exact_backing {n : Nat} (st : EtfState n) (s : Nat)
    (hex : ExactBacking st) :
    ExactBacking (applyMint st s) := by
  intro i
  simp only [applyMint, requiredAmount]
  rw [hex i, Nat.add_mul]

/-! ## 3. Redeem Preserves Solvency & Exact Backing -/

/-- Helper: under solvency and `s ≤ totalSupply`, every vault covers `s * weights i`. -/
theorem vault_covers_redemption {n : Nat} (st : EtfState n) (s : Nat)
    (hsol : Solvent st) (hs : s ≤ st.totalSupply) (i : Fin n) :
    requiredAmount st s i ≤ st.vaults i := by
  simp only [requiredAmount]
  have h1 : s * st.weights i ≤ st.totalSupply * st.weights i :=
    Nat.mul_le_mul_right (st.weights i) hs
  exact Nat.le_trans h1 (hsol i)

/-- Theorem 3a: Every valid redeem preserves 1:1 backing solvency for every component. -/
theorem redeem_preserves_solvency {n : Nat} (st : EtfState n) (s : Nat)
    (hsol : Solvent st) (hs : s ≤ st.totalSupply) :
    Solvent (applyRedeem st s) := by
  intro i
  simp only [applyRedeem, requiredAmount]
  have hi : st.totalSupply * st.weights i ≤ st.vaults i := hsol i
  have hsub : (st.totalSupply - s) * st.weights i + s * st.weights i = st.totalSupply * st.weights i := by
    rw [← Nat.add_mul, Nat.sub_add_cancel hs]
  have hle : (st.totalSupply - s) * st.weights i + s * st.weights i ≤ st.vaults i := by
    rw [hsub]
    exact hi
  exact Nat.le_sub_of_add_le hle

/-- Theorem 3b: Under exact backing, every valid redeem preserves exact equality. -/
theorem redeem_preserves_exact_backing {n : Nat} (st : EtfState n) (s : Nat)
    (hex : ExactBacking st) (_hs : s ≤ st.totalSupply) :
    ExactBacking (applyRedeem st s) := by
  intro i
  simp only [applyRedeem, requiredAmount]
  rw [hex i, Nat.sub_mul]

/-! ## 4. Pause Preserves Solvency & Immutability -/

/-- Theorem 4: Pausing or unpausing mints leaves vaults, supply, and weights unchanged
    and preserves solvency. -/
theorem pause_preserves_solvency {n : Nat} (st : EtfState n) (p : Bool)
    (hsol : Solvent st) :
    Solvent (applySetMintPaused st p) := by
  intro i
  simpa [applySetMintPaused] using hsol i

theorem pause_preserves_vaults_and_supply {n : Nat} (st : EtfState n) (p : Bool) :
    (applySetMintPaused st p).vaults = st.vaults ∧
    (applySetMintPaused st p).totalSupply = st.totalSupply ∧
    (applySetMintPaused st p).weights = st.weights := by
  simp [applySetMintPaused]

/-! ## 5. Unconditional Anytime Redeemability -/

/-- Theorem 5: Under the solvency invariant, ANY holder with `0 < s ≤ totalSupply`
    can ALWAYS redeem `s` shares — even when `mintPaused = true` — and every
    custody vault is guaranteed to hold at least `s * weights i`. -/
theorem unconditional_redeemability {n : Nat} (st : EtfState n) (s : Nat)
    (hsol : Solvent st) (hpos : 0 < s) (hs : s ≤ st.totalSupply) :
    ValidOp st (Op.redeem s) ∧
    (∀ i : Fin n, requiredAmount st s i ≤ st.vaults i) ∧
    Solvent (applyRedeem st s) := by
  refine ⟨⟨hpos, hs⟩, ?_, redeem_preserves_solvency st s hsol hs⟩
  intro i
  exact vault_covers_redemption st s hsol hs i

/-! ## 6. Zero Dilution -/

/-- Theorem 6a: Minting never dilutes per-share backing of any component below `weights i`. -/
theorem zero_dilution_mint {n : Nat} (st : EtfState n) (s : Nat)
    (hsol : Solvent st) :
    NoDilution (applyMint st s) :=
  solvent_implies_no_dilution (mint_preserves_solvency st s hsol)

/-- Theorem 6b: Redeeming never dilutes per-share backing of any remaining share below `weights i`. -/
theorem zero_dilution_redeem {n : Nat} (st : EtfState n) (s : Nat)
    (hsol : Solvent st) (hs : s ≤ st.totalSupply) :
    NoDilution (applyRedeem st s) :=
  solvent_implies_no_dilution (redeem_preserves_solvency st s hsol hs)

/-- Theorem 6c: Combined zero-dilution across any valid protocol operation. -/
theorem zero_dilution {n : Nat} (st : EtfState n) (op : Op)
    (hsol : Solvent st) (hvalid : ValidOp st op) :
    NoDilution (step st op) := by
  cases op with
  | mint s =>
    exact zero_dilution_mint st s hsol
  | redeem s =>
    exact zero_dilution_redeem st s hsol hvalid.2
  | setMintPaused p =>
    exact solvent_implies_no_dilution (pause_preserves_solvency st p hsol)

/-! ## 7. Conservation of Underlying Tokens -/

/-- Theorem 7a: Across a mint, `userBalance + vaultBalance` is strictly conserved
    for every component `i`. -/
theorem conservation_of_underlying_mint {n : Nat} (st : EtfState n) (s : Nat)
    (userBal : Fin n → Nat)
    (hbal : ∀ i, requiredAmount st s i ≤ userBal i) (i : Fin n) :
    (userBal i - requiredAmount st s i) + (applyMint st s).vaults i =
      userBal i + st.vaults i := by
  simp only [applyMint]
  have h := hbal i
  omega

/-- Theorem 7b: Across a redeem, `userBalance + vaultBalance` is strictly conserved
    for every component `i`. -/
theorem conservation_of_underlying_redeem {n : Nat} (st : EtfState n) (s : Nat)
    (userBal : Fin n → Nat)
    (hsol : Solvent st) (hs : s ≤ st.totalSupply) (i : Fin n) :
    (userBal i + requiredAmount st s i) + (applyRedeem st s).vaults i =
      userBal i + st.vaults i := by
  simp only [applyRedeem]
  have h := vault_covers_redemption st s hsol hs i
  omega

/-! ## 8. Full Unwind Clears Supply & Leaves Zero Trapped Funds -/

/-- Theorem 8a: Redeeming `s = totalSupply` clears `totalSupply` to `0` while preserving solvency. -/
theorem full_unwind_clears_supply {n : Nat} (st : EtfState n) (hsol : Solvent st) :
    (applyRedeem st st.totalSupply).totalSupply = 0 ∧
    Solvent (applyRedeem st st.totalSupply) := by
  constructor
  · simp [applyRedeem]
  · exact redeem_preserves_solvency st st.totalSupply hsol (Nat.le_refl _)

/-- Theorem 8b: Under exact 1:1 backing, full unwind drains every vault to exactly `0`,
    proving zero dust or trapped user funds. -/
theorem full_unwind_zero_trapped_funds {n : Nat} (st : EtfState n) (hex : ExactBacking st) :
    (applyRedeem st st.totalSupply).totalSupply = 0 ∧
    ∀ i : Fin n, (applyRedeem st st.totalSupply).vaults i = 0 := by
  constructor
  · simp [applyRedeem]
  · intro i
    simp [applyRedeem, requiredAmount, hex i]

/-! ## 9. Mint Fee Split Conservation & Positivity -/

/-- Theorem 9a: Fee shares + user shares always equals total minted shares `s`. -/
theorem mint_fee_split_conserved (s feeBps : Nat) (hfee : feeBps ≤ maxProtocolFeeBps) :
    userShares s feeBps + feeShares s feeBps = s := by
  unfold userShares feeShares maxProtocolFeeBps bpsDenominator at *
  have hle : (s * feeBps) / 10000 ≤ s := by
    have h1 : s * feeBps ≤ s * 100 := Nat.mul_le_mul_left s hfee
    omega
  omega

/-- Theorem 9b: For any `s ≥ 1` and `feeBps ≤ 100` (1%), the user strictly receives at least 1 share. -/
theorem mint_fee_user_positive (s feeBps : Nat) (hpos : s > 0) (hfee : feeBps ≤ maxProtocolFeeBps) :
    userShares s feeBps > 0 := by
  unfold userShares feeShares maxProtocolFeeBps bpsDenominator at *
  have h1 : s * feeBps ≤ s * 100 := Nat.mul_le_mul_left s hfee
  omega

/-! ## 10. Multi-Step Trace Solvency & Unconditional Redeemability -/

/-- Single valid step preserves solvency. -/
theorem step_preserves_solvency {n : Nat} (st : EtfState n) (op : Op)
    (hsol : Solvent st) (hvalid : ValidOp st op) :
    Solvent (step st op) := by
  cases op with
  | mint s => exact mint_preserves_solvency st s hsol
  | redeem s => exact redeem_preserves_solvency st s hsol hvalid.2
  | setMintPaused p => exact pause_preserves_solvency st p hsol

/-- Theorem 10: By induction over any arbitrary sequence of valid protocol operations
    starting from an initialized ETF, the resulting state is ALWAYS solvent,
    zero-dilution holds, and any holder with `0 < s ≤ totalSupply` can unconditionally redeem. -/
theorem trace_solvency_from {n : Nat} {st st' : EtfState n} {ops : List Op}
    (hsol : Solvent st) (htrace : ValidTrace st ops st') :
    Solvent st' := by
  induction htrace with
  | nil _ => exact hsol
  | cons hvalid _ ih => exact ih (step_preserves_solvency _ _ hsol hvalid)

theorem trace_solvency {n : Nat} (weights : Fin n → Nat) (mintFeeBps : Nat)
    (ops : List Op) (st' : EtfState n)
    (htrace : ValidTrace (initEtf weights mintFeeBps) ops st') :
    Solvent st' ∧
    NoDilution st' ∧
    (∀ s, 0 < s → s ≤ st'.totalSupply →
      ValidOp st' (Op.redeem s) ∧
      (∀ i : Fin n, requiredAmount st' s i ≤ st'.vaults i)) := by
  have hsol : Solvent st' := trace_solvency_from (init_solvent weights mintFeeBps) htrace
  refine ⟨hsol, solvent_implies_no_dilution hsol, ?_⟩
  intro s hpos hs
  exact ⟨⟨hpos, hs⟩, fun i => vault_covers_redemption st' s hsol hs i⟩

end Laired

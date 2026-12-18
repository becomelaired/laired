import Laired.Model

namespace Laired

/-- 1:1 Backing Solvency Invariant:
    Every custody vault holds at least `totalSupply * weights i` base units. -/
def Solvent {n : Nat} (st : EtfState n) : Prop :=
  ∀ i : Fin n, st.vaults i ≥ st.totalSupply * st.weights i

/-- Exact 1:1 Backing Invariant (when no external surplus has been donated to vaults). -/
def ExactBacking {n : Nat} (st : EtfState n) : Prop :=
  ∀ i : Fin n, st.vaults i = st.totalSupply * st.weights i

/-- Every exact-backed ETF is solvent. -/
theorem exact_implies_solvent {n : Nat} {st : EtfState n} (h : ExactBacking st) :
    Solvent st := by
  intro i
  rw [h i]
  exact Nat.le_refl _

/-- Per-share backing of component `i` (in raw base units) is at least `weights i`
    whenever `totalSupply > 0` and `Solvent st` holds. -/
def NoDilution {n : Nat} (st : EtfState n) : Prop :=
  st.totalSupply > 0 → ∀ i : Fin n, st.vaults i / st.totalSupply ≥ st.weights i

/-- Solvency implies per-share backing is always at least `weights i`. -/
theorem solvent_implies_no_dilution {n : Nat} {st : EtfState n} (h : Solvent st) :
    NoDilution st := by
  intro hpos i
  have hsol : st.totalSupply * st.weights i ≤ st.vaults i := h i
  have hmul : st.weights i * st.totalSupply ≤ st.vaults i := by
    rw [Nat.mul_comm]
    exact hsol
  exact (Nat.le_div_iff_mul_le hpos).mpr hmul

end Laired

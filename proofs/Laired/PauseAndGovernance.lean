import Laired.Model
import Laired.Invariants
import Laired.MultiHolder
import Laired.FeeAccounting

namespace Laired

/-- Protocol-level governance configuration matching Solana `ProtocolConfig`. -/
structure ProtocolConfigState where
  authority        : Nat
  treasury         : Nat
  maxMintFeeBps    : Nat
  globalMintPaused : Bool
  deriving Repr, DecidableEq

/-- Full on-chain ETF state including `etfMintPaused` and `finalized` flags. -/
structure FullEtfState (n : Nat) where
  weights       : Fin n → Nat
  vaults        : Fin n → Nat
  totalSupply   : Nat
  mintFeeBps    : Nat
  etfMintPaused : Bool
  finalized     : Bool

/-- Combined protocol + ETF + multi-holder state for governance and pause proofs. -/
structure GovernanceState (n : Nat) where
  config   : ProtocolConfigState
  etf      : FullEtfState n
  holders  : List Nat
  balances : Nat → Nat

/-- 1:1 vault solvency invariant for `GovernanceState`. -/
def GovSolvent {n : Nat} (gs : GovernanceState n) : Prop :=
  ∀ i : Fin n, gs.etf.vaults i ≥ gs.etf.totalSupply * gs.etf.weights i

/-- Exact 1:1 vault backing invariant for `GovernanceState`. -/
def GovExactBacking {n : Nat} (gs : GovernanceState n) : Prop :=
  ∀ i : Fin n, gs.etf.vaults i = gs.etf.totalSupply * gs.etf.weights i

/-- Full protocol well-formedness invariant under governance + multi-holder accounting. -/
def GovValid {n : Nat} (gs : GovernanceState n) : Prop :=
  GovSolvent gs ∧
  NodupList gs.holders ∧
  sumBalances gs.holders gs.balances = gs.etf.totalSupply ∧
  gs.config.maxMintFeeBps ≤ maxProtocolFeeBps ∧
  gs.etf.mintFeeBps ≤ maxProtocolFeeBps

/-- Exact 1:1 protocol well-formedness invariant. -/
def GovExactValid {n : Nat} (gs : GovernanceState n) : Prop :=
  GovExactBacking gs ∧
  NodupList gs.holders ∧
  sumBalances gs.holders gs.balances = gs.etf.totalSupply ∧
  gs.config.maxMintFeeBps ≤ maxProtocolFeeBps ∧
  gs.etf.mintFeeBps ≤ maxProtocolFeeBps

/-- Exact component collateral claim of holder `h` for component `i`. -/
def holderClaim {n : Nat} (gs : GovernanceState n) (h : Nat) (i : Fin n) : Nat :=
  gs.balances h * gs.etf.weights i

/-- All admin, governance, pause, lifecycle, and user operations on a Laired ETF. -/
inductive GovernanceTraceOp (n : Nat) where
  | mint (holder : Nat) (s : Nat)
  | redeem (holder : Nat) (s : Nat)
  | setEtfMintPaused (p : Bool)
  | setGlobalMintPaused (p : Bool)
  | updateProtocolConfig (newTreasury : Nat) (newMaxFeeBps : Nat)
  | addComponentWeight (idx : Fin n) (newWeight : Nat)
  | finalizeEtf
  deriving Repr, DecidableEq

/-- Preconditions enforced by the Laired Solana Anchor program.
    Critically:
    - `mint` requires `finalized = true`, `etfMintPaused = false`, and `globalMintPaused = false`.
    - `redeem` has NO `etfMintPaused` and NO `globalMintPaused` guard (unconditional exit).
    - `addComponentWeight` requires `finalized = false` (and `totalSupply = 0`). -/
def ValidGovOp {n : Nat} (gs : GovernanceState n) : GovernanceTraceOp n → Prop
  | GovernanceTraceOp.mint h s =>
      gs.etf.finalized = true ∧
      gs.etf.etfMintPaused = false ∧
      gs.config.globalMintPaused = false ∧
      s > 0 ∧
      h ∈ gs.holders ∧
      gs.config.treasury ∈ gs.holders
  | GovernanceTraceOp.redeem h s =>
      gs.etf.finalized = true ∧
      s > 0 ∧
      h ∈ gs.holders ∧
      s ≤ gs.balances h
  | GovernanceTraceOp.setEtfMintPaused _ => True
  | GovernanceTraceOp.setGlobalMintPaused _ => True
  | GovernanceTraceOp.updateProtocolConfig _ newMaxFeeBps =>
      newMaxFeeBps ≤ maxProtocolFeeBps
  | GovernanceTraceOp.addComponentWeight _ _ =>
      gs.etf.finalized = false ∧ gs.etf.totalSupply = 0
  | GovernanceTraceOp.finalizeEtf =>
      gs.etf.finalized = false

/-- Apply fee-split mint balances: `holder` receives `userShares`, `treasury` receives `feeShares`. -/
def applyGovMintBalances (bal : Nat → Nat) (holder treasury s feeBps : Nat) : Nat → Nat :=
  if holder = treasury then
    updateBal bal holder (bal holder + s)
  else
    let bal1 := updateBal bal holder (bal holder + userShares s feeBps)
    updateBal bal1 treasury (bal1 treasury + feeShares s feeBps)

/-- Execute a single governance or user operation. -/
def govStep {n : Nat} (gs : GovernanceState n) : GovernanceTraceOp n → GovernanceState n
  | GovernanceTraceOp.mint h s =>
      { gs with
        etf := { gs.etf with
          vaults := fun i => gs.etf.vaults i + s * gs.etf.weights i
          totalSupply := gs.etf.totalSupply + s }
        balances := applyGovMintBalances gs.balances h gs.config.treasury s gs.etf.mintFeeBps }
  | GovernanceTraceOp.redeem h s =>
      { gs with
        etf := { gs.etf with
          vaults := fun i => gs.etf.vaults i - s * gs.etf.weights i
          totalSupply := gs.etf.totalSupply - s }
        balances := updateBal gs.balances h (gs.balances h - s) }
  | GovernanceTraceOp.setEtfMintPaused p =>
      { gs with etf := { gs.etf with etfMintPaused := p } }
  | GovernanceTraceOp.setGlobalMintPaused p =>
      { gs with config := { gs.config with globalMintPaused := p } }
  | GovernanceTraceOp.updateProtocolConfig newTreasury newMaxFeeBps =>
      { gs with config := { gs.config with treasury := newTreasury, maxMintFeeBps := newMaxFeeBps } }
  | GovernanceTraceOp.addComponentWeight idx newWeight =>
      { gs with etf := { gs.etf with weights := fun i => if i = idx then newWeight else gs.etf.weights i } }
  | GovernanceTraceOp.finalizeEtf =>
      { gs with etf := { gs.etf with finalized := true } }

/-- Multi-step valid governance + user execution trace. -/
inductive ValidGovTrace {n : Nat} : GovernanceState n → List (GovernanceTraceOp n) → GovernanceState n → Prop
  | nil (gs : GovernanceState n) : ValidGovTrace gs [] gs
  | cons {gs gs' : GovernanceState n} {op : GovernanceTraceOp n} {ops : List (GovernanceTraceOp n)}
      (hvalid : ValidGovOp gs op)
      (hrest : ValidGovTrace (govStep gs op) ops gs') :
      ValidGovTrace gs (op :: ops) gs'

/-- Helper: fee-split mint updates `sumBalances` by exact gross `s`. -/
theorem sumBalances_applyGovMintBalances
    {hs : List Nat} {bal : Nat → Nat} {holder treasury s feeBps : Nat}
    (hnodup : NodupList hs)
    (hHolder : holder ∈ hs)
    (hTreasury : treasury ∈ hs)
    (hfee : feeBps ≤ maxProtocolFeeBps) :
    sumBalances hs (applyGovMintBalances bal holder treasury s feeBps) =
      sumBalances hs bal + s := by
  unfold applyGovMintBalances
  split
  · next heq =>
    exact sumBalances_update_add hnodup hHolder
  · next hne =>
    dsimp only
    rw [sumBalances_update_add hnodup hTreasury]
    rw [sumBalances_update_add hnodup hHolder]
    have hcons := fee_share_conservation s feeBps hfee
    omega

-- ============================================================================
-- SECTION A: PAUSE ISOLATION (Theorems PG1–PG8)
-- ============================================================================

/-- Theorem PG1: Per-ETF mint pause strictly blocks all new mints. -/
theorem etf_pause_blocks_mint {n : Nat} {gs : GovernanceState n} {h s : Nat}
    (hpaused : gs.etf.etfMintPaused = true) :
    ¬ ValidGovOp gs (GovernanceTraceOp.mint h s) := by
  intro hv
  rcases hv with ⟨_, hnotPaused, _⟩
  rw [hpaused] at hnotPaused
  cases hnotPaused

/-- Theorem PG2: Global protocol mint pause strictly blocks all new mints. -/
theorem global_pause_blocks_mint {n : Nat} {gs : GovernanceState n} {h s : Nat}
    (hpaused : gs.config.globalMintPaused = true) :
    ¬ ValidGovOp gs (GovernanceTraceOp.mint h s) := by
  intro hv
  rcases hv with ⟨_, _, hnotGlobal, _⟩
  rw [hpaused] at hnotGlobal
  cases hnotGlobal

/-- Theorem PG3: Calling `setEtfMintPaused true` immediately blocks any subsequent mint. -/
theorem setEtfMintPaused_blocks_next_mint {n : Nat} (gs : GovernanceState n) (h s : Nat) :
    ¬ ValidGovOp (govStep gs (GovernanceTraceOp.setEtfMintPaused true)) (GovernanceTraceOp.mint h s) := by
  exact etf_pause_blocks_mint rfl

/-- Theorem PG4: Calling `setGlobalMintPaused true` immediately blocks any subsequent mint. -/
theorem setGlobalMintPaused_blocks_next_mint {n : Nat} (gs : GovernanceState n) (h s : Nat) :
    ¬ ValidGovOp (govStep gs (GovernanceTraceOp.setGlobalMintPaused true)) (GovernanceTraceOp.mint h s) := by
  exact global_pause_blocks_mint rfl

/-- Theorem PG5: Per-ETF pause NEVER blocks any holder from redeeming their shares. -/
theorem redeem_valid_when_etf_paused {n : Nat} {gs : GovernanceState n} {h s : Nat}
    (hfin : gs.etf.finalized = true)
    (_hpaused : gs.etf.etfMintPaused = true)
    (hpos : s > 0)
    (hmem : h ∈ gs.holders)
    (hle : s ≤ gs.balances h) :
    ValidGovOp gs (GovernanceTraceOp.redeem h s) := by
  exact ⟨hfin, hpos, hmem, hle⟩

/-- Theorem PG6: Simultaneous global AND per-ETF pause NEVER blocks any holder from redeeming. -/
theorem redeem_valid_when_globally_paused {n : Nat} {gs : GovernanceState n} {h s : Nat}
    (hfin : gs.etf.finalized = true)
    (_hglobal : gs.config.globalMintPaused = true)
    (_hetf : gs.etf.etfMintPaused = true)
    (hpos : s > 0)
    (hmem : h ∈ gs.holders)
    (hle : s ≤ gs.balances h) :
    ValidGovOp gs (GovernanceTraceOp.redeem h s) := by
  exact ⟨hfin, hpos, hmem, hle⟩

/-- Theorem PG7: Pausing mints (global or per-ETF) never alters redeem payout or vault availability. -/
theorem pause_does_not_alter_redeem_payout {n : Nat} {gs : GovernanceState n} {h s : Nat}
    (hvalid : GovValid gs)
    (hmem : h ∈ gs.holders)
    (hle : s ≤ gs.balances h)
    (pEtf pGlobal : Bool) :
    let gsPaused := govStep (govStep gs (GovernanceTraceOp.setEtfMintPaused pEtf))
      (GovernanceTraceOp.setGlobalMintPaused pGlobal)
    (∀ i : Fin n, s * gsPaused.etf.weights i = s * gs.etf.weights i) ∧
    (∀ i : Fin n, gsPaused.etf.vaults i ≥ s * gsPaused.etf.weights i) := by
  rcases hvalid with ⟨hsolv, _, hsum, _, _⟩
  dsimp only [govStep]
  refine ⟨fun _ => rfl, fun i => ?_⟩
  have hbalLe : gs.balances h ≤ gs.etf.totalSupply := by
    rw [← hsum]
    exact mem_le_sumBalances hmem
  have hsLe : s ≤ gs.etf.totalSupply := Nat.le_trans hle hbalLe
  have hmul : s * gs.etf.weights i ≤ gs.etf.totalSupply * gs.etf.weights i :=
    Nat.mul_le_mul_right (gs.etf.weights i) hsLe
  exact Nat.le_trans hmul (hsolv i)

/-- Helper: redeeming `s` shares preserves `GovValid` and pause flags. -/
theorem govStep_redeem_preserves_valid {n : Nat} {gs : GovernanceState n} {h s : Nat}
    (hvalid : GovValid gs)
    (hop : ValidGovOp gs (GovernanceTraceOp.redeem h s)) :
    GovValid (govStep gs (GovernanceTraceOp.redeem h s)) := by
  rcases hvalid with ⟨hsolv, hnodup, hsum, hmaxFee, hetfFee⟩
  rcases hop with ⟨_, _, hmem, hle⟩
  have hbalLe : gs.balances h ≤ gs.etf.totalSupply := by
    rw [← hsum]
    exact mem_le_sumBalances hmem
  have hsLe : s ≤ gs.etf.totalSupply := Nat.le_trans hle hbalLe
  refine ⟨?_, hnodup, ?_, hmaxFee, hetfFee⟩
  · intro i
    dsimp only [govStep]
    have hvi := hsolv i
    rw [Nat.sub_mul]
    omega
  · dsimp only [govStep]
    rw [sumBalances_update_sub hnodup hmem hle, hsum]

/-- Helper: redeeming `s` shares preserves `GovExactValid`. -/
theorem govStep_redeem_preserves_exact_valid {n : Nat} {gs : GovernanceState n} {h s : Nat}
    (hvalid : GovExactValid gs)
    (hop : ValidGovOp gs (GovernanceTraceOp.redeem h s)) :
    GovExactValid (govStep gs (GovernanceTraceOp.redeem h s)) := by
  rcases hvalid with ⟨hexact, hnodup, hsum, hmaxFee, hetfFee⟩
  rcases hop with ⟨_, _, hmem, hle⟩
  have hbalLe : gs.balances h ≤ gs.etf.totalSupply := by
    rw [← hsum]
    exact mem_le_sumBalances hmem
  have hsLe : s ≤ gs.etf.totalSupply := Nat.le_trans hle hbalLe
  refine ⟨?_, hnodup, ?_, hmaxFee, hetfFee⟩
  · intro i
    dsimp only [govStep]
    have hvi := hexact i
    rw [Nat.sub_mul, hvi]
  · dsimp only [govStep]
    rw [sumBalances_update_sub hnodup hmem hle, hsum]

/-- Helper: unwinding a sublist of holders to zero balance while globally paused. -/
theorem unwind_holders_while_paused {n : Nat} :
    ∀ (targets : List Nat) (gs : GovernanceState n),
      GovExactValid gs →
      gs.etf.finalized = true →
      gs.config.globalMintPaused = true →
      gs.etf.etfMintPaused = true →
      (∀ x, x ∈ targets → x ∈ gs.holders) →
      ∃ (ops : List (GovernanceTraceOp n)) (gs' : GovernanceState n),
        ValidGovTrace gs ops gs' ∧
        GovExactValid gs' ∧
        gs'.config.globalMintPaused = true ∧
        gs'.etf.etfMintPaused = true ∧
        gs'.holders = gs.holders ∧
        (∀ x, x ∈ targets → gs'.balances x = 0) ∧
        (∀ x, x ∉ targets → gs'.balances x = gs.balances x)
  | [], gs, hv, _, hglob, hetf, _ =>
      ⟨[], gs, ValidGovTrace.nil gs, hv, hglob, hetf, rfl,
        fun _ hx => False.elim (List.not_mem_nil hx), fun _ _ => rfl⟩
  | h :: rest, gs, hv, hfin, hglob, hetf, hsub => by
      have hmem : h ∈ gs.holders := hsub h (List.Mem.head rest)
      have hsubRest : ∀ x, x ∈ rest → x ∈ gs.holders :=
        fun x hx => hsub x (List.Mem.tail h hx)
      by_cases hzero : gs.balances h = 0
      · obtain ⟨ops, gs', htrace, hv', hglob', hetf', hholders', hzeroRest, hotherRest⟩ :=
          unwind_holders_while_paused rest gs hv hfin hglob hetf hsubRest
        refine ⟨ops, gs', htrace, hv', hglob', hetf', hholders', ?_, ?_⟩
        · intro x hx
          cases hx with
          | head =>
            by_cases hInRest : h ∈ rest
            · exact hzeroRest h hInRest
            · rw [hotherRest h hInRest, hzero]
          | tail _ htail => exact hzeroRest x htail
        · intro x hxNot
          have hxNotRest : x ∉ rest := fun hm => hxNot (List.Mem.tail h hm)
          exact hotherRest x hxNotRest
      · have hpos : gs.balances h > 0 := Nat.pos_of_ne_zero hzero
        have hop : ValidGovOp gs (GovernanceTraceOp.redeem h (gs.balances h)) :=
          ⟨hfin, hpos, hmem, Nat.le_refl _⟩
        let gs1 := govStep gs (GovernanceTraceOp.redeem h (gs.balances h))
        have hv1 : GovExactValid gs1 := govStep_redeem_preserves_exact_valid hv hop
        have hfin1 : gs1.etf.finalized = true := hfin
        have hglob1 : gs1.config.globalMintPaused = true := hglob
        have hetf1 : gs1.etf.etfMintPaused = true := hetf
        have hsubRest1 : ∀ x, x ∈ rest → x ∈ gs1.holders := hsubRest
        obtain ⟨ops, gs', htrace, hv', hglob', hetf', hholders', hzeroRest, hotherRest⟩ :=
          unwind_holders_while_paused rest gs1 hv1 hfin1 hglob1 hetf1 hsubRest1
        refine ⟨GovernanceTraceOp.redeem h (gs.balances h) :: ops, gs',
          ValidGovTrace.cons hop htrace, hv', hglob', hetf', hholders', ?_, ?_⟩
        · intro x hx
          cases hx with
          | head =>
            by_cases hInRest : h ∈ rest
            · exact hzeroRest h hInRest
            · rw [hotherRest h hInRest]
              dsimp only [gs1, govStep]
              rw [updateBal_self]
              omega
          | tail _ htail => exact hzeroRest x htail
        · intro x hxNot
          have hxNe : x ≠ h := fun heq => hxNot (heq ▸ List.Mem.head rest)
          have hxNotRest : x ∉ rest := fun hm => hxNot (List.Mem.tail h hm)
          rw [hotherRest x hxNotRest]
          dsimp only [gs1, govStep]
          exact updateBal_other gs.balances (gs.balances h - gs.balances h) hxNe

/-- Helper: if every member of `hs` has balance 0, `sumBalances hs bal = 0`. -/
theorem sumBalances_eq_zero_of_all_zero {hs : List Nat} {bal : Nat → Nat}
    (hall : ∀ x, x ∈ hs → bal x = 0) :
    sumBalances hs bal = 0 := by
  induction hs with
  | nil => rfl
  | cons x rest ih =>
    simp only [sumBalances, hall x (List.Mem.head rest), Nat.zero_add]
    exact ih (fun y hy => hall y (List.Mem.tail x hy))

/-- Theorem PG8: Full multi-holder bank-run unwind while globally paused AND per-ETF paused.
    Every holder redeems 100% of their shares to 0 balance, `totalSupply` reaches 0,
    and every custody vault drains cleanly to 0 dust. -/
theorem full_bank_run_unwind_while_globally_paused {n : Nat} {gs : GovernanceState n}
    (hvalid : GovExactValid gs)
    (hfin : gs.etf.finalized = true)
    (hglob : gs.config.globalMintPaused = true)
    (hetf : gs.etf.etfMintPaused = true) :
    ∃ (ops : List (GovernanceTraceOp n)) (gs' : GovernanceState n),
      ValidGovTrace gs ops gs' ∧
      gs'.config.globalMintPaused = true ∧
      gs'.etf.etfMintPaused = true ∧
      (∀ h, h ∈ gs'.holders → gs'.balances h = 0) ∧
      gs'.etf.totalSupply = 0 ∧
      (∀ i : Fin n, gs'.etf.vaults i = 0) := by
  obtain ⟨ops, gs', htrace, hv', hglob', hetf', hholders', hallZero, _⟩ :=
    unwind_holders_while_paused gs.holders gs hvalid hfin hglob hetf (fun _ hx => hx)
  rcases hv' with ⟨hexact', _, hsum', _, _⟩
  have hzeroAll : ∀ h, h ∈ gs'.holders → gs'.balances h = 0 := by
    intro h hm
    rw [hholders'] at hm
    exact hallZero h hm
  have hsupZero : gs'.etf.totalSupply = 0 := by
    rw [← hsum']
    exact sumBalances_eq_zero_of_all_zero hzeroAll
  have hvaultsZero : ∀ i : Fin n, gs'.etf.vaults i = 0 := by
    intro i
    rw [hexact' i, hsupZero, Nat.zero_mul]
  exact ⟨ops, gs', htrace, hglob', hetf', hzeroAll, hsupZero, hvaultsZero⟩

-- ============================================================================
-- SECTION B: GOVERNANCE NON-INTERFERENCE (Theorems PG9–PG15)
-- ============================================================================

/-- Theorem PG9: `update_protocol_config` never modifies ETF component `weights`. -/
theorem updateProtocolConfig_preserves_weights {n : Nat} (gs : GovernanceState n)
    (newTreasury newMaxFeeBps : Nat) :
    (govStep gs (GovernanceTraceOp.updateProtocolConfig newTreasury newMaxFeeBps)).etf.weights =
      gs.etf.weights := rfl

/-- Theorem PG10: `update_protocol_config` never modifies custody `vaults`. -/
theorem updateProtocolConfig_preserves_vaults {n : Nat} (gs : GovernanceState n)
    (newTreasury newMaxFeeBps : Nat) :
    (govStep gs (GovernanceTraceOp.updateProtocolConfig newTreasury newMaxFeeBps)).etf.vaults =
      gs.etf.vaults := rfl

/-- Theorem PG11: `update_protocol_config` never modifies `totalSupply`. -/
theorem updateProtocolConfig_preserves_totalSupply {n : Nat} (gs : GovernanceState n)
    (newTreasury newMaxFeeBps : Nat) :
    (govStep gs (GovernanceTraceOp.updateProtocolConfig newTreasury newMaxFeeBps)).etf.totalSupply =
      gs.etf.totalSupply := rfl

/-- Theorem PG12: `update_protocol_config` never modifies any holder's share balance. -/
theorem updateProtocolConfig_preserves_balances {n : Nat} (gs : GovernanceState n)
    (newTreasury newMaxFeeBps h : Nat) :
    (govStep gs (GovernanceTraceOp.updateProtocolConfig newTreasury newMaxFeeBps)).balances h =
      gs.balances h := rfl

/-- Theorem PG13: `update_protocol_config` never alters any holder's 1:1 collateral claim. -/
theorem updateProtocolConfig_preserves_holder_claim {n : Nat} (gs : GovernanceState n)
    (newTreasury newMaxFeeBps h : Nat) (i : Fin n) :
    holderClaim (govStep gs (GovernanceTraceOp.updateProtocolConfig newTreasury newMaxFeeBps)) h i =
      holderClaim gs h i := rfl

/-- Theorem PG14: `update_protocol_config` preserves `GovValid` (1:1 solvency + fee cap). -/
theorem updateProtocolConfig_preserves_valid {n : Nat} {gs : GovernanceState n}
    {newTreasury newMaxFeeBps : Nat}
    (hvalid : GovValid gs)
    (hcap : newMaxFeeBps ≤ maxProtocolFeeBps) :
    GovValid (govStep gs (GovernanceTraceOp.updateProtocolConfig newTreasury newMaxFeeBps)) := by
  rcases hvalid with ⟨hsolv, hnodup, hsum, _, hetfFee⟩
  exact ⟨hsolv, hnodup, hsum, hcap, hetfFee⟩

/-- Theorem PG15: Updating protocol `maxMintFeeBps` never retroactively alters an existing ETF's `mintFeeBps`. -/
theorem updateProtocolConfig_preserves_etf_mintFeeBps {n : Nat} (gs : GovernanceState n)
    (newTreasury newMaxFeeBps : Nat) :
    (govStep gs (GovernanceTraceOp.updateProtocolConfig newTreasury newMaxFeeBps)).etf.mintFeeBps =
      gs.etf.mintFeeBps := rfl

-- ============================================================================
-- SECTION C: IMMUTABLE BASKET LOCK & FULL TRACE INVARIANTS (Theorems PG16–PG24)
-- ============================================================================

/-- Theorem PG16: Once `finalized = true`, `addComponentWeight` is permanently blocked. -/
theorem finalized_blocks_weight_mutation {n : Nat} {gs : GovernanceState n}
    (hfin : gs.etf.finalized = true) (idx : Fin n) (w : Nat) :
    ¬ ValidGovOp gs (GovernanceTraceOp.addComponentWeight idx w) := by
  intro hv
  rcases hv with ⟨hnotFin, _⟩
  rw [hfin] at hnotFin
  cases hnotFin

/-- Theorem PG17: `finalized = true` is permanently sticky across any single valid operation. -/
theorem finalized_is_monotone_step {n : Nat} {gs : GovernanceState n} {op : GovernanceTraceOp n}
    (hfin : gs.etf.finalized = true)
    (hop : ValidGovOp gs op) :
    (govStep gs op).etf.finalized = true := by
  cases op with
  | mint h s => exact hfin
  | redeem h s => exact hfin
  | setEtfMintPaused p => exact hfin
  | setGlobalMintPaused p => exact hfin
  | updateProtocolConfig t f => exact hfin
  | addComponentWeight idx w =>
    exact False.elim (finalized_blocks_weight_mutation hfin idx w hop)
  | finalizeEtf => rfl

/-- Theorem PG18: `finalized = true` is permanently sticky across any valid trace of arbitrary length. -/
theorem finalized_is_monotone_trace {n : Nat} {gs gs' : GovernanceState n}
    {ops : List (GovernanceTraceOp n)}
    (hfin : gs.etf.finalized = true)
    (htrace : ValidGovTrace gs ops gs') :
    gs'.etf.finalized = true := by
  induction htrace with
  | nil _ => exact hfin
  | cons hvalid _ ih =>
    exact ih (finalized_is_monotone_step hfin hvalid)

/-- Theorem PG19: Once `finalized = true`, no single valid operation can alter basket `weights`. -/
theorem finalized_weights_immutable_step {n : Nat} {gs : GovernanceState n} {op : GovernanceTraceOp n}
    (hfin : gs.etf.finalized = true)
    (hop : ValidGovOp gs op) :
    (govStep gs op).etf.weights = gs.etf.weights := by
  cases op with
  | mint h s => rfl
  | redeem h s => rfl
  | setEtfMintPaused p => rfl
  | setGlobalMintPaused p => rfl
  | updateProtocolConfig t f => rfl
  | addComponentWeight idx w =>
    exact False.elim (finalized_blocks_weight_mutation hfin idx w hop)
  | finalizeEtf => rfl

/-- Theorem PG20: Immutable Basket Lock — once `finalized = true`, NO arbitrary sequence
    of admin, governance, pause, and user operations can ever alter basket `weights`. -/
theorem finalized_weights_immutable_trace {n : Nat} {gs gs' : GovernanceState n}
    {ops : List (GovernanceTraceOp n)}
    (hfin : gs.etf.finalized = true)
    (htrace : ValidGovTrace gs ops gs') :
    gs'.etf.weights = gs.etf.weights := by
  induction htrace with
  | nil _ => rfl
  | cons hvalid _ ih =>
    have hstepW := finalized_weights_immutable_step hfin hvalid
    have hstepFin := finalized_is_monotone_step hfin hvalid
    rw [ih hstepFin, hstepW]

/-- Theorem PG21: Every valid single `GovernanceTraceOp` preserves `GovValid` (1:1 solvency). -/
theorem govStep_preserves_valid {n : Nat} {gs : GovernanceState n} {op : GovernanceTraceOp n}
    (hvalid : GovValid gs)
    (hop : ValidGovOp gs op) :
    GovValid (govStep gs op) := by
  cases op with
  | mint h s =>
    rcases hvalid with ⟨hsolv, hnodup, hsum, hmaxFee, hetfFee⟩
    rcases hop with ⟨_, _, _, _, hmemH, hmemT⟩
    refine ⟨?_, hnodup, ?_, hmaxFee, hetfFee⟩
    · intro i
      dsimp only [govStep]
      have hvi := hsolv i
      rw [Nat.add_mul]
      omega
    · dsimp only [govStep]
      rw [sumBalances_applyGovMintBalances hnodup hmemH hmemT hetfFee, hsum]
  | redeem h s =>
    exact govStep_redeem_preserves_valid hvalid hop
  | setEtfMintPaused p =>
    rcases hvalid with ⟨hsolv, hnodup, hsum, hmaxFee, hetfFee⟩
    exact ⟨hsolv, hnodup, hsum, hmaxFee, hetfFee⟩
  | setGlobalMintPaused p =>
    rcases hvalid with ⟨hsolv, hnodup, hsum, hmaxFee, hetfFee⟩
    exact ⟨hsolv, hnodup, hsum, hmaxFee, hetfFee⟩
  | updateProtocolConfig newTreasury newMaxFeeBps =>
    exact updateProtocolConfig_preserves_valid hvalid hop
  | addComponentWeight idx newWeight =>
    rcases hvalid with ⟨hsolv, hnodup, hsum, hmaxFee, hetfFee⟩
    rcases hop with ⟨_, hsupZero⟩
    refine ⟨?_, hnodup, hsum, hmaxFee, hetfFee⟩
    intro i
    dsimp only [govStep]
    rw [hsupZero, Nat.zero_mul]
    exact Nat.zero_le _
  | finalizeEtf =>
    rcases hvalid with ⟨hsolv, hnodup, hsum, hmaxFee, hetfFee⟩
    exact ⟨hsolv, hnodup, hsum, hmaxFee, hetfFee⟩

/-- Theorem PG22: Every valid single `GovernanceTraceOp` preserves `GovExactValid` (exact 1:1 backing). -/
theorem govStep_preserves_exact_valid {n : Nat} {gs : GovernanceState n} {op : GovernanceTraceOp n}
    (hvalid : GovExactValid gs)
    (hop : ValidGovOp gs op) :
    GovExactValid (govStep gs op) := by
  cases op with
  | mint h s =>
    rcases hvalid with ⟨hexact, hnodup, hsum, hmaxFee, hetfFee⟩
    rcases hop with ⟨_, _, _, _, hmemH, hmemT⟩
    refine ⟨?_, hnodup, ?_, hmaxFee, hetfFee⟩
    · intro i
      dsimp only [govStep]
      rw [hexact i, Nat.add_mul]
    · dsimp only [govStep]
      rw [sumBalances_applyGovMintBalances hnodup hmemH hmemT hetfFee, hsum]
  | redeem h s =>
    exact govStep_redeem_preserves_exact_valid hvalid hop
  | setEtfMintPaused p =>
    rcases hvalid with ⟨hexact, hnodup, hsum, hmaxFee, hetfFee⟩
    exact ⟨hexact, hnodup, hsum, hmaxFee, hetfFee⟩
  | setGlobalMintPaused p =>
    rcases hvalid with ⟨hexact, hnodup, hsum, hmaxFee, hetfFee⟩
    exact ⟨hexact, hnodup, hsum, hmaxFee, hetfFee⟩
  | updateProtocolConfig newTreasury newMaxFeeBps =>
    rcases hvalid with ⟨hexact, hnodup, hsum, _, hetfFee⟩
    exact ⟨hexact, hnodup, hsum, hop, hetfFee⟩
  | addComponentWeight idx newWeight =>
    rcases hvalid with ⟨hexact, hnodup, hsum, hmaxFee, hetfFee⟩
    rcases hop with ⟨_, hsupZero⟩
    refine ⟨?_, hnodup, hsum, hmaxFee, hetfFee⟩
    intro i
    dsimp only [govStep]
    have hvi := hexact i
    rw [hsupZero, Nat.zero_mul] at hvi ⊢
    exact hvi
  | finalizeEtf =>
    rcases hvalid with ⟨hexact, hnodup, hsum, hmaxFee, hetfFee⟩
    exact ⟨hexact, hnodup, hsum, hmaxFee, hetfFee⟩

/-- Theorem PG23: Arbitrary mixed traces of governance, pause, and user operations
    always preserve `GovValid` (1:1 vault solvency and balance conservation). -/
theorem govTrace_preserves_valid {n : Nat} {gs gs' : GovernanceState n}
    {ops : List (GovernanceTraceOp n)}
    (hvalid : GovValid gs)
    (htrace : ValidGovTrace gs ops gs') :
    GovValid gs' := by
  induction htrace with
  | nil _ => exact hvalid
  | cons hstep _ ih =>
    exact ih (govStep_preserves_valid hvalid hstep)

/-- Theorem PG24: Arbitrary mixed traces of governance, pause, and user operations
    always preserve `GovExactValid` (exact 1:1 vault backing with zero drift). -/
theorem govTrace_preserves_exact_valid {n : Nat} {gs gs' : GovernanceState n}
    {ops : List (GovernanceTraceOp n)}
    (hvalid : GovExactValid gs)
    (htrace : ValidGovTrace gs ops gs') :
    GovExactValid gs' := by
  induction htrace with
  | nil _ => exact hvalid
  | cons hstep _ ih =>
    exact ih (govStep_preserves_exact_valid hvalid hstep)

end Laired

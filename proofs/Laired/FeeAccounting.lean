import Laired.Model
import Laired.Invariants
import Laired.Theorems
import Laired.MultiHolder

namespace Laired

/-- Fee shares never exceed the gross minted shares when `feeBps ≤ bpsDenominator`. -/
theorem feeShares_le_shares (s feeBps : Nat) (hfee : feeBps ≤ bpsDenominator) :
    feeShares s feeBps ≤ s := by
  unfold feeShares bpsDenominator at *
  have hmul : s * feeBps ≤ s * 10000 := Nat.mul_le_mul_left s hfee
  have hdiv : (s * feeBps) / 10000 ≤ (s * 10000) / 10000 := Nat.div_le_div_right hmul
  have hsimp : (s * 10000) / 10000 = s := Nat.mul_div_cancel s (by decide)
  omega

/-- Exact fee-share conservation for all valid protocol fee rates `0 ≤ feeBps ≤ maxProtocolFeeBps`:
    `userShares s feeBps + feeShares s feeBps = s`. -/
theorem fee_share_conservation (s feeBps : Nat) (hfee : feeBps ≤ maxProtocolFeeBps) :
    userShares s feeBps + feeShares s feeBps = s := by
  have hle : feeShares s feeBps ≤ s :=
    feeShares_le_shares s feeBps (Nat.le_trans hfee (by decide))
  unfold userShares
  omega

/-- Zero fee rate yields zero fee shares. -/
theorem feeShares_zero_bps (s : Nat) :
    feeShares s 0 = 0 := by
  simp [feeShares]

/-- Zero fee rate gives 100% of minted shares to the user. -/
theorem userShares_zero_bps (s : Nat) :
    userShares s 0 = s := by
  simp [userShares, feeShares]

/-- Fee monotonicity in `feeBps`: a higher fee rate never reduces fee shares. -/
theorem feeShares_mono_bps (s feeBps₁ feeBps₂ : Nat) (hle : feeBps₁ ≤ feeBps₂) :
    feeShares s feeBps₁ ≤ feeShares s feeBps₂ := by
  unfold feeShares
  exact Nat.div_le_div_right (Nat.mul_le_mul_left s hle)

/-- User-share antitonicity in `feeBps`: a higher fee rate never increases net user shares. -/
theorem userShares_antitone_bps (s feeBps₁ feeBps₂ : Nat) (hle : feeBps₁ ≤ feeBps₂) :
    userShares s feeBps₂ ≤ userShares s feeBps₁ := by
  unfold userShares
  exact Nat.sub_le_sub_left (feeShares_mono_bps s feeBps₁ feeBps₂ hle) s

/-- Fee monotonicity in `s`: minting more shares never reduces fee shares. -/
theorem feeShares_mono_shares (s₁ s₂ feeBps : Nat) (hle : s₁ ≤ s₂) :
    feeShares s₁ feeBps ≤ feeShares s₂ feeBps := by
  unfold feeShares
  exact Nat.div_le_div_right (Nat.mul_le_mul_right feeBps hle)

/-- Exact floor upper bound: `feeShares s feeBps * 10000 ≤ s * feeBps`. -/
theorem feeShares_mul_bps_le (s feeBps : Nat) :
    feeShares s feeBps * bpsDenominator ≤ s * feeBps := by
  unfold feeShares bpsDenominator
  have h := Nat.div_mul_le_self (s * feeBps) 10000
  exact h

/-- Strict protocol upper bound: `feeShares s feeBps * 10000 ≤ s * maxProtocolFeeBps`. -/
theorem feeShares_strict_upper_bound (s feeBps : Nat) (hfee : feeBps ≤ maxProtocolFeeBps) :
    feeShares s feeBps * bpsDenominator ≤ s * maxProtocolFeeBps := by
  exact Nat.le_trans (feeShares_mul_bps_le s feeBps) (Nat.mul_le_mul_left s hfee)

/-- Protocol fee shares are always at most 1% of gross minted shares. -/
theorem feeShares_le_one_percent (s feeBps : Nat) (hfee : feeBps ≤ maxProtocolFeeBps) :
    feeShares s feeBps * 100 ≤ s := by
  have h := feeShares_strict_upper_bound s feeBps hfee
  unfold bpsDenominator maxProtocolFeeBps at h
  omega

/-- Net user shares are always at least 99% of gross minted shares. -/
theorem userShares_ge_ninety_nine_percent (s feeBps : Nat) (hfee : feeBps ≤ maxProtocolFeeBps) :
    s * 99 ≤ userShares s feeBps * 100 := by
  have hcons := fee_share_conservation s feeBps hfee
  have hcap := feeShares_le_one_percent s feeBps hfee
  omega

/-- Sub-100 share mints always incur zero fee shares under the 100 bps protocol cap. -/
theorem feeShares_dust_zero (s feeBps : Nat) (hsmall : s < 100) (hfee : feeBps ≤ maxProtocolFeeBps) :
    feeShares s feeBps = 0 := by
  have hcap := feeShares_le_one_percent s feeBps hfee
  omega

/-- For any positive mint under a valid protocol fee rate, fee shares are strictly less than `s`. -/
theorem feeShares_lt_shares_pos (s feeBps : Nat) (hpos : s > 0) (hfee : feeBps ≤ maxProtocolFeeBps) :
    feeShares s feeBps < s := by
  have hcap := feeShares_le_one_percent s feeBps hfee
  omega

/-- For any positive mint under a valid protocol fee rate, the user always receives positive shares. -/
theorem userShares_pos_of_valid_fee (s feeBps : Nat) (hpos : s > 0) (hfee : feeBps ≤ maxProtocolFeeBps) :
    userShares s feeBps > 0 := by
  have hcons := fee_share_conservation s feeBps hfee
  have hlt := feeShares_lt_shares_pos s feeBps hpos hfee
  omega

/-- Multi-holder mint with protocol fee split:
    `user` receives `userShares s feeBps` and `treasury` receives `feeShares s feeBps`.
    Sequential `updateBal` handles both `user ≠ treasury` and `user = treasury` uniformly. -/
def mintWithTreasuryFee {n : Nat} (ms : MultiHolderState n)
    (user treasury s feeBps : Nat) : MultiHolderState n :=
  let b1 := updateBal ms.balances user (ms.balances user + userShares s feeBps)
  let b2 := updateBal b1 treasury (b1 treasury + feeShares s feeBps)
  { ms with
    etf := applyMint ms.etf s
    balances := b2 }

/-- Total circulating share sum across all holders (including treasury) increases by exactly `s`. -/
theorem mintWithTreasuryFee_sumBalances {n : Nat} (ms : MultiHolderState n)
    {user treasury s feeBps : Nat}
    (hnodup : NodupList ms.holders)
    (huser : user ∈ ms.holders)
    (htreas : treasury ∈ ms.holders)
    (hfee : feeBps ≤ maxProtocolFeeBps) :
    sumBalances ms.holders (mintWithTreasuryFee ms user treasury s feeBps).balances =
      sumBalances ms.holders ms.balances + s := by
  unfold mintWithTreasuryFee
  simp only
  rw [sumBalances_update_add hnodup htreas]
  rw [sumBalances_update_add hnodup huser]
  have hcons := fee_share_conservation s feeBps hfee
  omega

/-- Fee-splitting mint preserves `MultiHolderValid` (1:1 solvency, distinct holders, and
    exact share-supply conservation) for all valid fee rates `0 ≤ feeBps ≤ maxProtocolFeeBps`. -/
theorem mintWithTreasuryFee_preserves_valid {n : Nat} {ms : MultiHolderState n}
    {user treasury feeBps : Nat} (s : Nat)
    (hvalid : MultiHolderValid ms)
    (huser : user ∈ ms.holders)
    (htreas : treasury ∈ ms.holders)
    (hfee : feeBps ≤ maxProtocolFeeBps) :
    MultiHolderValid (mintWithTreasuryFee ms user treasury s feeBps) := by
  rcases hvalid with ⟨hsol, hnodup, hsum⟩
  refine ⟨?_, hnodup, ?_⟩
  · exact mint_preserves_solvency ms.etf s hsol
  · change sumBalances ms.holders (mintWithTreasuryFee ms user treasury s feeBps).balances =
      ms.etf.totalSupply + s
    rw [mintWithTreasuryFee_sumBalances ms hnodup huser htreas hfee, hsum]

/-- Fee-splitting mint preserves `ExactBacking` on all custody vaults. -/
theorem mintWithTreasuryFee_exact_backing {n : Nat} {ms : MultiHolderState n}
    {user treasury s feeBps : Nat}
    (hexact : ExactBacking ms.etf) :
    ExactBacking (mintWithTreasuryFee ms user treasury s feeBps).etf :=
  mint_preserves_exact_backing ms.etf s hexact

/-- Zero dilution of existing holders' 1:1 collateral backing regardless of fee rate
    or treasury fee-share accumulation. -/
theorem mintWithTreasuryFee_no_dilution {n : Nat} {ms : MultiHolderState n}
    {user treasury s feeBps : Nat}
    (hvalid : MultiHolderValid ms)
    (huser : user ∈ ms.holders)
    (htreas : treasury ∈ ms.holders)
    (hfee : feeBps ≤ maxProtocolFeeBps) :
    NoDilution (mintWithTreasuryFee ms user treasury s feeBps).etf :=
  solvent_implies_no_dilution (mintWithTreasuryFee_preserves_valid s hvalid huser htreas hfee).1

/-- Any third-party holder `k` (`k ≠ user` and `k ≠ treasury`) retains their exact balance
    and full 1:1 collateral claim after a fee-splitting mint. -/
theorem mintWithTreasuryFee_isolates_others {n : Nat} {ms : MultiHolderState n}
    {user treasury k s feeBps : Nat}
    (hvalid : MultiHolderValid ms)
    (huser : user ∈ ms.holders)
    (htreas : treasury ∈ ms.holders)
    (hk : k ∈ ms.holders)
    (hneU : k ≠ user)
    (hneT : k ≠ treasury)
    (hfee : feeBps ≤ maxProtocolFeeBps) :
    let ms' := mintWithTreasuryFee ms user treasury s feeBps
    ms'.balances k = ms.balances k ∧
    ∀ i : Fin n, ms'.balances k * ms'.etf.weights i ≤ ms'.etf.vaults i := by
  have hvalid' := mintWithTreasuryFee_preserves_valid s hvalid huser htreas hfee
  refine ⟨?_, ?_⟩
  · unfold mintWithTreasuryFee
    simp only
    rw [updateBal_other _ _ hneT, updateBal_other _ _ hneU]
  · exact holder_claim_covered hvalid' hk

/-- Treasury redeemability (backing): treasury's accumulated fee shares are backed 1:1
    by the exact same vault collateral as every other holder. -/
theorem treasury_claim_covered {n : Nat} {ms : MultiHolderState n} {treasury : Nat}
    (hvalid : MultiHolderValid ms) (htreas : treasury ∈ ms.holders) :
    ∀ i : Fin n, ms.balances treasury * ms.etf.weights i ≤ ms.etf.vaults i :=
  holder_claim_covered hvalid htreas

/-- Treasury redeemability (state preservation): treasury can redeem any `r ≤ balances treasury`
    fee shares while preserving `MultiHolderValid` and 1:1 vault solvency. -/
theorem treasury_redeem_preserves_valid {n : Nat} {ms : MultiHolderState n} {treasury r : Nat}
    (hvalid : MultiHolderValid ms)
    (htreas : treasury ∈ ms.holders)
    (hle : r ≤ ms.balances treasury) :
    MultiHolderValid (holderRedeem ms treasury r) :=
  holderRedeem_preserves_valid hvalid htreas hle

/-- Treasury unconditional redeemability: treasury can redeem accumulated fee shares
    even when `mintPaused = true`. -/
theorem treasury_unconditional_redeemability {n : Nat} {ms : MultiHolderState n} {treasury r : Nat}
    (hvalid : MultiHolderValid ms)
    (htreas : treasury ∈ ms.holders)
    (_hpaused : ms.etf.mintPaused = true)
    (hpos : r > 0)
    (hle : r ≤ ms.balances treasury) :
    ValidOp ms.etf (Op.redeem r) ∧ MultiHolderValid (holderRedeem ms treasury r) := by
  have hleSupply : r ≤ ms.etf.totalSupply :=
    Nat.le_trans hle (balance_le_totalSupply hvalid htreas)
  exact ⟨⟨hpos, hleSupply⟩, treasury_redeem_preserves_valid hvalid htreas hle⟩

/-- Treasury redemption isolation: when treasury redeems fee shares, every other holder `k ≠ treasury`
    keeps their exact share balance and full 1:1 vault collateral backing. -/
theorem treasury_redeem_isolates_holders {n : Nat} {ms : MultiHolderState n} {treasury k r : Nat}
    (hvalid : MultiHolderValid ms)
    (htreas : treasury ∈ ms.holders)
    (hk : k ∈ ms.holders)
    (hne : k ≠ treasury)
    (hle : r ≤ ms.balances treasury) :
    let ms' := holderRedeem ms treasury r
    ms'.balances k = ms.balances k ∧
    ∀ i : Fin n, ms'.balances k * ms'.etf.weights i ≤ ms'.etf.vaults i := by
  have hvalid' := treasury_redeem_preserves_valid hvalid htreas hle
  refine ⟨?_, ?_⟩
  · unfold holderRedeem
    exact updateBal_other ms.balances (ms.balances treasury - r) hne
  · exact holder_claim_covered hvalid' hk

/-- Full unwind after a fee-splitting mint (user redeems first, then treasury):
    totalSupply clears to 0 and all custody vaults empty to 0 with zero trapped dust. -/
theorem fee_mint_full_unwind_user_first {n : Nat}
    (weights : Fin n → Nat) (s feeBps : Nat)
    (hfee : feeBps ≤ maxProtocolFeeBps) :
    let st0 := initEtf weights feeBps
    let st1 := applyMint st0 s
    let st2 := applyRedeem st1 (userShares s feeBps)
    let st3 := applyRedeem st2 (feeShares s feeBps)
    st3.totalSupply = 0 ∧ ∀ i : Fin n, st3.vaults i = 0 := by
  have hcons := fee_share_conservation s feeBps hfee
  have hu_le : userShares s feeBps ≤ s := by omega
  have hf_eq : feeShares s feeBps = s - userShares s feeBps := by omega
  simp only [initEtf, applyMint, applyRedeem, requiredAmount]
  refine ⟨by omega, fun i => ?_⟩
  have h1 : userShares s feeBps * weights i + feeShares s feeBps * weights i = s * weights i := by
    rw [← Nat.add_mul, hcons]
  omega

/-- Full unwind after a fee-splitting mint (treasury redeems first, then user):
    totalSupply clears to 0 and all custody vaults empty to 0 with zero trapped dust. -/
theorem fee_mint_full_unwind_treasury_first {n : Nat}
    (weights : Fin n → Nat) (s feeBps : Nat)
    (hfee : feeBps ≤ maxProtocolFeeBps) :
    let st0 := initEtf weights feeBps
    let st1 := applyMint st0 s
    let st2 := applyRedeem st1 (feeShares s feeBps)
    let st3 := applyRedeem st2 (userShares s feeBps)
    st3.totalSupply = 0 ∧ ∀ i : Fin n, st3.vaults i = 0 := by
  have hcons := fee_share_conservation s feeBps hfee
  simp only [initEtf, applyMint, applyRedeem, requiredAmount]
  refine ⟨by omega, fun i => ?_⟩
  have h1 : userShares s feeBps * weights i + feeShares s feeBps * weights i = s * weights i := by
    rw [← Nat.add_mul, hcons]
  omega

end Laired

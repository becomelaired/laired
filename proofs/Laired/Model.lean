namespace Laired

/-- Protocol hard cap on mint fee in basis points (100 bps = 1.00%). -/
def maxProtocolFeeBps : Nat := 100

/-- Basis points denominator (10,000 bps = 100%). -/
def bpsDenominator : Nat := 10000

/-- On-chain state of a finalized Laired ETF basket with `n` components. -/
structure EtfState (n : Nat) where
  weights     : Fin n → Nat
  vaults      : Fin n → Nat
  totalSupply : Nat
  mintPaused  : Bool
  mintFeeBps  : Nat

/-- Exact raw component amount required to mint or returned on redeem of `s` shares. -/
def requiredAmount {n : Nat} (st : EtfState n) (s : Nat) (i : Fin n) : Nat :=
  s * st.weights i

/-- Mint fee share split: fee_shares = floor(s * feeBps / 10_000). -/
def feeShares (s feeBps : Nat) : Nat :=
  (s * feeBps) / bpsDenominator

/-- User share split: user_shares = s - fee_shares. -/
def userShares (s feeBps : Nat) : Nat :=
  s - feeShares s feeBps

/-- Initialized empty ETF basket with zero circulating supply and zero vaults. -/
def initEtf {n : Nat} (weights : Fin n → Nat) (mintFeeBps : Nat) : EtfState n :=
  { weights := weights
    vaults := fun _ => 0
    totalSupply := 0
    mintPaused := false
    mintFeeBps := mintFeeBps }

/-- State transition for minting `s` total ETF shares. -/
def applyMint {n : Nat} (st : EtfState n) (s : Nat) : EtfState n :=
  { st with
    vaults := fun i => st.vaults i + requiredAmount st s i
    totalSupply := st.totalSupply + s }

/-- State transition for redeeming `s` ETF shares. -/
def applyRedeem {n : Nat} (st : EtfState n) (s : Nat) : EtfState n :=
  { st with
    vaults := fun i => st.vaults i - requiredAmount st s i
    totalSupply := st.totalSupply - s }

/-- State transition for pausing or unpausing new mints (never affects redemptions). -/
def applySetMintPaused {n : Nat} (st : EtfState n) (p : Bool) : EtfState n :=
  { st with mintPaused := p }

/-- Protocol operations on a finalized Laired on-chain ETF. -/
inductive Op where
  | mint (s : Nat)
  | redeem (s : Nat)
  | setMintPaused (p : Bool)
  deriving Repr, DecidableEq

/-- Preconditions enforced by the Laired Solana Anchor program.
    Notice `redeem` has NO `mintPaused` guard (unconditional anytime redeemability). -/
def ValidOp {n : Nat} (st : EtfState n) : Op → Prop
  | Op.mint s          => s > 0 ∧ st.mintPaused = false
  | Op.redeem s        => s > 0 ∧ s ≤ st.totalSupply
  | Op.setMintPaused _ => True

/-- Execute a single protocol operation. -/
def step {n : Nat} (st : EtfState n) : Op → EtfState n
  | Op.mint s          => applyMint st s
  | Op.redeem s        => applyRedeem st s
  | Op.setMintPaused p => applySetMintPaused st p

/-- Multi-step valid execution trace from `st` to `st'`. -/
inductive ValidTrace {n : Nat} : EtfState n → List Op → EtfState n → Prop
  | nil (st : EtfState n) : ValidTrace st [] st
  | cons {st st' : EtfState n} {op : Op} {ops : List Op}
      (hvalid : ValidOp st op)
      (hrest : ValidTrace (step st op) ops st') :
      ValidTrace st (op :: ops) st'

end Laired

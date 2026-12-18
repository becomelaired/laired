import { PublicKey } from "@solana/web3.js";
import {
  BPS_DENOMINATOR,
  ETF_SHARE_DECIMALS,
  MAX_PROTOCOL_FEE_BPS,
} from "./pda";

const U64_MAX = 0xffff_ffff_ffff_ffffn;
const SHARE_SCALE = 10n ** BigInt(ETF_SHARE_DECIMALS);

export interface ComponentSpec {
  mint: PublicKey;
  vault: PublicKey;
  unitsPerShare: bigint;
  decimals: number;
}

export interface ComponentQuote {
  mint: PublicKey;
  vault: PublicKey;
  rawAmount: bigint;
  decimals: number;
}

export interface MintQuote {
  totalShares: bigint;
  userShares: bigint;
  feeShares: bigint;
  requiredDeposits: ComponentQuote[];
}

export interface RedeemQuote {
  sharesBurned: bigint;
  returnedComponents: ComponentQuote[];
}

/** Exact raw component amount: shares * unitsPerShare (checked u64, zero rounding). */
export function computeComponentAmount(
  shares: bigint,
  unitsPerShare: bigint
): bigint {
  if (shares <= 0n) throw new RangeError("shares must be > 0");
  if (unitsPerShare <= 0n) throw new RangeError("unitsPerShare must be > 0");
  const product = shares * unitsPerShare;
  if (product > U64_MAX) throw new RangeError("component amount overflows u64");
  return product;
}

/** Splits minted shares into (userShares, feeShares) with userShares + feeShares === shares. */
export function computeMintSplit(
  shares: bigint,
  mintFeeBps: number
): { userShares: bigint; feeShares: bigint } {
  if (shares <= 0n) throw new RangeError("shares must be > 0");
  if (
    !Number.isInteger(mintFeeBps) ||
    mintFeeBps < 0 ||
    mintFeeBps > MAX_PROTOCOL_FEE_BPS
  ) {
    throw new RangeError(
      `mintFeeBps must be an integer in [0, ${MAX_PROTOCOL_FEE_BPS}]`
    );
  }
  if (mintFeeBps === 0) {
    return { userShares: shares, feeShares: 0n };
  }
  const feeShares = (shares * BigInt(mintFeeBps)) / BPS_DENOMINATOR;
  const userShares = shares - feeShares;
  if (userShares <= 0n) {
    throw new RangeError("userShares must be > 0");
  }
  return { userShares, feeShares };
}

/** Quotes exact component deposits and share split for minting `shares` raw ETF units. */
export function quoteMint(
  shares: bigint,
  mintFeeBps: number,
  components: ComponentSpec[]
): MintQuote {
  const { userShares, feeShares } = computeMintSplit(shares, mintFeeBps);
  const requiredDeposits = components.map((c) => ({
    mint: c.mint,
    vault: c.vault,
    rawAmount: computeComponentAmount(shares, c.unitsPerShare),
    decimals: c.decimals,
  }));
  return {
    totalShares: shares,
    userShares,
    feeShares,
    requiredDeposits,
  };
}

/** Quotes exact component amounts returned when redeeming `shares` raw ETF units. */
export function quoteRedeem(
  shares: bigint,
  components: ComponentSpec[]
): RedeemQuote {
  const returnedComponents = components.map((c) => ({
    mint: c.mint,
    vault: c.vault,
    rawAmount: computeComponentAmount(shares, c.unitsPerShare),
    decimals: c.decimals,
  }));
  return {
    sharesBurned: shares,
    returnedComponents,
  };
}

/** Verifies the 1:1 solvency invariant vaultBalance_i >= totalShares * unitsPerShare_i. */
export function verifyBasketBacking(
  vaultBalances: bigint[],
  totalShares: bigint,
  unitsPerShareList: bigint[]
): boolean {
  if (vaultBalances.length !== unitsPerShareList.length) return false;
  for (let i = 0; i < vaultBalances.length; i++) {
    if (vaultBalances[i] < totalShares * unitsPerShareList[i]) {
      return false;
    }
  }
  return true;
}

/** Converts whole UI shares (e.g. "1.5") to raw 6-decimal base units. */
export function uiSharesToRaw(uiAmount: string | number): bigint {
  const str = String(uiAmount).trim();
  if (!/^\d+(\.\d+)?$/.test(str)) {
    throw new RangeError(`Invalid UI share amount: ${str}`);
  }
  const [whole, frac = ""] = str.split(".");
  if (frac.length > ETF_SHARE_DECIMALS) {
    throw new RangeError(`At most ${ETF_SHARE_DECIMALS} decimal places supported`);
  }
  const paddedFrac = frac.padEnd(ETF_SHARE_DECIMALS, "0");
  return BigInt(whole) * SHARE_SCALE + BigInt(paddedFrac);
}

/** Converts raw 6-decimal share units to a UI decimal string. */
export function rawSharesToUi(rawShares: bigint): string {
  const whole = rawShares / SHARE_SCALE;
  const frac = (rawShares % SHARE_SCALE)
    .toString()
    .padStart(ETF_SHARE_DECIMALS, "0")
    .replace(/0+$/, "");
  return frac.length > 0 ? `${whole}.${frac}` : whole.toString();
}

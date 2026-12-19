import { PublicKey } from "@solana/web3.js";
import {
  BPS_DENOMINATOR,
  ETF_SHARE_DECIMALS,
  MAX_PROTOCOL_FEE_BPS,
} from "./pda";

const U64_MAX = 0xffff_ffff_ffff_ffffn;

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
  uiAmount: string;
  decimals: number;
}

export interface MintQuote {
  totalShares: bigint;
  userShares: bigint;
  feeShares: bigint;
  mintFeeBps: number;
  requiredDeposits: ComponentQuote[];
}

export interface RedeemQuote {
  sharesBurned: bigint;
  returnedComponents: ComponentQuote[];
}

/** Converts a raw base-unit token amount to a trimmed UI decimal string for any decimal precision. */
export function rawToUiAmount(rawAmount: bigint, decimals: number): string {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new RangeError(`Invalid decimals: ${decimals}`);
  }
  if (rawAmount < 0n) {
    throw new RangeError("rawAmount must be >= 0");
  }
  if (decimals === 0) {
    return rawAmount.toString();
  }
  const scale = 10n ** BigInt(decimals);
  const whole = rawAmount / scale;
  const frac = (rawAmount % scale)
    .toString()
    .padStart(decimals, "0")
    .replace(/0+$/, "");
  return frac.length > 0 ? `${whole}.${frac}` : whole.toString();
}

/** Converts a UI decimal string/number to raw base units for any decimal precision. */
export function uiToRawAmount(
  uiAmount: string | number,
  decimals: number
): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new RangeError(`Invalid decimals: ${decimals}`);
  }
  const str = String(uiAmount).trim();
  if (!/^\d+(\.\d+)?$/.test(str)) {
    throw new RangeError(`Invalid UI amount: ${str}`);
  }
  const [whole, frac = ""] = str.split(".");
  if (frac.length > decimals) {
    throw new RangeError(`At most ${decimals} decimal places supported`);
  }
  if (decimals === 0) {
    return BigInt(whole);
  }
  const scale = 10n ** BigInt(decimals);
  const paddedFrac = frac.padEnd(decimals, "0");
  return BigInt(whole) * scale + BigInt(paddedFrac);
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
  const requiredDeposits = components.map((c) => {
    const rawAmount = computeComponentAmount(shares, c.unitsPerShare);
    return {
      mint: c.mint,
      vault: c.vault,
      rawAmount,
      uiAmount: rawToUiAmount(rawAmount, c.decimals),
      decimals: c.decimals,
    };
  });
  return {
    totalShares: shares,
    userShares,
    feeShares,
    mintFeeBps,
    requiredDeposits,
  };
}

/** Quotes exact component amounts returned when redeeming `shares` raw ETF units. */
export function quoteRedeem(
  shares: bigint,
  components: ComponentSpec[]
): RedeemQuote {
  const returnedComponents = components.map((c) => {
    const rawAmount = computeComponentAmount(shares, c.unitsPerShare);
    return {
      mint: c.mint,
      vault: c.vault,
      rawAmount,
      uiAmount: rawToUiAmount(rawAmount, c.decimals),
      decimals: c.decimals,
    };
  });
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
  return uiToRawAmount(uiAmount, ETF_SHARE_DECIMALS);
}

/** Converts raw 6-decimal share units to a UI decimal string. */
export function rawSharesToUi(rawShares: bigint): string {
  return rawToUiAmount(rawShares, ETF_SHARE_DECIMALS);
}

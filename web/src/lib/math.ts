import { BPS_DENOMINATOR, ETF_SHARE_DECIMALS, MAX_PROTOCOL_FEE_BPS } from "./constants";

const U64_MAX = 0xffff_ffff_ffff_ffffn;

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

export function uiToRawAmount(uiAmount: string, decimals: number): bigint {
  const str = uiAmount.trim();
  if (!/^\d+(\.\d+)?$/.test(str)) {
    throw new RangeError("Enter a valid non-negative number");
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
  const val = BigInt(whole) * scale + BigInt(paddedFrac);
  if (val > U64_MAX) {
    throw new RangeError("Amount overflows u64");
  }
  return val;
}

export function rawSharesToUi(rawShares: bigint): string {
  return rawToUiAmount(rawShares, ETF_SHARE_DECIMALS);
}

export function uiSharesToRaw(uiShares: string): bigint {
  return uiToRawAmount(uiShares, ETF_SHARE_DECIMALS);
}

export function computeComponentAmount(shares: bigint, unitsPerShare: bigint): bigint {
  if (shares <= 0n) throw new RangeError("Shares must be greater than zero");
  if (unitsPerShare <= 0n) throw new RangeError("unitsPerShare must be > 0");
  const product = shares * unitsPerShare;
  if (product > U64_MAX) {
    throw new RangeError("Component amount overflows u64");
  }
  return product;
}

export function computeMintSplit(
  shares: bigint,
  mintFeeBps: number
): { userShares: bigint; feeShares: bigint } {
  if (shares <= 0n) throw new RangeError("Shares must be greater than zero");
  if (
    !Number.isInteger(mintFeeBps) ||
    mintFeeBps < 0 ||
    mintFeeBps > MAX_PROTOCOL_FEE_BPS
  ) {
    throw new RangeError(`mintFeeBps must be in [0, ${MAX_PROTOCOL_FEE_BPS}]`);
  }
  if (mintFeeBps === 0) {
    return { userShares: shares, feeShares: 0n };
  }
  const feeShares = (shares * BigInt(mintFeeBps)) / BPS_DENOMINATOR;
  const userShares = shares - feeShares;
  if (userShares <= 0n) {
    throw new RangeError("Amount too small after mint fee");
  }
  return { userShares, feeShares };
}

export function formatUiWithCommas(ui: string): string {
  const [whole, frac] = ui.split(".");
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac !== undefined ? `${withCommas}.${frac}` : withCommas;
}

export function shortenAddress(addr: string, chars = 4): string {
  if (addr.length <= chars * 2 + 3) return addr;
  return `${addr.slice(0, chars)}…${addr.slice(-chars)}`;
}

export function formatBpsPercent(bps: number): string {
  return `${(bps / 100).toFixed(2)}%`;
}

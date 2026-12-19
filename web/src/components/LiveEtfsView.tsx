import { useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Copy,
  Check,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Lock,
  Layers,
  AlertTriangle,
} from "lucide-react";
import type { LiveBasketData, LiveProtocolSnapshot } from "../lib/solana";
import { solscanDevnetAccount } from "../lib/constants";
import {
  formatBpsPercent,
  formatUiWithCommas,
  rawToUiAmount,
  shortenAddress,
} from "../lib/math";

interface LiveEtfsViewProps {
  snapshot: LiveProtocolSnapshot | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onSelectBasketForTrade: (basketAddress: string) => void;
}

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard?.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      title="Copy address"
      className="inline-flex items-center text-[#9A9AA6] hover:text-white cursor-pointer"
    >
      {copied ? (
        <Check className="h-3 w-3 text-emerald-400" />
      ) : (
        <Copy className="h-3 w-3" />
      )}
    </button>
  );
}

function BasketAuditCard({
  basket,
  onTrade,
}: {
  basket: LiveBasketData;
  onTrade: () => void;
}) {
  const porVerified = basket.proofOfReserve.verified;

  return (
    <article className="overflow-hidden rounded-xl border border-[#222228] bg-[#0A0A0C]">
      {/* Basket Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#222228] bg-[#0F0F13] px-5 py-4 xl:flex-nowrap">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="flex h-11 min-w-[56px] items-center justify-center rounded-lg border border-[#2A2A32] bg-black px-2.5 font-display text-base font-bold tracking-tight text-white">
            {basket.symbol}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-base font-semibold text-white">
                {basket.name}
              </h3>
              <span className="rounded border border-[#222228] bg-black px-1.5 py-0.5 font-mono-tabular text-[10px] text-[#9A9AA6]">
                ETF #{basket.etfId.toString()}
              </span>
              {basket.finalized && (
                <span className="rounded border border-[#222228] bg-[#111114] px-2 py-0.5 font-mono-tabular text-[10px] font-medium uppercase tracking-wider text-white">
                  FINALIZED
                </span>
              )}
              {basket.mintPaused && (
                <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-mono-tabular text-[10px] font-medium uppercase tracking-wider text-amber-300">
                  MINT PAUSED · REDEEM OPEN
                </span>
              )}
              {basket.standards.isMixed ? (
                <span className="rounded border border-[#FF2A85]/40 bg-[#FF2A85]/10 px-2 py-0.5 font-mono-tabular text-[10px] font-medium uppercase tracking-wider text-[#FF2A85]">
                  SPL + TOKEN-2022
                </span>
              ) : basket.standards.token2022Count > 0 ? (
                <span className="rounded border border-[#FF2A85]/40 bg-[#FF2A85]/10 px-2 py-0.5 font-mono-tabular text-[10px] font-medium uppercase tracking-wider text-[#FF2A85]">
                  TOKEN-2022
                </span>
              ) : (
                <span className="rounded border border-[#2A2A34] bg-[#111114] px-2 py-0.5 font-mono-tabular text-[10px] font-medium uppercase tracking-wider text-[#9A9AA6]">
                  SPL
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-3 font-mono-tabular text-xs text-[#9A9AA6]">
              <span className="inline-flex items-center gap-1.5">
                Basket: <span className="text-white/85">{shortenAddress(basket.address, 6)}</span>
                <CopyButton value={basket.address} />
                <a
                  href={solscanDevnetAccount(basket.address)}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-[#FF2A85]"
                  title="View Basket PDA on Solscan Devnet"
                >
                  <ExternalLink className="h-3 w-3" />
                </a>
              </span>
              <span className="text-[#2E2E38]">|</span>
              <span className="inline-flex items-center gap-1.5">
                Share Mint: <span className="text-white/85">{shortenAddress(basket.shareMint, 6)}</span>
                <CopyButton value={basket.shareMint} />
              </span>
            </div>
          </div>
        </div>

        {/* Right KPIs + CTA */}
        <div className="flex shrink-0 flex-wrap items-center gap-4">
          <div className="text-right">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#9A9AA6]">
              Circulating Shares
            </div>
            <div className="font-mono-tabular text-base font-semibold text-white">
              {formatUiWithCommas(basket.totalSharesUi)}{" "}
              <span className="text-xs font-normal text-[#9A9AA6]">{basket.symbol}</span>
            </div>
            <div className="font-mono-tabular text-[10px] text-[#7A7A86]">
              {basket.totalSharesRaw.toLocaleString()} raw
            </div>
          </div>

          <div className="text-right">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#9A9AA6]">
              Fees (Mint / Redeem)
            </div>
            <div className="font-mono-tabular text-sm font-medium text-white">
              {formatBpsPercent(basket.mintFeeBps)}{" "}
              <span className="text-[#9A9AA6]">/</span>{" "}
              <span className="text-emerald-400">0.00%</span>
            </div>
          </div>

          <div
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-mono-tabular text-[11px] font-semibold ${
              porVerified
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-400"
                : "border-red-500/35 bg-red-500/10 text-red-400"
            }`}
          >
            {porVerified ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5" />
            )}
            <span>{porVerified ? "100% 1:1 VERIFIED" : basket.proofOfReserve.status}</span>
          </div>

          <button
            type="button"
            onClick={onTrade}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#FF2A85] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#ff4294] cursor-pointer"
          >
            <span>Mint / Redeem</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Per-Vault On-Chain Proof of Reserve Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-[#1A1A20] bg-[#070709] text-[10px] font-semibold uppercase tracking-wider text-[#9A9AA6]">
              <th className="px-6 py-2.5">Component Mint</th>
              <th className="px-4 py-2.5">Standard</th>
              <th className="px-4 py-2.5 text-right">Weight / Raw Share</th>
              <th className="px-4 py-2.5 text-right">Vault Balance (On-Chain)</th>
              <th className="px-4 py-2.5 text-right">Required 1:1 Backing</th>
              <th className="px-4 py-2.5 text-center">PoR Audit</th>
              <th className="px-6 py-2.5 text-right">Custody Vault</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#18181E] text-xs">
            {basket.components.map((comp) => (
              <tr
                key={comp.vault}
                className="transition-colors hover:bg-[#111114]/70"
              >
                <td className="px-6 py-3">
                  <div className="flex items-center gap-2 font-mono-tabular">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-[#141418] text-[10px] text-[#9A9AA6]">
                      {comp.index + 1}
                    </span>
                    <span className="text-white">{shortenAddress(comp.mint, 6)}</span>
                    <CopyButton value={comp.mint} />
                    <span className="text-[10px] text-[#9A9AA6]">
                      ({comp.decimals} dec)
                    </span>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-flex rounded px-2 py-0.5 font-mono-tabular text-[10px] font-medium ${
                      comp.standard === "Token-2022"
                        ? "border border-[#FF2A85]/40 bg-[#FF2A85]/10 text-[#FF2A85]"
                        : "border border-[#26262F] bg-[#141418] text-[#D0D0DA]"
                    }`}
                  >
                    {comp.standard}
                  </span>
                </td>
                <td className="px-4 py-3 text-right font-mono-tabular">
                  <div className="text-[#D0D0DA]">
                    {formatUiWithCommas(rawToUiAmount(comp.unitsPerShare, comp.decimals))}
                  </div>
                  <div className="text-[10px] text-[#7A7A86]">
                    {comp.unitsPerShare.toLocaleString()} raw
                  </div>
                </td>
                <td className="px-4 py-3 text-right font-mono-tabular">
                  <div className="font-medium text-white">
                    {formatUiWithCommas(comp.vaultBalanceUi)}
                  </div>
                  <div className="text-[10px] text-[#7A7A86]">
                    {comp.vaultBalanceRaw.toLocaleString()} raw
                  </div>
                </td>
                <td className="px-4 py-3 text-right font-mono-tabular">
                  <div className="text-[#D0D0DA]">
                    {formatUiWithCommas(comp.requiredBalanceUi)}
                  </div>
                  <div className="text-[10px] text-[#7A7A86]">
                    {comp.requiredBalanceRaw.toLocaleString()} raw
                  </div>
                </td>
                <td className="px-4 py-3 text-center">
                  <span
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono-tabular text-[10px] font-semibold ${
                      comp.isExact
                        ? "bg-emerald-500/12 text-emerald-400"
                        : comp.isSolvent
                        ? "bg-emerald-500/12 text-emerald-300"
                        : "bg-red-500/15 text-red-400"
                    }`}
                  >
                    {comp.isExact
                      ? "EXACT 1:1"
                      : comp.isSolvent
                      ? "SOLVENT +"
                      : "SHORTFALL"}
                  </span>
                </td>
                <td className="px-6 py-3 text-right">
                  <a
                    href={solscanDevnetAccount(comp.vault)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono-tabular text-[#9A9AA6] hover:text-[#FF2A85]"
                  >
                    <span>{shortenAddress(comp.vault, 5)}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}

export function LiveEtfsView({
  snapshot,
  loading,
  error,
  onRefresh,
  onSelectBasketForTrade,
}: LiveEtfsViewProps) {
  return (
    <section className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">
            Live On-Chain ETFs &amp; Proof of Reserve
          </h2>
          <p className="text-xs text-[#9A9AA6]">
            Direct Solana Devnet RPC state verification — every vault balance checked against{" "}
            <span className="font-mono-tabular text-white/85">
              totalShares × unitsPerShare
            </span>
          </p>
        </div>
        <div className="flex items-center gap-3">
          {snapshot && (
            <span className="font-mono-tabular text-[11px] text-[#9A9AA6]">
              Verified at slot{" "}
              <span className="text-white">{snapshot.slot.toLocaleString()}</span>
            </span>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#222228] bg-[#0A0A0C] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:border-[#34343f] hover:bg-[#111114] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin text-[#FF2A85]" : "text-[#9A9AA6]"}`} />
            <span>{loading ? "Verifying…" : "Re-verify RPC"}</span>
          </button>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-4 text-xs text-red-200">
          <div className="font-semibold text-red-300">
            Solana Devnet RPC fetch failed
          </div>
          <div className="mt-1 font-mono-tabular opacity-90">{error}</div>
        </div>
      )}

      {/* Loading Skeleton */}
      {!snapshot && loading && (
        <div className="space-y-4">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="h-56 animate-pulse rounded-xl border border-[#222228] bg-[#0A0A0C]"
            />
          ))}
        </div>
      )}

      {/* Live Baskets */}
      {snapshot && (
        <div className="space-y-5">
          {snapshot.baskets.map((basket) => (
            <BasketAuditCard
              key={basket.address}
              basket={basket}
              onTrade={() => onSelectBasketForTrade(basket.address)}
            />
          ))}
        </div>
      )}

      {/* Protocol Security & Custody Invariants Strip */}
      <div className="grid grid-cols-1 gap-4 pt-2 md:grid-cols-3">
        <div className="rounded-xl border border-[#222228] bg-[#0A0A0C] p-5">
          <div className="flex items-center gap-2 text-white">
            <Lock className="h-4 w-4 text-[#FF2A85]" />
            <h3 className="font-display text-sm font-semibold">
              Zero Dev Withdrawal Paths
            </h3>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[#9A9AA6]">
            Custody vaults are program-owned PDAs with no admin sweep, no upgradeable withdrawal instruction, and no arbitrary CPI. Backing tokens exit solely by burning ETF shares.
          </p>
        </div>

        <div className="rounded-xl border border-[#222228] bg-[#0A0A0C] p-5">
          <div className="flex items-center gap-2 text-white">
            <ShieldCheck className="h-4 w-4 text-[#FF2A85]" />
            <h3 className="font-display text-sm font-semibold">
              Unconditional Redemption Liveness
            </h3>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[#9A9AA6]">
            Even if global or per-ETF minting is paused by governance, <span className="font-mono-tabular text-white/85">redeem_shares</span> remains permanently open with 0% redeem fee, proven in Lean 4.
          </p>
        </div>

        <div className="rounded-xl border border-[#222228] bg-[#0A0A0C] p-5">
          <div className="flex items-center gap-2 text-white">
            <Layers className="h-4 w-4 text-[#FF2A85]" />
            <h3 className="font-display text-sm font-semibold">
              Strict Token-2022 Custody Guard
            </h3>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[#9A9AA6]">
            Baskets hold 1–8 classic SPL or safe Token-2022 mints. Solvency-breaking extensions (<span className="font-mono-tabular text-white/85">PermanentDelegate</span>, <span className="font-mono-tabular text-white/85">TransferFeeConfig</span>, <span className="font-mono-tabular text-white/85">TransferHook</span>, <span className="font-mono-tabular text-white/85">NonTransferable</span>, <span className="font-mono-tabular text-white/85">ConfidentialTransfer</span>, <span className="font-mono-tabular text-white/85">Frozen</span>) are rejected on-chain.
          </p>
        </div>
      </div>
    </section>
  );
}

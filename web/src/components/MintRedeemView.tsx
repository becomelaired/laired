import { useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  ExternalLink,
  Wallet,
  AlertCircle,
} from "lucide-react";
import type { LiveBasketData, LiveProtocolSnapshot } from "../lib/solana";
import {
  buildMintTransaction,
  buildRedeemTransaction,
  getConnection,
} from "../lib/solana";
import type { SolanaWalletProvider } from "../lib/wallet";
import { solscanDevnetAccount, solscanDevnetTx } from "../lib/constants";
import {
  computeComponentAmount,
  computeMintSplit,
  formatBpsPercent,
  formatUiWithCommas,
  rawSharesToUi,
  rawToUiAmount,
  shortenAddress,
  uiSharesToRaw,
} from "../lib/math";

interface MintRedeemViewProps {
  snapshot: LiveProtocolSnapshot | null;
  selectedBasketAddress: string | null;
  onSelectBasket: (addr: string) => void;
  walletAddress: string | null;
  walletProvider: SolanaWalletProvider | null;
  onOpenWalletModal: () => void;
  onRefresh: () => void;
}

const PRESETS = ["1", "5", "10", "100"];

export function MintRedeemView({
  snapshot,
  selectedBasketAddress,
  onSelectBasket,
  walletAddress,
  walletProvider,
  onOpenWalletModal,
  onRefresh,
}: MintRedeemViewProps) {
  const [mode, setMode] = useState<"mint" | "redeem">("mint");
  const [sharesInput, setSharesInput] = useState<string>("1");
  const [submitting, setSubmitting] = useState(false);
  const [txSig, setTxSig] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);

  const baskets = snapshot?.baskets ?? [];
  const activeBasket: LiveBasketData | null = useMemo(() => {
    if (baskets.length === 0) return null;
    if (selectedBasketAddress) {
      const found = baskets.find((b) => b.address === selectedBasketAddress);
      if (found) return found;
    }
    return baskets[0];
  }, [baskets, selectedBasketAddress]);

  const quote = useMemo(() => {
    if (!activeBasket) return { ok: false as const, error: "Loading baskets…" };
    if (!sharesInput.trim()) {
      return { ok: false as const, error: "Enter a share amount" };
    }
    try {
      const rawShares = uiSharesToRaw(sharesInput);
      if (rawShares <= 0n) {
        return { ok: false as const, error: "Amount must be greater than 0" };
      }

      const split =
        mode === "mint"
          ? computeMintSplit(rawShares, activeBasket.mintFeeBps)
          : { userShares: rawShares, feeShares: 0n };

      const components = activeBasket.components.map((c) => {
        const rawAmount = computeComponentAmount(rawShares, c.unitsPerShare);
        return {
          ...c,
          rawAmount,
          uiAmount: rawToUiAmount(rawAmount, c.decimals),
        };
      });

      return {
        ok: true as const,
        rawShares,
        userShares: split.userShares,
        feeShares: split.feeShares,
        components,
      };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Invalid amount",
      };
    }
  }, [activeBasket, sharesInput, mode]);

  const handleSubmit = async () => {
    if (!walletAddress || !walletProvider) {
      onOpenWalletModal();
      return;
    }
    if (!activeBasket || !snapshot || !quote.ok) return;

    setSubmitting(true);
    setTxSig(null);
    setTxError(null);
    try {
      const connection = getConnection(snapshot.rpcUrl);
      const userPubkey = new PublicKey(walletAddress);
      const tx =
        mode === "mint"
          ? await buildMintTransaction({
              connection,
              user: userPubkey,
              protocol: snapshot.protocol,
              basket: activeBasket,
              rawShares: quote.rawShares,
            })
          : await buildRedeemTransaction({
              connection,
              user: userPubkey,
              basket: activeBasket,
              rawShares: quote.rawShares,
            });

      let signature: string;
      if (walletProvider.signAndSendTransaction) {
        const res = await walletProvider.signAndSendTransaction(tx);
        signature = typeof res === "string" ? res : res.signature;
      } else if (walletProvider.signTransaction) {
        const signed = await walletProvider.signTransaction(tx);
        signature = await connection.sendRawTransaction(signed.serialize());
      } else {
        throw new Error("Connected wallet does not support transaction signing");
      }

      await connection.confirmTransaction(signature, "confirmed");
      setTxSig(signature);
      onRefresh();
    } catch (err) {
      setTxError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const mintBlocked =
    mode === "mint" &&
    (Boolean(snapshot?.protocol.globalMintPaused) ||
      Boolean(activeBasket?.mintPaused));

  return (
    <section className="space-y-6">
      <div>
        <h2 className="font-display text-lg font-semibold text-white">
          Mint &amp; Redeem Terminal
        </h2>
        <p className="text-xs text-[#9A9AA6]">
          Exact <span className="font-mono-tabular text-white/85">BigInt</span> base-unit component math matching the Rust program and Lean 4 specifications — zero rounding drift.
        </p>
      </div>

      {/* Basket Selector Strip */}
      <div className="flex flex-wrap gap-2.5">
        {baskets.map((b) => {
          const selected = activeBasket?.address === b.address;
          return (
            <button
              key={b.address}
              type="button"
              onClick={() => {
                onSelectBasket(b.address);
                setTxSig(null);
                setTxError(null);
              }}
              className={`flex items-center gap-3 rounded-lg border px-4 py-2.5 text-left transition-colors cursor-pointer ${
                selected
                  ? "border-[#FF2A85] bg-[#140A10]"
                  : "border-[#222228] bg-[#0A0A0C] hover:border-[#34343f]"
              }`}
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-display text-sm font-bold text-white">
                    {b.symbol}
                  </span>
                  <span className="rounded bg-[#18181D] px-1.5 py-0.5 font-mono-tabular text-[10px] text-[#9A9AA6]">
                    {b.componentCount} vaults
                  </span>
                  {b.standards.isMixed && (
                    <span className="rounded border border-[#FF2A85]/40 bg-[#FF2A85]/10 px-1.5 py-0.5 font-mono-tabular text-[9px] text-[#FF2A85]">
                      SPL+T22
                    </span>
                  )}
                </div>
                <div className="mt-0.5 font-mono-tabular text-[11px] text-[#9A9AA6]">
                  Supply: {formatUiWithCommas(b.totalSharesUi)}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {activeBasket && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Panel: Order Ticket */}
          <div className="rounded-xl border border-[#222228] bg-[#0A0A0C] p-6 lg:col-span-5">
            {/* Mint / Redeem Toggle */}
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#222228] bg-black p-1">
              <button
                type="button"
                onClick={() => {
                  setMode("mint");
                  setTxSig(null);
                  setTxError(null);
                }}
                className={`flex items-center justify-center gap-2 rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  mode === "mint"
                    ? "bg-[#FF2A85] text-white"
                    : "text-[#9A9AA6] hover:text-white"
                }`}
              >
                <ArrowDownToLine className="h-3.5 w-3.5" />
                Mint Shares
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("redeem");
                  setTxSig(null);
                  setTxError(null);
                }}
                className={`flex items-center justify-center gap-2 rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  mode === "redeem"
                    ? "bg-white text-black"
                    : "text-[#9A9AA6] hover:text-white"
                }`}
              >
                <ArrowUpFromLine className="h-3.5 w-3.5" />
                Redeem Shares
              </button>
            </div>

            {/* Share Amount Input */}
            <div className="mt-5">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="share-amount-input"
                  className="font-medium text-[#9A9AA6]"
                >
                  {mode === "mint"
                    ? `Shares to Mint (${activeBasket.symbol})`
                    : `Shares to Redeem (${activeBasket.symbol})`}
                </label>
                <span className="font-mono-tabular text-[11px] text-[#9A9AA6]">
                  6 decimals
                </span>
              </div>
              <div className="mt-2 flex items-center rounded-lg border border-[#222228] bg-[#111114] px-3.5 py-2.5 focus-within:border-[#FF2A85]">
                <input
                  id="share-amount-input"
                  type="text"
                  inputMode="decimal"
                  value={sharesInput}
                  onChange={(e) => setSharesInput(e.target.value)}
                  className="w-full bg-transparent font-mono-tabular text-xl font-semibold text-white focus:outline-none"
                  placeholder="1.0"
                />
                <span className="ml-2 rounded bg-black px-2 py-1 font-display text-xs font-bold text-white">
                  {activeBasket.symbol}
                </span>
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                {PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setSharesInput(p)}
                    className={`rounded border px-2.5 py-1 font-mono-tabular text-xs transition-colors cursor-pointer ${
                      sharesInput === p
                        ? "border-[#FF2A85]/60 bg-[#FF2A85]/15 text-white"
                        : "border-[#222228] bg-[#111114] text-[#9A9AA6] hover:text-white"
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            {/* Integer Fee & Accounting Summary */}
            <div className="mt-5 space-y-2.5 rounded-lg border border-[#1E1E24] bg-[#111114] p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#9A9AA6]">Gross Share Units (raw u64)</span>
                <span className="font-mono-tabular text-white">
                  {quote.ok ? quote.rawShares.toLocaleString() : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#9A9AA6]">
                  {mode === "mint"
                    ? `Protocol Mint Fee (${activeBasket.mintFeeBps} bps / ${formatBpsPercent(activeBasket.mintFeeBps)})`
                    : "Protocol Redeem Fee"}
                </span>
                <span className="font-mono-tabular text-white">
                  {quote.ok
                    ? mode === "mint"
                      ? `${rawSharesToUi(quote.feeShares)} ${activeBasket.symbol}`
                      : "0 (0.00%)"
                    : "—"}
                </span>
              </div>
              <div className="border-t border-[#222228] pt-2.5 flex items-center justify-between font-medium">
                <span className="text-white">
                  {mode === "mint" ? "Net Shares You Receive" : "Shares Burned 1:1"}
                </span>
                <span className="font-mono-tabular text-sm font-semibold text-[#FF2A85]">
                  {quote.ok
                    ? `${formatUiWithCommas(rawSharesToUi(quote.userShares))} ${activeBasket.symbol}`
                    : "—"}
                </span>
              </div>
            </div>

            {!quote.ok && (
              <div className="mt-4 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{quote.error}</span>
              </div>
            )}

            {mintBlocked && (
              <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                Minting is currently paused for this basket. Redemptions remain unconditionally open.
              </div>
            )}

            {/* Submit Button */}
            <button
              type="button"
              disabled={submitting || (Boolean(walletAddress) && (!quote.ok || mintBlocked))}
              onClick={handleSubmit}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-[#FF2A85] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#ff4294] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              {!walletAddress ? (
                <>
                  <Wallet className="h-4 w-4" />
                  <span>Connect wallet</span>
                </>
              ) : submitting ? (
                <span>Submitting on Solana Devnet…</span>
              ) : mode === "mint" ? (
                <span>
                  Mint {quote.ok ? formatUiWithCommas(rawSharesToUi(quote.userShares)) : ""}{" "}
                  {activeBasket.symbol}
                </span>
              ) : (
                <span>
                  Redeem {quote.ok ? formatUiWithCommas(rawSharesToUi(quote.rawShares)) : ""}{" "}
                  {activeBasket.symbol}
                </span>
              )}
            </button>

            {txSig && (
              <div className="mt-4 flex items-center justify-between rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="h-4 w-4" /> Confirmed on Devnet
                </span>
                <a
                  href={solscanDevnetTx(txSig)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono-tabular underline hover:text-white"
                >
                  {shortenAddress(txSig, 6)} <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}

            {txError && (
              <div className="mt-4 rounded-lg border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300 break-words">
                {txError}
              </div>
            )}
          </div>

          {/* Right Panel: Exact Component Breakdown */}
          <div className="rounded-xl border border-[#222228] bg-[#0A0A0C] p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#222228] pb-4">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  {mode === "mint"
                    ? "Exact Component Deposits Required"
                    : "Exact Component Tokens Returned"}
                </h3>
                <p className="text-xs text-[#9A9AA6]">
                  Calculated via <span className="font-mono-tabular text-white/85">rawShares × unitsPerShare</span> across all {activeBasket.componentCount} custody vaults
                </p>
              </div>
              <span className="rounded border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 font-mono-tabular text-[11px] font-semibold text-emerald-400">
                100% 1:1 SOLVENT
              </span>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#1E1E24] text-[10px] font-semibold uppercase tracking-wider text-[#9A9AA6]">
                    <th className="py-2.5 pr-4">Component Mint</th>
                    <th className="px-3 py-2.5">Standard</th>
                    <th className="px-3 py-2.5 text-right">
                      {mode === "mint" ? "Deposit (UI)" : "Return (UI)"}
                    </th>
                    <th className="px-3 py-2.5 text-right">Exact Raw (u64)</th>
                    <th className="py-2.5 pl-3 text-right">Current Vault</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#18181E] text-xs">
                  {activeBasket.components.map((c, idx) => {
                    const qComp = quote.ok ? quote.components[idx] : null;
                    return (
                      <tr key={c.vault} className="hover:bg-[#111114]/60">
                        <td className="py-3.5 pr-4 font-mono-tabular">
                          <a
                            href={solscanDevnetAccount(c.mint)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-white hover:text-[#FF2A85]"
                          >
                            <span>{shortenAddress(c.mint, 6)}</span>
                            <ExternalLink className="h-3 w-3 text-[#9A9AA6]" />
                          </a>
                          <div className="text-[10px] text-[#9A9AA6]">
                            {c.unitsPerShare.toLocaleString()} raw / raw-share · {c.decimals} dec
                          </div>
                        </td>
                        <td className="px-3 py-3.5">
                          <span
                            className={`inline-flex rounded px-2 py-0.5 font-mono-tabular text-[10px] font-medium ${
                              c.standard === "Token-2022"
                                ? "border border-[#FF2A85]/40 bg-[#FF2A85]/10 text-[#FF2A85]"
                                : "border border-[#26262F] bg-[#141418] text-[#D0D0DA]"
                            }`}
                          >
                            {c.standard}
                          </span>
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono-tabular text-sm font-semibold text-white">
                          {qComp ? formatUiWithCommas(qComp.uiAmount) : "—"}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono-tabular text-[#9A9AA6]">
                          {qComp ? qComp.rawAmount.toLocaleString() : "—"}
                        </td>
                        <td className="py-3.5 pl-3 text-right font-mono-tabular">
                          <div className="text-emerald-400">
                            {formatUiWithCommas(c.vaultBalanceUi)}
                          </div>
                          <div className="text-[10px] text-[#7A7A86]">
                            {c.vaultBalanceRaw.toLocaleString()} raw
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-5 rounded-lg border border-[#1E1E24] bg-[#070709] px-4 py-3 text-[11px] leading-relaxed text-[#9A9AA6]">
              On-chain invariant preserved on every transaction:{" "}
              <span className="font-mono-tabular text-white">
                ∀i, vault_balance[i] ≥ total_shares × units_per_share[i]
              </span>
              . Associated Token Accounts are created idempotently when needed.
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

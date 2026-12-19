import { useState } from "react";
import { PublicKey } from "@solana/web3.js";
import {
  Plus,
  Trash2,
  Search,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  ShieldAlert,
  Wallet,
  ExternalLink,
} from "lucide-react";
import {
  MAX_COMPONENTS,
  MAX_PROTOCOL_FEE_BPS,
  TOKEN_2022_EXTENSION_POLICY,
  solscanDevnetTx,
} from "../lib/constants";
import type { LiveProtocolSnapshot, MintInspectionResult } from "../lib/solana";
import {
  buildCreateEtfTransaction,
  getConnection,
  inspectDevnetMint,
} from "../lib/solana";
import type { SolanaWalletProvider } from "../lib/wallet";
import { formatBpsPercent, shortenAddress } from "../lib/math";

interface CreateEtfViewProps {
  snapshot: LiveProtocolSnapshot | null;
  walletAddress: string | null;
  walletProvider: SolanaWalletProvider | null;
  onOpenWalletModal: () => void;
  onRefresh: () => void;
}

interface ComponentRow {
  id: number;
  mint: string;
  unitsPerShare: string;
  inspecting: boolean;
  inspection: MintInspectionResult | null;
}

export function CreateEtfView({
  snapshot,
  walletAddress,
  walletProvider,
  onOpenWalletModal,
  onRefresh,
}: CreateEtfViewProps) {
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [mintFeeBps, setMintFeeBps] = useState(25);
  const [rows, setRows] = useState<ComponentRow[]>([
    { id: 1, mint: "", unitsPerShare: "1", inspecting: false, inspection: null },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [txSig, setTxSig] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);

  const allowedExtensions = TOKEN_2022_EXTENSION_POLICY.filter(
    (e) => e.status === "ALLOWED"
  );
  const blockedExtensions = TOKEN_2022_EXTENSION_POLICY.filter(
    (e) => e.status === "BLOCKED"
  );

  const addRow = () => {
    if (rows.length >= MAX_COMPONENTS) return;
    setRows((prev) => [
      ...prev,
      {
        id: Date.now(),
        mint: "",
        unitsPerShare: "1",
        inspecting: false,
        inspection: null,
      },
    ]);
  };

  const removeRow = (id: number) => {
    if (rows.length <= 1) return;
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const updateRow = (id: number, patch: Partial<ComponentRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleInspectMint = async (id: number, mintAddr: string) => {
    if (!mintAddr.trim()) return;
    updateRow(id, { inspecting: true, inspection: null });
    try {
      const res = await inspectDevnetMint(mintAddr, snapshot?.rpcUrl);
      updateRow(id, { inspecting: false, inspection: res });
    } catch (err) {
      updateRow(id, {
        inspecting: false,
        inspection: {
          mint: mintAddr,
          exists: false,
          standard: "Unknown",
          tokenProgram: "",
          decimals: 0,
          supply: 0n,
          extensions: [],
          isSafeForLaired: false,
          error: err instanceof Error ? err.message : "RPC inspection failed",
        },
      });
    }
  };

  const handleCreateEtf = async () => {
    if (!walletAddress || !walletProvider) {
      onOpenWalletModal();
      return;
    }
    if (!snapshot) return;

    setTxError(null);
    setTxSig(null);

    const trimmedName = name.trim();
    const trimmedSymbol = symbol.trim().toUpperCase();
    if (trimmedName.length < 1 || trimmedName.length > 48) {
      setTxError("ETF name must be between 1 and 48 characters.");
      return;
    }
    if (trimmedSymbol.length < 1 || trimmedSymbol.length > 12) {
      setTxError("ETF symbol must be between 1 and 12 characters.");
      return;
    }
    if (mintFeeBps < 0 || mintFeeBps > MAX_PROTOCOL_FEE_BPS) {
      setTxError(`Mint fee must be between 0 and ${MAX_PROTOCOL_FEE_BPS} bps.`);
      return;
    }

    setSubmitting(true);
    try {
      // Inspect any un-inspected mints first so tokenProgram & safety are verified live
      const prepared: {
        mint: PublicKey;
        tokenProgram: PublicKey;
        unitsPerShare: bigint;
      }[] = [];

      const seen = new Set<string>();
      for (const row of rows) {
        const res =
          row.inspection && row.inspection.mint === row.mint.trim()
            ? row.inspection
            : await inspectDevnetMint(row.mint, snapshot.rpcUrl);
        updateRow(row.id, { inspection: res });
        if (!res.exists || !res.isSafeForLaired) {
          throw new Error(
            res.error || `Mint ${row.mint} failed Laired Token-2022 safety verification.`
          );
        }
        if (seen.has(res.mint)) {
          throw new Error(`Duplicate component mint: ${res.mint}`);
        }
        seen.add(res.mint);

        let ups: bigint;
        try {
          ups = BigInt(row.unitsPerShare.trim());
        } catch {
          throw new Error("units_per_share must be a positive integer.");
        }
        if (ups <= 0n) {
          throw new Error("units_per_share must be greater than zero.");
        }

        prepared.push({
          mint: new PublicKey(res.mint),
          tokenProgram: new PublicKey(res.tokenProgram),
          unitsPerShare: ups,
        });
      }

      const connection = getConnection(snapshot.rpcUrl);
      const creator = new PublicKey(walletAddress);
      const etfId = snapshot.protocol.etfCount;

      const { tx } = await buildCreateEtfTransaction({
        connection,
        creator,
        etfId,
        name: trimmedName,
        symbol: trimmedSymbol,
        mintFeeBps,
        components: prepared,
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

  return (
    <section className="space-y-6">
      <div>
        <h2 className="font-display text-lg font-semibold text-white">
          Create Permissionless ETF (1–8 Assets)
        </h2>
        <p className="text-xs text-[#9A9AA6]">
          Compose a 1:1 custody basket with 1 to 8 SPL or safe Token-2022 mints. Every component is checked live against Devnet RPC and Laired&apos;s on-chain Token-2022 extension policy.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left 7 Cols: Basket Composer */}
        <div className="rounded-xl border border-[#222228] bg-[#0A0A0C] p-6 lg:col-span-7">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="etf-name"
                className="block text-xs font-medium text-[#9A9AA6]"
              >
                ETF Name <span className="text-[#5C5C68]">(1–48 chars)</span>
              </label>
              <input
                id="etf-name"
                type="text"
                maxLength={48}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Solana Core Index"
                className="mt-1.5 w-full rounded-lg border border-[#222228] bg-[#111114] px-3.5 py-2 text-sm text-white placeholder-[#4E4E5A] focus:border-[#FF2A85] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="etf-symbol"
                className="block text-xs font-medium text-[#9A9AA6]"
              >
                Ticker Symbol <span className="text-[#5C5C68]">(1–12 chars)</span>
              </label>
              <input
                id="etf-symbol"
                type="text"
                maxLength={12}
                value={symbol}
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                placeholder="SOLX"
                className="mt-1.5 w-full rounded-lg border border-[#222228] bg-[#111114] px-3.5 py-2 font-mono-tabular text-sm font-semibold uppercase text-white placeholder-[#4E4E5A] focus:border-[#FF2A85] focus:outline-none"
              />
            </div>
          </div>

          {/* Mint Fee Slider */}
          <div className="mt-5 rounded-lg border border-[#1E1E24] bg-[#111114] p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#9A9AA6]">
                Mint Fee <span className="text-[#5C5C68]">(0–100 bps cap · 0% Redeem)</span>
              </span>
              <span className="font-mono-tabular font-semibold text-white">
                {mintFeeBps} bps ({formatBpsPercent(mintFeeBps)})
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={MAX_PROTOCOL_FEE_BPS}
              step={1}
              value={mintFeeBps}
              onChange={(e) => setMintFeeBps(Number(e.target.value))}
              className="mt-3 w-full accent-[#FF2A85] cursor-pointer"
            />
            <div className="mt-1 flex justify-between font-mono-tabular text-[10px] text-[#9A9AA6]">
              <span>0 bps (0.00%)</span>
              <span>25 bps (0.25%)</span>
              <span>50 bps (0.50%)</span>
              <span>100 bps (1.00% max)</span>
            </div>
          </div>

          {/* Components 1-8 */}
          <div className="mt-6">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                Basket Components ({rows.length} / {MAX_COMPONENTS})
              </h3>
              <button
                type="button"
                disabled={rows.length >= MAX_COMPONENTS}
                onClick={addRow}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#222228] bg-[#111114] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:border-[#FF2A85]/60 disabled:opacity-40 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-[#FF2A85]" />
                Add Asset
              </button>
            </div>

            <div className="mt-3 space-y-3">
              {rows.map((row, idx) => (
                <div
                  key={row.id}
                  className="rounded-lg border border-[#222228] bg-[#111114] p-3.5"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-black font-mono-tabular text-[11px] text-[#9A9AA6]">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={row.mint}
                      onChange={(e) =>
                        updateRow(row.id, {
                          mint: e.target.value,
                          inspection: null,
                        })
                      }
                      placeholder="Devnet SPL or Token-2022 mint address"
                      className="min-w-[200px] flex-1 rounded-md border border-[#222228] bg-black px-3 py-1.5 font-mono-tabular text-xs text-white placeholder-[#4E4E5A] focus:border-[#FF2A85] focus:outline-none"
                    />
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-[#9A9AA6]">Units:</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={row.unitsPerShare}
                        onChange={(e) =>
                          updateRow(row.id, { unitsPerShare: e.target.value })
                        }
                        className="w-20 rounded-md border border-[#222228] bg-black px-2.5 py-1.5 text-right font-mono-tabular text-xs text-white focus:border-[#FF2A85] focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!row.mint.trim() || row.inspecting}
                      onClick={() => handleInspectMint(row.id, row.mint)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#2A2A34] bg-[#18181E] px-2.5 py-1.5 text-xs font-medium text-white hover:border-[#FF2A85] disabled:opacity-40 cursor-pointer"
                    >
                      <Search className="h-3 w-3" />
                      {row.inspecting ? "Checking…" : "Inspect"}
                    </button>
                    {rows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeRow(row.id)}
                        title="Remove component"
                        className="rounded-md p-1.5 text-[#9A9AA6] hover:bg-black hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Live Devnet Inspection Result */}
                  {row.inspection && (
                    <div
                      className={`mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-[11px] ${
                        row.inspection.isSafeForLaired
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                          : "border-red-500/35 bg-red-500/10 text-red-300"
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 font-mono-tabular">
                        {row.inspection.isSafeForLaired ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 shrink-0" />
                        )}
                        {row.inspection.exists ? (
                          <>
                            <span className="font-semibold text-white">
                              {row.inspection.standard}
                            </span>
                            <span>·</span>
                            <span>{row.inspection.decimals} decimals</span>
                            {row.inspection.extensions.length > 0 && (
                              <>
                                <span>·</span>
                                <span>
                                  Extensions:{" "}
                                  {row.inspection.extensions
                                    .map((e) =>
                                      e.detail ? `${e.name} (${e.detail})` : e.name
                                    )
                                    .join(", ")}
                                </span>
                              </>
                            )}
                          </>
                        ) : (
                          <span>{row.inspection.error}</span>
                        )}
                      </div>
                      <span className="font-mono-tabular font-semibold uppercase">
                        {row.inspection.isSafeForLaired
                          ? "SAFE FOR VAULT"
                          : "REJECTED"}
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={handleCreateEtf}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-[#FF2A85] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#ff4294] disabled:opacity-50 cursor-pointer"
          >
            {!walletAddress ? (
              <>
                <Wallet className="h-4 w-4" />
                <span>Connect wallet</span>
              </>
            ) : submitting ? (
              <span>Creating &amp; Finalizing ETF on Devnet…</span>
            ) : (
              <span>
                Create &amp; Finalize ETF (Next ID: #
                {snapshot ? snapshot.protocol.etfCount.toString() : "—"})
              </span>
            )}
          </button>

          {txSig && (
            <div className="mt-4 flex items-center justify-between rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="h-4 w-4" /> ETF created &amp; finalized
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

        {/* Right 5 Cols: Token-2022 Extension Safety Matrix */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-xl border border-[#222228] bg-[#0A0A0C] p-5">
            <div className="flex items-center gap-2 border-b border-[#222228] pb-3">
              <ShieldAlert className="h-4 w-4 text-[#FF2A85]" />
              <h3 className="font-display text-sm font-semibold text-white">
                Blocked Token-2022 Extensions ({blockedExtensions.length})
              </h3>
            </div>
            <p className="mt-2.5 text-[11px] leading-relaxed text-[#9A9AA6]">
              Rejected on-chain by <span className="font-mono-tabular text-white/85">validate_component_mint</span> because they can skim vault balances, seize custody assets, or block unconditional redemption:
            </p>
            <div className="mt-3 space-y-2">
              {blockedExtensions.map((ext) => (
                <div
                  key={ext.name}
                  className="rounded-md border border-red-500/20 bg-red-500/[0.04] px-3 py-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono-tabular text-xs font-semibold text-red-300">
                      {ext.name}
                    </span>
                    <span className="rounded bg-red-500/15 px-1.5 py-0.5 font-mono-tabular text-[9px] font-semibold text-red-300">
                      BLOCKED
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-[#9A9AA6]">
                    {ext.reason}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-[#222228] bg-[#0A0A0C] p-5">
            <div className="flex items-center gap-2 border-b border-[#222228] pb-3">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <h3 className="font-display text-sm font-semibold text-white">
                Allowed Token-2022 Extensions ({allowedExtensions.length})
              </h3>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {allowedExtensions.map((ext) => (
                <span
                  key={ext.name}
                  title={ext.reason}
                  className="rounded border border-emerald-500/25 bg-emerald-500/10 px-2 py-1 font-mono-tabular text-[11px] text-emerald-300"
                >
                  {ext.name}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

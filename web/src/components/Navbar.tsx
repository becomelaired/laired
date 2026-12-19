import { Wallet, LogOut, Radio } from "lucide-react";
import { shortenAddress } from "../lib/math";

export type ActiveTab = "etfs" | "trade" | "create" | "proofs";

interface NavbarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  slot: number | null;
  rpcLoading: boolean;
  rpcError: string | null;
  walletAddress: string | null;
  walletName: string | null;
  onOpenWalletModal: () => void;
  onDisconnectWallet: () => void;
  theoremCount: number;
}

const NAV_ITEMS: { id: ActiveTab; label: string }[] = [
  { id: "etfs", label: "Live ETFs" },
  { id: "trade", label: "Mint / Redeem" },
  { id: "create", label: "Create ETF" },
  { id: "proofs", label: "139 Proofs" },
];

export function Navbar({
  activeTab,
  onSelectTab,
  slot,
  rpcLoading,
  rpcError,
  walletAddress,
  walletName,
  onOpenWalletModal,
  onDisconnectWallet,
  theoremCount,
}: NavbarProps) {
  return (
    <header className="sticky top-0 z-40 h-16 border-b border-[#222228] bg-black/90 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-[1360px] items-center justify-between px-6">
        {/* Brand Wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab("etfs")}
          className="flex items-center gap-3 text-left focus:outline-none"
        >
          <span className="font-display text-[22px] font-bold tracking-[-0.04em] text-white">
            laired<span className="text-[#FF2A85]">.</span>
          </span>
          <span className="hidden rounded border border-[#222228] bg-[#0A0A0C] px-2 py-0.5 font-mono-tabular text-[10px] font-medium uppercase tracking-widest text-[#9A9AA6] sm:inline-block">
            Solana Devnet
          </span>
        </button>

        {/* Center Navigation Rail */}
        <nav
          aria-label="Primary"
          className="flex items-center gap-1 rounded-lg border border-[#222228] bg-[#0A0A0C] p-1"
        >
          {NAV_ITEMS.map((item) => {
            const label =
              item.id === "proofs" ? `${theoremCount} Proofs` : item.label;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`rounded-md px-3.5 py-1.5 text-[13px] font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-[#18181D] text-white shadow-[inset_0_0_0_1px_rgba(255,42,133,0.45)]"
                    : "text-[#9A9AA6] hover:text-white"
                }`}
              >
                {label}
              </button>
            );
          })}
        </nav>

        {/* Right Controls: Live Slot + Wallet */}
        <div className="flex items-center gap-3">
          <div
            title={rpcError ? `RPC error: ${rpcError}` : "Live Solana Devnet RPC"}
            className="hidden items-center gap-2 rounded-md border border-[#222228] bg-[#0A0A0C] px-2.5 py-1.5 lg:flex"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                rpcError
                  ? "bg-red-500"
                  : rpcLoading
                  ? "bg-[#FF2A85] animate-pulse"
                  : "bg-emerald-400"
              }`}
            />
            <Radio className="h-3.5 w-3.5 text-[#9A9AA6]" />
            <span className="font-mono-tabular text-[11px] text-[#9A9AA6]">
              {slot ? `Slot ${slot.toLocaleString()}` : rpcError ? "RPC Offline" : "Syncing…"}
            </span>
          </div>

          {walletAddress ? (
            <div className="flex items-center gap-1.5 rounded-md border border-[#222228] bg-[#111114] pl-3 pr-1.5 py-1">
              <span className="h-2 w-2 rounded-full bg-[#FF2A85]" />
              <span className="font-mono-tabular text-xs font-medium text-white">
                {shortenAddress(walletAddress, 4)}
              </span>
              {walletName && (
                <span className="hidden text-[11px] text-[#9A9AA6] sm:inline">
                  ({walletName})
                </span>
              )}
              <button
                type="button"
                onClick={onDisconnectWallet}
                title="Disconnect wallet"
                className="ml-1 rounded p-1 text-[#9A9AA6] hover:bg-[#1E1E24] hover:text-white cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenWalletModal}
              className="flex items-center gap-2 rounded-md bg-[#FF2A85] px-4 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-[#ff4294] cursor-pointer"
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>Connect wallet</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

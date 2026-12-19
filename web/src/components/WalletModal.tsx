import { X, ExternalLink, Wallet } from "lucide-react";
import type { DetectedWallet } from "../lib/wallet";

interface WalletModalProps {
  open: boolean;
  wallets: DetectedWallet[];
  connecting: string | null;
  error: string | null;
  onClose: () => void;
  onConnect: (wallet: DetectedWallet) => void;
}

export function WalletModal({
  open,
  wallets,
  connecting,
  error,
  onClose,
  onConnect,
}: WalletModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Connect wallet"
    >
      <div className="w-full max-w-md rounded-xl border border-[#222228] bg-[#0A0A0C] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#222228] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[#222228] bg-[#111114] text-[#FF2A85]">
              <Wallet className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Connect wallet
              </h2>
              <p className="text-xs text-[#9A9AA6]">
                Select a Solana Devnet wallet to mint, redeem, or create ETFs
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[#9A9AA6] hover:bg-[#18181D] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          {wallets.map((w) => (
            <div
              key={w.id}
              className="flex items-center justify-between rounded-lg border border-[#222228] bg-[#111114] px-4 py-3 transition-colors hover:border-[#34343f]"
            >
              <div>
                <div className="text-sm font-medium text-white">{w.name}</div>
                <div className="text-xs text-[#9A9AA6]">
                  {w.installed ? "Detected in browser" : "Not installed"}
                </div>
              </div>
              {w.installed ? (
                <button
                  type="button"
                  disabled={connecting !== null}
                  onClick={() => onConnect(w)}
                  className="rounded-md bg-[#FF2A85] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#ff4294] disabled:opacity-50 cursor-pointer"
                >
                  {connecting === w.id ? "Connecting…" : "Connect"}
                </button>
              ) : (
                <a
                  href={w.installUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-[#222228] bg-[#0A0A0C] px-3 py-1.5 text-xs font-medium text-[#9A9AA6] hover:border-[#34343f] hover:text-white"
                >
                  Install <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          ))}
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
            {error}
          </div>
        )}

        <p className="mt-4 text-[11px] leading-relaxed text-[#9A9AA6]">
          Switch your wallet network to <span className="text-white">Solana Devnet</span> before submitting transactions. Reading live Proof of Reserve requires no wallet connection.
        </p>
      </div>
    </div>
  );
}

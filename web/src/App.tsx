import { useCallback, useEffect, useState } from "react";
import { Copy, Check, ExternalLink } from "lucide-react";
import { Navbar, type ActiveTab } from "./components/Navbar";
import { WalletModal } from "./components/WalletModal";
import { LiveEtfsView } from "./components/LiveEtfsView";
import { MintRedeemView } from "./components/MintRedeemView";
import { CreateEtfView } from "./components/CreateEtfView";
import { ProofsExplorerView } from "./components/ProofsExplorerView";
import {
  fetchLiveProtocolSnapshot,
  type LiveProtocolSnapshot,
} from "./lib/solana";
import {
  detectWallets,
  type DetectedWallet,
  type SolanaWalletProvider,
} from "./lib/wallet";
import {
  GITHUB_URL,
  LAIRED_MAINNET_CA,
  LAIRED_PROGRAM_ID,
  X_URL,
  solscanDevnetAccount,
  solscanMainnetToken,
} from "./lib/constants";
import { shortenAddress } from "./lib/math";
import proofsManifest from "./data/proofsManifest.json";

function InlineCopy({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      }}
      className="inline-flex items-center gap-1 font-mono-tabular text-[#D0D0DA] hover:text-white cursor-pointer"
      title={`Copy ${value}`}
    >
      <span>{label ?? shortenAddress(value, 6)}</span>
      {copied ? (
        <Check className="h-3 w-3 text-emerald-400" />
      ) : (
        <Copy className="h-3 w-3 text-[#9A9AA6]" />
      )}
    </button>
  );
}

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("etfs");
  const [snapshot, setSnapshot] = useState<LiveProtocolSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [rpcError, setRpcError] = useState<string | null>(null);
  const [selectedBasketAddress, setSelectedBasketAddress] = useState<
    string | null
  >(null);

  // Wallet state
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [detectedWallets, setDetectedWallets] = useState<DetectedWallet[]>([]);
  const [connectingWallet, setConnectingWallet] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [walletAddress, setWalletAddress] = useState<string | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [walletProvider, setWalletProvider] =
    useState<SolanaWalletProvider | null>(null);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setRpcError(null);
    try {
      const data = await fetchLiveProtocolSnapshot();
      setSnapshot(data);
      setSelectedBasketAddress((prev) => prev ?? data.baskets[0]?.address ?? null);
    } catch (err) {
      setRpcError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  // Allow deep linking via hash (#proofs, #trade, #create, #etfs)
  useEffect(() => {
    const syncHash = () => {
      const h = window.location.hash.replace("#", "");
      if (h === "etfs" || h === "trade" || h === "create" || h === "proofs") {
        setActiveTab(h);
      }
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  const handleSelectTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    window.history.replaceState(null, "", `#${tab}`);
  };

  const handleOpenWalletModal = () => {
    setDetectedWallets(detectWallets());
    setWalletError(null);
    setWalletModalOpen(true);
  };

  const handleConnectWallet = async (wallet: DetectedWallet) => {
    if (!wallet.provider) return;
    setConnectingWallet(wallet.id);
    setWalletError(null);
    try {
      const resp = await wallet.provider.connect();
      const pubkey =
        (resp && "publicKey" in resp && resp.publicKey?.toString()) ||
        wallet.provider.publicKey?.toString() ||
        null;
      if (!pubkey) {
        throw new Error("Wallet connected without returning a public key.");
      }
      setWalletAddress(pubkey);
      setWalletName(wallet.name);
      setWalletProvider(wallet.provider);
      setWalletModalOpen(false);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnectingWallet(null);
    }
  };

  const handleDisconnectWallet = async () => {
    try {
      await walletProvider?.disconnect();
    } catch {
      // ignore disconnect errors
    }
    setWalletAddress(null);
    setWalletName(null);
    setWalletProvider(null);
  };

  const allBasketsVerified =
    snapshot !== null &&
    snapshot.baskets.length > 0 &&
    snapshot.baskets.every((b) => b.proofOfReserve.verified);

  return (
    <div className="min-h-screen bg-black text-white flex flex-col">
      <Navbar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        slot={snapshot?.slot ?? null}
        rpcLoading={loading}
        rpcError={rpcError}
        walletAddress={walletAddress}
        walletName={walletName}
        onOpenWalletModal={handleOpenWalletModal}
        onDisconnectWallet={handleDisconnectWallet}
        theoremCount={proofsManifest.theoremCount}
      />

      {/* Compact Institutional Protocol Status Strip */}
      <div className="border-b border-[#222228] bg-protocol-grid">
        <div className="mx-auto max-w-[1360px] px-6 py-7">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-[-0.03em] text-white sm:text-[26px] xl:text-[28px] xl:whitespace-nowrap">
                1:1 On-Chain Tokenized ETFs on Solana<span className="text-[#FF2A85]">.</span>
              </h1>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#9A9AA6]">
                <span className="inline-flex items-center gap-1.5">
                  Program (Devnet):{" "}
                  <InlineCopy value={LAIRED_PROGRAM_ID.toBase58()} />
                  <a
                    href={solscanDevnetAccount(LAIRED_PROGRAM_ID.toBase58())}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[#FF2A85]"
                    title="View Program on Solscan Devnet"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </span>
                <span className="text-[#2E2E38]">|</span>
                <span className="inline-flex items-center gap-1.5">
                  $LAIRED (Mainnet):{" "}
                  <InlineCopy value={LAIRED_MAINNET_CA} />
                  <a
                    href={solscanMainnetToken(LAIRED_MAINNET_CA)}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[#FF2A85]"
                    title="View $LAIRED on Solscan Mainnet"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </span>
              </div>
            </div>

            {/* 4 Hairline Protocol KPI Cells */}
            <div className="grid shrink-0 grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#222228] bg-[#222228] sm:grid-cols-4">
              <div className="bg-[#0A0A0C] px-4 py-2.5">
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#9A9AA6]">
                  Live Baskets
                </div>
                <div className="mt-1 font-mono-tabular text-sm font-semibold text-white whitespace-nowrap">
                  {snapshot ? snapshot.baskets.length : "—"} Active
                </div>
                <div className="font-mono-tabular text-[11px] text-[#9A9AA6] whitespace-nowrap">
                  {snapshot
                    ? snapshot.baskets.map((b) => b.symbol).join(" · ")
                    : "Devnet"}
                </div>
              </div>

              <div className="bg-[#0A0A0C] px-4 py-2.5">
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#9A9AA6]">
                  1:1 PoR Status
                </div>
                <div className="mt-1 font-mono-tabular text-sm font-semibold text-emerald-400 whitespace-nowrap">
                  {snapshot
                    ? allBasketsVerified
                      ? "100% VERIFIED"
                      : "AUDIT ALERT"
                    : "CHECKING…"}
                </div>
                <div className="font-mono-tabular text-[11px] text-[#9A9AA6] whitespace-nowrap">
                  On-chain exact
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleSelectTab("proofs")}
                className="bg-[#0A0A0C] px-4 py-2.5 text-left transition-colors hover:bg-[#111114] cursor-pointer"
              >
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#9A9AA6]">
                  Lean 4 Proofs
                </div>
                <div className="mt-1 font-mono-tabular text-sm font-semibold text-white whitespace-nowrap">
                  {proofsManifest.theoremCount} Theorems
                </div>
                <div className="font-mono-tabular text-[11px] text-[#FF2A85] whitespace-nowrap">
                  {proofsManifest.moduleCount} modules · 0 sorry
                </div>
              </button>

              <div className="bg-[#0A0A0C] px-4 py-2.5">
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#9A9AA6]">
                  Custody Support
                </div>
                <div className="mt-1 font-mono-tabular text-sm font-semibold text-white whitespace-nowrap">
                  SPL + Token-2022
                </div>
                <div className="font-mono-tabular text-[11px] text-[#9A9AA6] whitespace-nowrap">
                  1–8 assets / ETF
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1360px] flex-1 px-6 py-8">
        {activeTab === "etfs" && (
          <LiveEtfsView
            snapshot={snapshot}
            loading={loading}
            error={rpcError}
            onRefresh={loadSnapshot}
            onSelectBasketForTrade={(addr) => {
              setSelectedBasketAddress(addr);
              handleSelectTab("trade");
            }}
          />
        )}

        {activeTab === "trade" && (
          <MintRedeemView
            snapshot={snapshot}
            selectedBasketAddress={selectedBasketAddress}
            onSelectBasket={setSelectedBasketAddress}
            walletAddress={walletAddress}
            walletProvider={walletProvider}
            onOpenWalletModal={handleOpenWalletModal}
            onRefresh={loadSnapshot}
          />
        )}

        {activeTab === "create" && (
          <CreateEtfView
            snapshot={snapshot}
            walletAddress={walletAddress}
            walletProvider={walletProvider}
            onOpenWalletModal={handleOpenWalletModal}
            onRefresh={loadSnapshot}
          />
        )}

        {activeTab === "proofs" && <ProofsExplorerView />}
      </main>

      {/* Minimal Institutional Footer */}
      <footer className="border-t border-[#222228] bg-[#050507]">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-4 px-6 py-5 text-xs text-[#9A9AA6]">
          <div className="flex items-center gap-3">
            <span className="font-display text-sm font-bold text-white">
              laired<span className="text-[#FF2A85]">.</span>
            </span>
            <span className="text-[#2E2E38]">|</span>
            <span>0 dev withdrawal paths · 0–100 bps mint fee · 0% redeem fee</span>
          </div>
          <div className="flex items-center gap-5">
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              className="hover:text-white"
            >
              GitHub
            </a>
            <a
              href={X_URL}
              target="_blank"
              rel="noreferrer"
              className="hover:text-white"
            >
              X (@becomeLaired)
            </a>
            <a
              href={solscanDevnetAccount(LAIRED_PROGRAM_ID.toBase58())}
              target="_blank"
              rel="noreferrer"
              className="hover:text-white"
            >
              Solscan Devnet
            </a>
          </div>
        </div>
      </footer>

      <WalletModal
        open={walletModalOpen}
        wallets={detectedWallets}
        connecting={connectingWallet}
        error={walletError}
        onClose={() => setWalletModalOpen(false)}
        onConnect={handleConnectWallet}
      />
    </div>
  );
}

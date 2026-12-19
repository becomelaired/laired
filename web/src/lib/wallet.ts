import { PublicKey, Transaction } from "@solana/web3.js";

export interface SolanaWalletProvider {
  publicKey?: PublicKey | { toBase58(): string; toString(): string } | null;
  isConnected?: boolean;
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey?: { toString(): string } } | void>;
  disconnect: () => Promise<void>;
  signAndSendTransaction?: (
    tx: Transaction,
    options?: { skipPreflight?: boolean }
  ) => Promise<{ signature: string } | string>;
  signTransaction?: (tx: Transaction) => Promise<Transaction>;
}

export interface DetectedWallet {
  id: "phantom" | "solflare" | "backpack" | "injected";
  name: string;
  installed: boolean;
  installUrl: string;
  provider: SolanaWalletProvider | null;
}

declare global {
  interface Window {
    solana?: SolanaWalletProvider;
    phantom?: { solana?: SolanaWalletProvider };
    solflare?: SolanaWalletProvider;
    backpack?: { solana?: SolanaWalletProvider } & SolanaWalletProvider;
    xnft?: { solana?: SolanaWalletProvider };
  }
}

export function detectWallets(): DetectedWallet[] {
  const phantomProvider =
    window.phantom?.solana ||
    (window.solana?.isPhantom ? window.solana : null);

  const solflareProvider =
    window.solflare || (window.solana?.isSolflare ? window.solana : null);

  const backpackProvider =
    window.backpack?.solana ||
    window.xnft?.solana ||
    (window.solana?.isBackpack ? window.solana : null);

  const wallets: DetectedWallet[] = [
    {
      id: "phantom",
      name: "Phantom",
      installed: Boolean(phantomProvider),
      installUrl: "https://phantom.app/",
      provider: phantomProvider ?? null,
    },
    {
      id: "solflare",
      name: "Solflare",
      installed: Boolean(solflareProvider),
      installUrl: "https://solflare.com/",
      provider: solflareProvider ?? null,
    },
    {
      id: "backpack",
      name: "Backpack",
      installed: Boolean(backpackProvider),
      installUrl: "https://backpack.app/",
      provider: backpackProvider ?? null,
    },
  ];

  // Fallback for any other EIP/Solana injected wallet
  if (
    window.solana &&
    !window.solana.isPhantom &&
    !window.solana.isSolflare &&
    !window.solana.isBackpack
  ) {
    wallets.push({
      id: "injected",
      name: "Browser Wallet",
      installed: true,
      installUrl: "",
      provider: window.solana,
    });
  }

  return wallets;
}

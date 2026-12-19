import { PublicKey } from "@solana/web3.js";

export const LAIRED_PROGRAM_ID = new PublicKey(
  "2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg"
);

export const LAIRED_MAINNET_CA = "F5eDhfbodUyMS4UCfmnpjNQwte3sPLzZH5XXpwGnXX4e";

export const DEVNET_RPC_URL =
  (import.meta.env.VITE_SOLANA_RPC_URL as string | undefined)?.trim() ||
  "https://api.devnet.solana.com";

export const OPTIONAL_API_URL =
  (import.meta.env.VITE_API_URL as string | undefined)?.trim() || "";

export const TOKEN_PROGRAM_ID = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
);

export const TOKEN_2022_PROGRAM_ID = new PublicKey(
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
);

export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
);

export const SYSTEM_PROGRAM_ID = new PublicKey("11111111111111111111111111111111");
export const SYSVAR_RENT_PUBKEY = new PublicKey(
  "SysvarRent111111111111111111111111111111111"
);

export const MAX_COMPONENTS = 8;
export const MAX_PROTOCOL_FEE_BPS = 100;
export const BPS_DENOMINATOR = 10_000n;
export const ETF_SHARE_DECIMALS = 6;

export const GITHUB_URL = "https://github.com/becomelaired/laired";
export const X_URL = "https://x.com/becomeLaired";

export function solscanDevnetAccount(address: string): string {
  return `https://solscan.io/account/${address}?cluster=devnet`;
}

export function solscanDevnetTx(sig: string): string {
  return `https://solscan.io/tx/${sig}?cluster=devnet`;
}

export function solscanMainnetToken(address: string): string {
  return `https://solscan.io/token/${address}`;
}

// Anchor account & instruction discriminators (from sdk/src/idl.ts)
export const DISC = {
  // Accounts
  EtfBasket: Uint8Array.from([230, 248, 235, 17, 248, 83, 153, 173]),
  ProtocolConfig: Uint8Array.from([207, 91, 250, 28, 152, 179, 215, 209]),
  // Instructions
  create_etf: Uint8Array.from([210, 255, 162, 136, 167, 106, 173, 169]),
  add_component: Uint8Array.from([239, 254, 163, 182, 226, 212, 6, 27]),
  finalize_etf: Uint8Array.from([210, 128, 226, 141, 110, 150, 46, 179]),
  mint_shares: Uint8Array.from([24, 196, 132, 0, 183, 158, 216, 142]),
  redeem_shares: Uint8Array.from([239, 154, 224, 89, 240, 196, 42, 187]),
} as const;

export interface ExtensionPolicyItem {
  id: number;
  name: string;
  status: "ALLOWED" | "BLOCKED";
  reason: string;
}

export const TOKEN_2022_EXTENSION_POLICY: ExtensionPolicyItem[] = [
  {
    id: 18,
    name: "MetadataPointer",
    status: "ALLOWED",
    reason: "Read-only metadata pointer; cannot alter custody vault balances.",
  },
  {
    id: 19,
    name: "TokenMetadata",
    status: "ALLOWED",
    reason: "On-chain name/symbol/URI metadata; zero transfer side effects.",
  },
  {
    id: 20,
    name: "GroupPointer",
    status: "ALLOWED",
    reason: "Grouping reference only; does not intercept transfers.",
  },
  {
    id: 21,
    name: "TokenGroup",
    status: "ALLOWED",
    reason: "Collection grouping metadata; preserves 1:1 token accounting.",
  },
  {
    id: 22,
    name: "GroupMemberPointer",
    status: "ALLOWED",
    reason: "Group membership reference; no custody authority.",
  },
  {
    id: 23,
    name: "TokenGroupMember",
    status: "ALLOWED",
    reason: "Group membership record; no balance mutation.",
  },
  {
    id: 25,
    name: "ScaledUiAmount",
    status: "ALLOWED",
    reason: "UI display multiplier only; raw base-unit vault balance stays exact.",
  },
  {
    id: 7,
    name: "InterestBearingConfig",
    status: "ALLOWED",
    reason: "Display-only interest rate metadata; raw token amount unchanged.",
  },
  {
    id: 3,
    name: "MintCloseAuthority",
    status: "ALLOWED",
    reason: "Can only close a mint when total supply is strictly zero.",
  },
  {
    id: 6,
    name: "DefaultAccountState (Initialized)",
    status: "ALLOWED",
    reason: "Permitted when default state is Initialized; rejected if Frozen.",
  },
  {
    id: 12,
    name: "PermanentDelegate",
    status: "BLOCKED",
    reason: "Allows third-party burn/transfer out of custody vaults, breaking 1:1 backing.",
  },
  {
    id: 1,
    name: "TransferFeeConfig",
    status: "BLOCKED",
    reason: "Skims tokens on transfer, violating vault_balance == total_shares * units_per_share.",
  },
  {
    id: 14,
    name: "TransferHook",
    status: "BLOCKED",
    reason: "Arbitrary external CPI on transfer could DoS unconditional redemption.",
  },
  {
    id: 9,
    name: "NonTransferable",
    status: "BLOCKED",
    reason: "Traps assets permanently inside custody vaults and blocks redemption.",
  },
  {
    id: 4,
    name: "ConfidentialTransferMint",
    status: "BLOCKED",
    reason: "Hides vault balances and breaks public on-chain 1:1 Proof of Reserve.",
  },
  {
    id: 16,
    name: "ConfidentialTransferFeeConfig",
    status: "BLOCKED",
    reason: "Confidential transfer fees break exact deterministic vault accounting.",
  },
  {
    id: 24,
    name: "ConfidentialMintBurn",
    status: "BLOCKED",
    reason: "Confidential supply mutations prevent public balance verification.",
  },
  {
    id: 26,
    name: "Pausable",
    status: "BLOCKED",
    reason: "External issuer pause could halt transfers and DoS unconditional redemptions.",
  },
  {
    id: 6,
    name: "DefaultAccountState (Frozen)",
    status: "BLOCKED",
    reason: "Newly initialized custody vaults or user ATAs start frozen and block redeem.",
  },
];

// SPL Token-2022 ExtensionType numeric discriminants
export const EXTENSION_TYPE_NAMES: Record<number, string> = {
  0: "Uninitialized",
  1: "TransferFeeConfig",
  2: "TransferFeeAmount",
  3: "MintCloseAuthority",
  4: "ConfidentialTransferMint",
  5: "ConfidentialTransferAccount",
  6: "DefaultAccountState",
  7: "ImmutableOwner",
  8: "MemoTransfer",
  9: "NonTransferable",
  10: "InterestBearingConfig",
  11: "CpiGuard",
  12: "PermanentDelegate",
  13: "NonTransferableAccount",
  14: "TransferHook",
  15: "TransferHookAccount",
  16: "ConfidentialTransferFeeConfig",
  17: "ConfidentialTransferFeeAmount",
  18: "MetadataPointer",
  19: "TokenMetadata",
  20: "GroupPointer",
  21: "TokenGroup",
  22: "GroupMemberPointer",
  23: "TokenGroupMember",
  24: "ConfidentialMintBurn",
  25: "ScaledUiAmount",
  26: "Pausable",
  27: "PausableAccount",
};

// Matches programs/laired/src/token2022.rs is_safe_mint_extension
export const SAFE_EXTENSION_IDS = new Set<number>([
  3,  // MintCloseAuthority
  10, // InterestBearingConfig
  18, // MetadataPointer
  19, // TokenMetadata
  20, // GroupPointer
  21, // TokenGroup
  22, // GroupMemberPointer
  23, // TokenGroupMember
  25, // ScaledUiAmount
]);

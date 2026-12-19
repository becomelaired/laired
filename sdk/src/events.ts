import { BorshCoder, EventParser } from "@coral-xyz/anchor";
import {
  Commitment,
  Connection,
  Finality,
  Logs,
  PublicKey,
} from "@solana/web3.js";
import { LAIRED_IDL, LAIRED_PROGRAM_ID } from "./idl";

export interface ProtocolInitializedEvent {
  authority: PublicKey;
  treasury: PublicKey;
  maxMintFeeBps: number;
}

export interface ProtocolConfigUpdatedEvent {
  authority: PublicKey;
  treasury: PublicKey;
  maxMintFeeBps: number;
}

export interface EtfCreatedEvent {
  etf: PublicKey;
  etfId: bigint;
  creator: PublicKey;
  etfMint: PublicKey;
  name: string;
  symbol: string;
  mintFeeBps: number;
  allowIssuerControlled: boolean;
}

export interface ComponentAddedEvent {
  etf: PublicKey;
  etfId: bigint;
  index: number;
  mint: PublicKey;
  vault: PublicKey;
  unitsPerShare: bigint;
  decimals: number;
}

export interface EtfFinalizedEvent {
  etf: PublicKey;
  etfId: bigint;
  componentCount: number;
}

export interface SharesMintedEvent {
  etf: PublicKey;
  etfId: bigint;
  user: PublicKey;
  totalSharesMinted: bigint;
  userShares: bigint;
  feeShares: bigint;
  newTotalShares: bigint;
}

export interface SharesRedeemedEvent {
  etf: PublicKey;
  etfId: bigint;
  user: PublicKey;
  sharesBurned: bigint;
  newTotalShares: bigint;
}

export interface EtfMintPauseUpdatedEvent {
  etf: PublicKey;
  etfId: bigint;
  mintPaused: boolean;
  updatedBy: PublicKey;
}

export interface GlobalMintPauseUpdatedEvent {
  globalMintPaused: boolean;
  updatedBy: PublicKey;
}

export type LairedEvent =
  | { name: "ProtocolInitialized"; data: ProtocolInitializedEvent }
  | { name: "ProtocolConfigUpdated"; data: ProtocolConfigUpdatedEvent }
  | { name: "EtfCreated"; data: EtfCreatedEvent }
  | { name: "ComponentAdded"; data: ComponentAddedEvent }
  | { name: "EtfFinalized"; data: EtfFinalizedEvent }
  | { name: "SharesMinted"; data: SharesMintedEvent }
  | { name: "SharesRedeemed"; data: SharesRedeemedEvent }
  | { name: "EtfMintPauseUpdated"; data: EtfMintPauseUpdatedEvent }
  | { name: "GlobalMintPauseUpdated"; data: GlobalMintPauseUpdatedEvent };

export type LairedEventName = LairedEvent["name"];

export interface LairedEventContext {
  signature: string;
  slot: number;
}

export interface LairedEventSubscription {
  subscriptionId: number;
  unsubscribe: () => Promise<void>;
}

const sharedCoder = new BorshCoder(LAIRED_IDL);

function toPubkey(v: unknown): PublicKey {
  if (v instanceof PublicKey) return v;
  return new PublicKey(v as string | Uint8Array);
}

function toBigInt(v: unknown): bigint {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") return BigInt(v);
  return BigInt((v as { toString(): string }).toString());
}

function normalizeEvent(name: string, d: Record<string, unknown>): LairedEvent | null {
  switch (name) {
    case "ProtocolInitialized":
      return {
        name,
        data: {
          authority: toPubkey(d.authority),
          treasury: toPubkey(d.treasury),
          maxMintFeeBps: Number(d.max_mint_fee_bps ?? d.maxMintFeeBps),
        },
      };
    case "ProtocolConfigUpdated":
      return {
        name,
        data: {
          authority: toPubkey(d.authority),
          treasury: toPubkey(d.treasury),
          maxMintFeeBps: Number(d.max_mint_fee_bps ?? d.maxMintFeeBps),
        },
      };
    case "EtfCreated":
      return {
        name,
        data: {
          etf: toPubkey(d.etf),
          etfId: toBigInt(d.etf_id ?? d.etfId),
          creator: toPubkey(d.creator),
          etfMint: toPubkey(d.etf_mint ?? d.etfMint),
          name: String(d.name),
          symbol: String(d.symbol),
          mintFeeBps: Number(d.mint_fee_bps ?? d.mintFeeBps),
          allowIssuerControlled: Boolean(d.allow_issuer_controlled ?? d.allowIssuerControlled ?? false),
        },
      };
    case "ComponentAdded":
      return {
        name,
        data: {
          etf: toPubkey(d.etf),
          etfId: toBigInt(d.etf_id ?? d.etfId),
          index: Number(d.index),
          mint: toPubkey(d.mint),
          vault: toPubkey(d.vault),
          unitsPerShare: toBigInt(d.units_per_share ?? d.unitsPerShare),
          decimals: Number(d.decimals),
        },
      };
    case "EtfFinalized":
      return {
        name,
        data: {
          etf: toPubkey(d.etf),
          etfId: toBigInt(d.etf_id ?? d.etfId),
          componentCount: Number(d.component_count ?? d.componentCount),
        },
      };
    case "SharesMinted":
      return {
        name,
        data: {
          etf: toPubkey(d.etf),
          etfId: toBigInt(d.etf_id ?? d.etfId),
          user: toPubkey(d.user),
          totalSharesMinted: toBigInt(d.total_shares_minted ?? d.totalSharesMinted),
          userShares: toBigInt(d.user_shares ?? d.userShares),
          feeShares: toBigInt(d.fee_shares ?? d.feeShares),
          newTotalShares: toBigInt(d.new_total_shares ?? d.newTotalShares),
        },
      };
    case "SharesRedeemed":
      return {
        name,
        data: {
          etf: toPubkey(d.etf),
          etfId: toBigInt(d.etf_id ?? d.etfId),
          user: toPubkey(d.user),
          sharesBurned: toBigInt(d.shares_burned ?? d.sharesBurned),
          newTotalShares: toBigInt(d.new_total_shares ?? d.newTotalShares),
        },
      };
    case "EtfMintPauseUpdated":
      return {
        name,
        data: {
          etf: toPubkey(d.etf),
          etfId: toBigInt(d.etf_id ?? d.etfId),
          mintPaused: Boolean(d.mint_paused ?? d.mintPaused),
          updatedBy: toPubkey(d.updated_by ?? d.updatedBy),
        },
      };
    case "GlobalMintPauseUpdated":
      return {
        name,
        data: {
          globalMintPaused: Boolean(d.global_mint_paused ?? d.globalMintPaused),
          updatedBy: toPubkey(d.updated_by ?? d.updatedBy),
        },
      };
    default:
      return null;
  }
}

/**
 * Parses all structured Laired Anchor events from a raw Solana transaction log array.
 */
export function parseLogsEvents(
  logs: readonly string[],
  programId: PublicKey = LAIRED_PROGRAM_ID
): LairedEvent[] {
  const parser = new EventParser(programId, sharedCoder);
  const parsed: LairedEvent[] = [];
  for (const raw of parser.parseLogs(logs as string[])) {
    const normalized = normalizeEvent(raw.name, raw.data as Record<string, unknown>);
    if (normalized) {
      parsed.push(normalized);
    }
  }
  return parsed;
}

/**
 * Fetches a confirmed transaction by signature and decodes all Laired events from its logs.
 */
export async function parseTransactionEvents(
  connection: Connection,
  signature: string,
  opts?: {
    commitment?: Finality;
    programId?: PublicKey;
  }
): Promise<LairedEvent[]> {
  const tx = await connection.getTransaction(signature, {
    commitment: opts?.commitment ?? "confirmed",
    maxSupportedTransactionVersion: 0,
  });
  if (!tx?.meta?.logMessages) {
    return [];
  }
  return parseLogsEvents(tx.meta.logMessages, opts?.programId ?? LAIRED_PROGRAM_ID);
}

/**
 * Subscribes to live Laired program logs via WebSocket and emits decoded typed events.
 */
export function subscribeEvents(
  connection: Connection,
  callback: (event: LairedEvent, context: LairedEventContext) => void,
  opts?: {
    commitment?: Commitment;
    programId?: PublicKey;
    filter?: readonly LairedEventName[];
  }
): LairedEventSubscription {
  const programId = opts?.programId ?? LAIRED_PROGRAM_ID;
  const filterSet = opts?.filter ? new Set<LairedEventName>(opts.filter) : null;

  const subscriptionId = connection.onLogs(
    programId,
    (logInfo: Logs, ctx) => {
      if (logInfo.err) return;
      const events = parseLogsEvents(logInfo.logs, programId);
      for (const ev of events) {
        if (!filterSet || filterSet.has(ev.name)) {
          callback(ev, { signature: logInfo.signature, slot: ctx.slot });
        }
      }
    },
    opts?.commitment ?? "confirmed"
  );

  return {
    subscriptionId,
    unsubscribe: () => connection.removeOnLogsListener(subscriptionId),
  };
}

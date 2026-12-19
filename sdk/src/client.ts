import { AnchorProvider, BorshAccountsCoder, Program, utils } from "@coral-xyz/anchor";
import {
  AccountMeta,
  Commitment,
  Connection,
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  unpackAccount,
} from "@solana/spl-token";
import BN from "bn.js";

import { LAIRED_IDL, LAIRED_PROGRAM_ID } from "./idl";
import {
  LairedEvent,
  LairedEventContext,
  LairedEventName,
  LairedEventSubscription,
  parseLogsEvents,
  parseTransactionEvents,
  subscribeEvents,
} from "./events";
import {
  deriveEtfMintPda,
  deriveEtfPda,
  deriveProtocolConfigPda,
  deriveVaultPda,
  U64Like,
} from "./pda";
import {
  ComponentSpec,
  MintQuote,
  quoteMint,
  quoteRedeem,
  RedeemQuote,
  verifyBasketBacking,
} from "./math";

export interface ProtocolConfigAccount {
  authority: PublicKey;
  treasury: PublicKey;
  maxMintFeeBps: number;
  globalMintPaused: boolean;
  etfCount: bigint;
  bump: number;
}

export interface EtfBasketAccount {
  address: PublicKey;
  etfId: bigint;
  creator: PublicKey;
  name: string;
  symbol: string;
  etfMint: PublicKey;
  totalShares: bigint;
  mintFeeBps: number;
  mintPaused: boolean;
  finalized: boolean;
  componentCount: number;
  components: ComponentSpec[];
  etfMintBump: number;
  bump: number;
  allowIssuerControlled: boolean;
}

export interface VaultBalanceStatus {
  mint: PublicKey;
  vault: PublicKey;
  tokenProgram: PublicKey;
  balance: bigint;
  requiredBalance: bigint;
  decimals: number;
  isExact: boolean;
  isSolvent: boolean;
}

export interface EtfSolvencyReport {
  etf: EtfBasketAccount;
  vaults: VaultBalanceStatus[];
  isSolvent: boolean;
  isExact: boolean;
}

export interface AtaRequest {
  mint: PublicKey;
  owner: PublicKey;
  allowOwnerOffCurve?: boolean;
  tokenProgram?: PublicKey;
}

export interface EnsureAtaResult {
  atas: PublicKey[];
  missingAtas: PublicKey[];
  instructions: TransactionInstruction[];
}

export interface BuiltMintTransaction {
  transaction: Transaction;
  quote: MintQuote;
  createdAtas: PublicKey[];
}

export interface BuiltRedeemTransaction {
  transaction: Transaction;
  quote: RedeemQuote;
  createdAtas: PublicKey[];
}

export interface CreateEtfComponentInput {
  componentMint: PublicKey;
  unitsPerShare: U64Like;
  tokenProgram?: PublicKey;
}

export interface BuiltCreateEtfTransactions {
  etf: PublicKey;
  etfMint: PublicKey;
  vaults: PublicKey[];
  transactions: Transaction[];
}

const ACCOUNTS_CODER = new BorshAccountsCoder(LAIRED_IDL as any);

export const ETF_BASKET_DISCRIMINATOR: Uint8Array = Uint8Array.from(
  ACCOUNTS_CODER.accountDiscriminator("EtfBasket")
);

export const PROTOCOL_CONFIG_DISCRIMINATOR: Uint8Array = Uint8Array.from(
  ACCOUNTS_CODER.accountDiscriminator("ProtocolConfig")
);

function toBN(v: U64Like): BN {
  return BN.isBN(v) ? v : new BN(BigInt(v).toString(10));
}

function toBigIntU64(v: U64Like): bigint {
  return BN.isBN(v) ? BigInt(v.toString(10)) : BigInt(v);
}

function parseProtocolConfig(raw: any): ProtocolConfigAccount {
  return {
    authority: new PublicKey(raw.authority),
    treasury: new PublicKey(raw.treasury),
    maxMintFeeBps: Number(raw.maxMintFeeBps ?? raw.max_mint_fee_bps),
    globalMintPaused: Boolean(raw.globalMintPaused ?? raw.global_mint_paused),
    etfCount: BigInt((raw.etfCount ?? raw.etf_count).toString()),
    bump: Number(raw.bump),
  };
}

function parseEtfBasket(address: PublicKey, raw: any): EtfBasketAccount {
  const count = Number(raw.componentCount ?? raw.component_count);
  const active: ComponentSpec[] = (raw.components as any[])
    .slice(0, count)
    .map((c) => ({
      mint: new PublicKey(c.mint),
      vault: new PublicKey(c.vault),
      unitsPerShare: BigInt((c.unitsPerShare ?? c.units_per_share).toString()),
      decimals: Number(c.decimals),
    }));

  return {
    address,
    etfId: BigInt((raw.etfId ?? raw.etf_id).toString()),
    creator: new PublicKey(raw.creator),
    name: String(raw.name),
    symbol: String(raw.symbol),
    etfMint: new PublicKey(raw.etfMint ?? raw.etf_mint),
    totalShares: BigInt((raw.totalShares ?? raw.total_shares).toString()),
    mintFeeBps: Number(raw.mintFeeBps ?? raw.mint_fee_bps),
    mintPaused: Boolean(raw.mintPaused ?? raw.mint_paused),
    finalized: Boolean(raw.finalized),
    componentCount: count,
    components: active,
    etfMintBump: Number(raw.etfMintBump ?? raw.etf_mint_bump),
    bump: Number(raw.bump),
    allowIssuerControlled: Boolean(raw.allowIssuerControlled ?? raw.allow_issuer_controlled ?? false),
  };
}

function decodeEtfBasketAccountData(data: Buffer): any {
  try {
    return ACCOUNTS_CODER.decode("EtfBasket", data);
  } catch {
    // Backward-compatible decode for legacy Devnet EtfBasket accounts created
    // before the trailing allow_issuer_controlled: bool field was appended.
    return ACCOUNTS_CODER.decode("EtfBasket", Buffer.concat([data, Buffer.from([0])]));
  }
}

/**
 * Standalone read-only fetcher for ProtocolConfig (no wallet required).
 */
export async function fetchProtocolConfig(
  connection: Connection,
  programId: PublicKey = LAIRED_PROGRAM_ID
): Promise<ProtocolConfigAccount> {
  const [pda] = deriveProtocolConfigPda(programId);
  const info = await connection.getAccountInfo(pda);
  if (!info) {
    throw new Error(`ProtocolConfig account not found at ${pda.toBase58()}`);
  }
  const decoded = ACCOUNTS_CODER.decode("ProtocolConfig", info.data);
  return parseProtocolConfig(decoded);
}

/**
 * Standalone read-only fetcher for a single EtfBasket by numeric etfId (no wallet required).
 */
export async function fetchEtf(
  connection: Connection,
  etfId: U64Like,
  programId: PublicKey = LAIRED_PROGRAM_ID
): Promise<EtfBasketAccount> {
  const [etfPda] = deriveEtfPda(etfId, programId);
  return fetchEtfByAddress(connection, etfPda);
}

/**
 * Standalone read-only fetcher for a single EtfBasket by account address (no wallet required).
 */
export async function fetchEtfByAddress(
  connection: Connection,
  etfAddress: PublicKey
): Promise<EtfBasketAccount> {
  const info = await connection.getAccountInfo(etfAddress);
  if (!info) {
    throw new Error(`EtfBasket account not found at ${etfAddress.toBase58()}`);
  }
  const decoded = decodeEtfBasketAccountData(info.data);
  return parseEtfBasket(etfAddress, decoded);
}

/**
 * Discovers all Laired on-chain ETFs via getProgramAccounts with an 8-byte
 * EtfBasket Anchor account discriminator memcmp filter (no wallet required).
 * Sorted ascending by etfId.
 */
export async function fetchAllEtfs(
  connection: Connection,
  programId: PublicKey = LAIRED_PROGRAM_ID
): Promise<EtfBasketAccount[]> {
  const accounts = await connection.getProgramAccounts(programId, {
    filters: [
      {
        memcmp: {
          offset: 0,
          bytes: utils.bytes.bs58.encode(Buffer.from(ETF_BASKET_DISCRIMINATOR)),
        },
      },
    ],
  });

  const etfs = accounts.map(({ pubkey, account }) => {
    const decoded = decodeEtfBasketAccountData(account.data);
    return parseEtfBasket(pubkey, decoded);
  });

  etfs.sort((a, b) => (a.etfId < b.etfId ? -1 : a.etfId > b.etfId ? 1 : 0));
  return etfs;
}

/**
 * Fetches live SPL custody vault balances for an ETF in a single RPC call
 * and verifies the 1:1 solvency invariant client-side.
 */
export async function fetchVaultBalances(
  connection: Connection,
  etf: EtfBasketAccount
): Promise<EtfSolvencyReport> {
  const vaultKeys = etf.components.map((c) => c.vault);
  const infos = await connection.getMultipleAccountsInfo(vaultKeys);

  const balances: bigint[] = [];
  const vaults: VaultBalanceStatus[] = etf.components.map((c, idx) => {
    const info = infos[idx];
    if (!info) {
      throw new Error(`Missing custody vault account ${c.vault.toBase58()}`);
    }
    const tokenProgram = info.owner.equals(TOKEN_2022_PROGRAM_ID)
      ? TOKEN_2022_PROGRAM_ID
      : TOKEN_PROGRAM_ID;
    const unpacked = unpackAccount(c.vault, info, tokenProgram);
    const balance = unpacked.amount;
    balances.push(balance);
    const requiredBalance = etf.totalShares * c.unitsPerShare;
    return {
      mint: c.mint,
      vault: c.vault,
      tokenProgram,
      balance,
      requiredBalance,
      decimals: c.decimals,
      isExact: balance === requiredBalance,
      isSolvent: balance >= requiredBalance,
    };
  });

  const isSolvent = verifyBasketBacking(
    balances,
    etf.totalShares,
    etf.components.map((c) => c.unitsPerShare)
  );
  const isExact = vaults.every((v) => v.isExact);

  return { etf, vaults, isSolvent, isExact };
}

/**
 * Checks a batch of Associated Token Accounts in one getMultipleAccountsInfo RPC call
 * and returns idempotent create-ATA instructions for every account that does not yet exist.
 */
export async function ensureAtaInstructions(
  connection: Connection,
  payer: PublicKey,
  requests: AtaRequest[]
): Promise<EnsureAtaResult> {
  if (requests.length === 0) {
    return { atas: [], missingAtas: [], instructions: [] };
  }

  const atas = requests.map((req) =>
    getAssociatedTokenAddressSync(
      req.mint,
      req.owner,
      Boolean(req.allowOwnerOffCurve),
      req.tokenProgram ?? TOKEN_PROGRAM_ID,
      ASSOCIATED_TOKEN_PROGRAM_ID
    )
  );

  const infos = await connection.getMultipleAccountsInfo(atas);
  const seenMissing = new Set<string>();
  const missingAtas: PublicKey[] = [];
  const instructions: TransactionInstruction[] = [];

  for (let i = 0; i < requests.length; i++) {
    if (infos[i] !== null) continue;
    const ata = atas[i];
    const key = ata.toBase58();
    if (seenMissing.has(key)) continue;
    seenMissing.add(key);

    missingAtas.push(ata);
    instructions.push(
      createAssociatedTokenAccountIdempotentInstruction(
        payer,
        ata,
        requests[i].owner,
        requests[i].mint,
        requests[i].tokenProgram ?? TOKEN_PROGRAM_ID,
        ASSOCIATED_TOKEN_PROGRAM_ID
      )
    );
  }

  return { atas, missingAtas, instructions };
}

export class LairedClient {
  public readonly program: Program;
  public readonly programId: PublicKey;
  public readonly connection: Connection;

  constructor(
    provider: AnchorProvider,
    programId: PublicKey = LAIRED_PROGRAM_ID
  ) {
    this.programId = programId;
    this.connection = provider.connection;
    const idlWithAddress = { ...LAIRED_IDL, address: programId.toBase58() };
    this.program = new Program(idlWithAddress, provider);
  }

  /**
   * Creates a read-only / transaction-building LairedClient that does not require
   * a connected wallet signer (ideal for SSR, API servers, and pre-connect UIs).
   */
  static readOnly(
    connection: Connection,
    programId: PublicKey = LAIRED_PROGRAM_ID
  ): LairedClient {
    const dummyWallet = {
      publicKey: PublicKey.default,
      signTransaction: async <T>(tx: T): Promise<T> => tx,
      signAllTransactions: async <T>(txs: T[]): Promise<T[]> => txs,
    };
    const provider = new AnchorProvider(connection, dummyWallet as any, {
      commitment: "confirmed",
    });
    return new LairedClient(provider, programId);
  }

  async fetchProtocolConfig(): Promise<ProtocolConfigAccount> {
    return fetchProtocolConfig(this.connection, this.programId);
  }

  async fetchEtf(etfId: U64Like): Promise<EtfBasketAccount> {
    return fetchEtf(this.connection, etfId, this.programId);
  }

  async fetchEtfByAddress(etfAddress: PublicKey): Promise<EtfBasketAccount> {
    return fetchEtfByAddress(this.connection, etfAddress);
  }

  async fetchAllEtfs(): Promise<EtfBasketAccount[]> {
    return fetchAllEtfs(this.connection, this.programId);
  }

  async fetchVaultBalances(etf: EtfBasketAccount): Promise<EtfSolvencyReport> {
    return fetchVaultBalances(this.connection, etf);
  }

  /**
   * Resolves each component's SPL token program (classic SPL Token or Token-2022)
   * from its custody vault account owner in a single batched RPC call.
   */
  async resolveComponentTokenPrograms(
    components: ComponentSpec[]
  ): Promise<PublicKey[]> {
    if (components.length === 0) return [];
    const infos = await this.connection.getMultipleAccountsInfo(
      components.map((c) => c.vault)
    );
    return infos.map((info, idx) => {
      if (!info) {
        throw new Error(
          `Missing custody vault account ${components[idx].vault.toBase58()}`
        );
      }
      if (info.owner.equals(TOKEN_2022_PROGRAM_ID)) return TOKEN_2022_PROGRAM_ID;
      if (info.owner.equals(TOKEN_PROGRAM_ID)) return TOKEN_PROGRAM_ID;
      throw new Error(
        `Unsupported vault token program ${info.owner.toBase58()} for vault ${components[idx].vault.toBase58()}`
      );
    });
  }

  /**
   * Builds the ordered remainingAccounts array for mint_shares and redeem_shares:
   *   [user_component_ata_0, vault_0, user_component_ata_1, vault_1, ...]
   */
  buildComponentRemainingAccounts(
    user: PublicKey,
    components: ComponentSpec[],
    userComponentAccounts?: PublicKey[],
    componentTokenPrograms?: PublicKey[],
    includeMint: boolean = false
  ): AccountMeta[] {
    const metas: AccountMeta[] = [];
    for (let i = 0; i < components.length; i++) {
      const comp = components[i];
      const tokenProg = componentTokenPrograms?.[i] ?? TOKEN_PROGRAM_ID;
      const userAta =
        userComponentAccounts?.[i] ??
        getAssociatedTokenAddressSync(comp.mint, user, false, tokenProg);
      metas.push(
        { pubkey: userAta, isWritable: true, isSigner: false },
        { pubkey: comp.vault, isWritable: true, isSigner: false }
      );
      if (includeMint) {
        metas.push({ pubkey: comp.mint, isWritable: false, isSigner: false });
      }
    }
    return metas;
  }

  async buildInitializeProtocolIx(params: {
    authority: PublicKey;
    treasury: PublicKey;
    maxMintFeeBps: number;
  }): Promise<TransactionInstruction> {
    const [protocolConfig] = deriveProtocolConfigPda(this.programId);
    return this.program.methods
      .initializeProtocol(params.treasury, params.maxMintFeeBps)
      .accountsPartial({
        authority: params.authority,
        protocolConfig,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
  }

  async buildUpdateProtocolConfigIx(params: {
    authority: PublicKey;
    newAuthority?: PublicKey | null;
    newTreasury?: PublicKey | null;
    newMaxMintFeeBps?: number | null;
  }): Promise<TransactionInstruction> {
    const [protocolConfig] = deriveProtocolConfigPda(this.programId);
    return this.program.methods
      .updateProtocolConfig(
        params.newAuthority ?? null,
        params.newTreasury ?? null,
        params.newMaxMintFeeBps ?? null
      )
      .accountsPartial({
        authority: params.authority,
        protocolConfig,
      })
      .instruction();
  }

  async buildCreateEtfIx(params: {
    creator: PublicKey;
    etfId: U64Like;
    name: string;
    symbol: string;
    mintFeeBps: number;
    allowIssuerControlled?: boolean;
  }): Promise<TransactionInstruction> {
    const [protocolConfig] = deriveProtocolConfigPda(this.programId);
    const [etf] = deriveEtfPda(params.etfId, this.programId);
    const [etfMint] = deriveEtfMintPda(etf, this.programId);
    return this.program.methods
      .createEtf(
        toBN(params.etfId),
        params.name,
        params.symbol,
        params.mintFeeBps,
        Boolean(params.allowIssuerControlled ?? false)
      )
      .accountsPartial({
        creator: params.creator,
        protocolConfig,
        etf,
        etfMint,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        rent: SYSVAR_RENT_PUBKEY,
      })
      .instruction();
  }

  async buildAddComponentIx(params: {
    creator: PublicKey;
    etfId: U64Like;
    componentMint: PublicKey;
    unitsPerShare: U64Like;
    tokenProgram?: PublicKey;
  }): Promise<TransactionInstruction> {
    const [etf] = deriveEtfPda(params.etfId, this.programId);
    const [vault] = deriveVaultPda(etf, params.componentMint, this.programId);
    let tokenProgram = params.tokenProgram;
    if (!tokenProgram) {
      const mintInfo = await this.connection.getAccountInfo(params.componentMint);
      tokenProgram = mintInfo?.owner.equals(TOKEN_2022_PROGRAM_ID)
        ? TOKEN_2022_PROGRAM_ID
        : TOKEN_PROGRAM_ID;
    }
    return this.program.methods
      .addComponent(toBN(params.unitsPerShare))
      .accountsPartial({
        creator: params.creator,
        etf,
        componentMint: params.componentMint,
        vault,
        tokenProgram,
        systemProgram: SystemProgram.programId,
        rent: SYSVAR_RENT_PUBKEY,
      })
      .instruction();
  }

  async buildFinalizeEtfIx(params: {
    creator: PublicKey;
    etfId: U64Like;
  }): Promise<TransactionInstruction> {
    const [etf] = deriveEtfPda(params.etfId, this.programId);
    return this.program.methods
      .finalizeEtf()
      .accountsPartial({
        creator: params.creator,
        etf,
      })
      .instruction();
  }

  async buildMintSharesIx(params: {
    user: PublicKey;
    etf: EtfBasketAccount;
    shares: U64Like;
    treasury: PublicKey;
    userEtfAccount?: PublicKey;
    treasuryEtfAccount?: PublicKey;
    userComponentAccounts?: PublicKey[];
    componentTokenPrograms?: PublicKey[];
  }): Promise<TransactionInstruction> {
    const [protocolConfig] = deriveProtocolConfigPda(this.programId);
    const userEtfAccount =
      params.userEtfAccount ??
      getAssociatedTokenAddressSync(
        params.etf.etfMint,
        params.user,
        false,
        TOKEN_PROGRAM_ID
      );
    const treasuryEtfAccount =
      params.treasuryEtfAccount ??
      getAssociatedTokenAddressSync(
        params.etf.etfMint,
        params.treasury,
        true,
        TOKEN_PROGRAM_ID
      );

    const componentTokenPrograms =
      params.componentTokenPrograms ??
      (params.userComponentAccounts
        ? undefined
        : await this.resolveComponentTokenPrograms(params.etf.components));

    const remainingAccounts = this.buildComponentRemainingAccounts(
      params.user,
      params.etf.components,
      params.userComponentAccounts,
      componentTokenPrograms,
      params.etf.allowIssuerControlled
    );

    return this.program.methods
      .mintShares(toBN(params.shares))
      .accountsPartial({
        user: params.user,
        protocolConfig,
        etf: params.etf.address,
        etfMint: params.etf.etfMint,
        userEtfAccount,
        treasuryEtfAccount,
        tokenProgram: TOKEN_PROGRAM_ID,
        token2022Program: TOKEN_2022_PROGRAM_ID,
      })
      .remainingAccounts(remainingAccounts)
      .instruction();
  }

  async buildRedeemSharesIx(params: {
    user: PublicKey;
    etf: EtfBasketAccount;
    shares: U64Like;
    userEtfAccount?: PublicKey;
    userComponentAccounts?: PublicKey[];
    componentTokenPrograms?: PublicKey[];
  }): Promise<TransactionInstruction> {
    const userEtfAccount =
      params.userEtfAccount ??
      getAssociatedTokenAddressSync(
        params.etf.etfMint,
        params.user,
        false,
        TOKEN_PROGRAM_ID
      );

    const componentTokenPrograms =
      params.componentTokenPrograms ??
      (params.userComponentAccounts
        ? undefined
        : await this.resolveComponentTokenPrograms(params.etf.components));

    const remainingAccounts = this.buildComponentRemainingAccounts(
      params.user,
      params.etf.components,
      params.userComponentAccounts,
      componentTokenPrograms,
      params.etf.allowIssuerControlled
    );

    return this.program.methods
      .redeemShares(toBN(params.shares))
      .accountsPartial({
        user: params.user,
        etf: params.etf.address,
        etfMint: params.etf.etfMint,
        userEtfAccount,
        tokenProgram: TOKEN_PROGRAM_ID,
        token2022Program: TOKEN_2022_PROGRAM_ID,
      })
      .remainingAccounts(remainingAccounts)
      .instruction();
  }

  async buildSetEtfMintPausedIx(params: {
    caller: PublicKey;
    etfId: U64Like;
    paused: boolean;
  }): Promise<TransactionInstruction> {
    const [protocolConfig] = deriveProtocolConfigPda(this.programId);
    const [etf] = deriveEtfPda(params.etfId, this.programId);
    return this.program.methods
      .setEtfMintPaused(params.paused)
      .accountsPartial({
        caller: params.caller,
        protocolConfig,
        etf,
      })
      .instruction();
  }

  async buildSetGlobalMintPausedIx(params: {
    authority: PublicKey;
    paused: boolean;
  }): Promise<TransactionInstruction> {
    const [protocolConfig] = deriveProtocolConfigPda(this.programId);
    return this.program.methods
      .setGlobalMintPaused(params.paused)
      .accountsPartial({
        authority: params.authority,
        protocolConfig,
      })
      .instruction();
  }

  /**
   * Builds a ready-to-sign mint Transaction with automatic ATA creation checks
   * for the user's ETF share ATA and (when mint_fee_bps > 0) the protocol treasury's
   * ETF share ATA.
   */
  async buildMintTransaction(params: {
    user: PublicKey;
    etf: EtfBasketAccount;
    shares: U64Like;
    treasury?: PublicKey;
    payer?: PublicKey;
    userEtfAccount?: PublicKey;
    treasuryEtfAccount?: PublicKey;
    userComponentAccounts?: PublicKey[];
    checkAtas?: boolean;
  }): Promise<BuiltMintTransaction> {
    const sharesBig = toBigIntU64(params.shares);
    const quote = quoteMint(
      sharesBig,
      params.etf.mintFeeBps,
      params.etf.components
    );

    const treasury =
      params.treasury ?? (await this.fetchProtocolConfig()).treasury;
    const payer = params.payer ?? params.user;
    const checkAtas = params.checkAtas ?? true;

    const tx = new Transaction();
    let createdAtas: PublicKey[] = [];

    if (checkAtas) {
      const ataReqs: AtaRequest[] = [];
      if (!params.userEtfAccount) {
        ataReqs.push({
          mint: params.etf.etfMint,
          owner: params.user,
          allowOwnerOffCurve: false,
        });
      }
      if (!params.treasuryEtfAccount) {
        ataReqs.push({
          mint: params.etf.etfMint,
          owner: treasury,
          allowOwnerOffCurve: true,
        });
      }
      const ensured = await ensureAtaInstructions(
        this.connection,
        payer,
        ataReqs
      );
      for (const ix of ensured.instructions) tx.add(ix);
      createdAtas = ensured.missingAtas;
    }

    const mintIx = await this.buildMintSharesIx({
      user: params.user,
      etf: params.etf,
      shares: sharesBig,
      treasury,
      userEtfAccount: params.userEtfAccount,
      treasuryEtfAccount: params.treasuryEtfAccount,
      userComponentAccounts: params.userComponentAccounts,
    });
    tx.add(mintIx);
    tx.feePayer = payer;

    return { transaction: tx, quote, createdAtas };
  }

  /**
   * Builds a ready-to-sign redeem Transaction with automatic ATA creation checks
   * for every underlying basket component's user ATA.
   */
  async buildRedeemTransaction(params: {
    user: PublicKey;
    etf: EtfBasketAccount;
    shares: U64Like;
    payer?: PublicKey;
    userEtfAccount?: PublicKey;
    userComponentAccounts?: PublicKey[];
    checkAtas?: boolean;
  }): Promise<BuiltRedeemTransaction> {
    const sharesBig = toBigIntU64(params.shares);
    const quote = quoteRedeem(sharesBig, params.etf.components);
    const payer = params.payer ?? params.user;
    const checkAtas = params.checkAtas ?? true;

    const tx = new Transaction();
    let createdAtas: PublicKey[] = [];

    const componentTokenPrograms = !params.userComponentAccounts
      ? await this.resolveComponentTokenPrograms(params.etf.components)
      : undefined;

    if (checkAtas && !params.userComponentAccounts) {
      const ataReqs: AtaRequest[] = params.etf.components.map((c, idx) => ({
        mint: c.mint,
        owner: params.user,
        allowOwnerOffCurve: false,
        tokenProgram: componentTokenPrograms?.[idx] ?? TOKEN_PROGRAM_ID,
      }));
      const ensured = await ensureAtaInstructions(
        this.connection,
        payer,
        ataReqs
      );
      for (const ix of ensured.instructions) tx.add(ix);
      createdAtas = ensured.missingAtas;
    }

    const redeemIx = await this.buildRedeemSharesIx({
      user: params.user,
      etf: params.etf,
      shares: sharesBig,
      userEtfAccount: params.userEtfAccount,
      userComponentAccounts: params.userComponentAccounts,
      componentTokenPrograms,
    });
    tx.add(redeemIx);
    tx.feePayer = payer;

    return { transaction: tx, quote, createdAtas };
  }

  /**
   * Builds batched Transactions to create an on-chain ETF, add all basket components
   * (chunked safely for Solana's 1232-byte transaction limit), and optionally finalize it.
   */
  async buildCreateEtfTransactions(params: {
    creator: PublicKey;
    etfId: U64Like;
    name: string;
    symbol: string;
    mintFeeBps: number;
    allowIssuerControlled?: boolean;
    components: CreateEtfComponentInput[];
    finalize?: boolean;
    maxComponentsPerTx?: number;
  }): Promise<BuiltCreateEtfTransactions> {
    if (params.components.length === 0) {
      throw new RangeError("At least 1 component is required to create an ETF");
    }
    const [etf] = deriveEtfPda(params.etfId, this.programId);
    const [etfMint] = deriveEtfMintPda(etf, this.programId);
    const vaults = params.components.map(
      (c) => deriveVaultPda(etf, c.componentMint, this.programId)[0]
    );

    const finalize = params.finalize ?? true;
    const maxPerTx = Math.max(1, params.maxComponentsPerTx ?? 3);

    const createIx = await this.buildCreateEtfIx({
      creator: params.creator,
      etfId: params.etfId,
      name: params.name,
      symbol: params.symbol,
      mintFeeBps: params.mintFeeBps,
      allowIssuerControlled: params.allowIssuerControlled,
    });

    const addIxs = await Promise.all(
      params.components.map((c) =>
        this.buildAddComponentIx({
          creator: params.creator,
          etfId: params.etfId,
          componentMint: c.componentMint,
          unitsPerShare: c.unitsPerShare,
          tokenProgram: c.tokenProgram,
        })
      )
    );

    const transactions: Transaction[] = [];

    // First transaction: create_etf + up to (maxPerTx - 1) add_component instructions
    const firstBatchCount = Math.min(addIxs.length, Math.max(1, maxPerTx - 1));
    const tx0 = new Transaction();
    tx0.add(createIx);
    for (let i = 0; i < firstBatchCount; i++) {
      tx0.add(addIxs[i]);
    }
    tx0.feePayer = params.creator;
    transactions.push(tx0);

    // Remaining add_component instructions chunked by maxPerTx
    for (let i = firstBatchCount; i < addIxs.length; i += maxPerTx) {
      const tx = new Transaction();
      for (const ix of addIxs.slice(i, i + maxPerTx)) {
        tx.add(ix);
      }
      tx.feePayer = params.creator;
      transactions.push(tx);
    }

    if (finalize) {
      const finalizeIx = await this.buildFinalizeEtfIx({
        creator: params.creator,
        etfId: params.etfId,
      });
      // Attach finalize to the last tx if it has room; otherwise put in its own tx
      const lastTx = transactions[transactions.length - 1];
      if (lastTx.instructions.length < maxPerTx) {
        lastTx.add(finalizeIx);
      } else {
        const finTx = new Transaction().add(finalizeIx);
        finTx.feePayer = params.creator;
        transactions.push(finTx);
      }
    }

    return { etf, etfMint, vaults, transactions };
  }

  /** Parses structured Laired events from a raw Solana log array. */
  parseLogsEvents(logs: readonly string[]): LairedEvent[] {
    return parseLogsEvents(logs, this.programId);
  }

  /** Fetches a confirmed transaction and decodes all Laired events from its logs. */
  async parseTransactionEvents(
    signature: string,
    commitment?: "confirmed" | "finalized"
  ): Promise<LairedEvent[]> {
    return parseTransactionEvents(this.connection, signature, {
      commitment,
      programId: this.programId,
    });
  }

  /** Subscribes to live Laired program events over WebSocket. */
  subscribeEvents(
    callback: (event: LairedEvent, context: LairedEventContext) => void,
    opts?: { commitment?: Commitment; filter?: readonly LairedEventName[] }
  ): LairedEventSubscription {
    return subscribeEvents(this.connection, callback, {
      commitment: opts?.commitment,
      filter: opts?.filter,
      programId: this.programId,
    });
  }
}

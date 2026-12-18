import { AnchorProvider, Program } from "@coral-xyz/anchor";
import {
  AccountMeta,
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  TransactionInstruction,
} from "@solana/web3.js";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import BN from "bn.js";

import { LAIRED_IDL, LAIRED_PROGRAM_ID } from "./idl";
import {
  deriveEtfMintPda,
  deriveEtfPda,
  deriveProtocolConfigPda,
  deriveVaultPda,
  U64Like,
} from "./pda";
import { ComponentSpec } from "./math";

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
}

function toBN(v: U64Like): BN {
  return BN.isBN(v) ? v : new BN(BigInt(v).toString(10));
}

function parseEtfBasket(address: PublicKey, raw: any): EtfBasketAccount {
  const count = Number(raw.componentCount);
  const active: ComponentSpec[] = (raw.components as any[])
    .slice(0, count)
    .map((c) => ({
      mint: new PublicKey(c.mint),
      vault: new PublicKey(c.vault),
      unitsPerShare: BigInt(c.unitsPerShare.toString()),
      decimals: Number(c.decimals),
    }));

  return {
    address,
    etfId: BigInt(raw.etfId.toString()),
    creator: new PublicKey(raw.creator),
    name: String(raw.name),
    symbol: String(raw.symbol),
    etfMint: new PublicKey(raw.etfMint),
    totalShares: BigInt(raw.totalShares.toString()),
    mintFeeBps: Number(raw.mintFeeBps),
    mintPaused: Boolean(raw.mintPaused),
    finalized: Boolean(raw.finalized),
    componentCount: count,
    components: active,
    etfMintBump: Number(raw.etfMintBump),
    bump: Number(raw.bump),
  };
}

export class LairedClient {
  public readonly program: Program;
  public readonly programId: PublicKey;

  constructor(
    provider: AnchorProvider,
    programId: PublicKey = LAIRED_PROGRAM_ID
  ) {
    this.programId = programId;
    const idlWithAddress = { ...LAIRED_IDL, address: programId.toBase58() };
    this.program = new Program(idlWithAddress, provider);
  }

  async fetchProtocolConfig(): Promise<ProtocolConfigAccount> {
    const [pda] = deriveProtocolConfigPda(this.programId);
    const raw: any = await (this.program.account as any).protocolConfig.fetch(pda);
    return {
      authority: new PublicKey(raw.authority),
      treasury: new PublicKey(raw.treasury),
      maxMintFeeBps: Number(raw.maxMintFeeBps),
      globalMintPaused: Boolean(raw.globalMintPaused),
      etfCount: BigInt(raw.etfCount.toString()),
      bump: Number(raw.bump),
    };
  }

  async fetchEtf(etfId: U64Like): Promise<EtfBasketAccount> {
    const [etfPda] = deriveEtfPda(etfId, this.programId);
    const raw: any = await (this.program.account as any).etfBasket.fetch(etfPda);
    return parseEtfBasket(etfPda, raw);
  }

  async fetchAllEtfs(): Promise<EtfBasketAccount[]> {
    const rows: any[] = await (this.program.account as any).etfBasket.all();
    return rows.map((row) => parseEtfBasket(row.publicKey, row.account));
  }

  /**
   * Builds the ordered remainingAccounts array for mint_shares and redeem_shares:
   *   [user_component_ata_0, vault_0, user_component_ata_1, vault_1, ...]
   */
  buildComponentRemainingAccounts(
    user: PublicKey,
    components: ComponentSpec[],
    userComponentAccounts?: PublicKey[]
  ): AccountMeta[] {
    const metas: AccountMeta[] = [];
    for (let i = 0; i < components.length; i++) {
      const comp = components[i];
      const userAta =
        userComponentAccounts?.[i] ??
        getAssociatedTokenAddressSync(comp.mint, user, false, TOKEN_PROGRAM_ID);
      metas.push(
        { pubkey: userAta, isWritable: true, isSigner: false },
        { pubkey: comp.vault, isWritable: true, isSigner: false }
      );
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

  async buildCreateEtfIx(params: {
    creator: PublicKey;
    etfId: U64Like;
    name: string;
    symbol: string;
    mintFeeBps: number;
  }): Promise<TransactionInstruction> {
    const [protocolConfig] = deriveProtocolConfigPda(this.programId);
    const [etf] = deriveEtfPda(params.etfId, this.programId);
    const [etfMint] = deriveEtfMintPda(etf, this.programId);
    return this.program.methods
      .createEtf(toBN(params.etfId), params.name, params.symbol, params.mintFeeBps)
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
  }): Promise<TransactionInstruction> {
    const [etf] = deriveEtfPda(params.etfId, this.programId);
    const [vault] = deriveVaultPda(etf, params.componentMint, this.programId);
    return this.program.methods
      .addComponent(toBN(params.unitsPerShare))
      .accountsPartial({
        creator: params.creator,
        etf,
        componentMint: params.componentMint,
        vault,
        tokenProgram: TOKEN_PROGRAM_ID,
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

    const remainingAccounts = this.buildComponentRemainingAccounts(
      params.user,
      params.etf.components,
      params.userComponentAccounts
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
  }): Promise<TransactionInstruction> {
    const userEtfAccount =
      params.userEtfAccount ??
      getAssociatedTokenAddressSync(
        params.etf.etfMint,
        params.user,
        false,
        TOKEN_PROGRAM_ID
      );

    const remainingAccounts = this.buildComponentRemainingAccounts(
      params.user,
      params.etf.components,
      params.userComponentAccounts
    );

    return this.program.methods
      .redeemShares(toBN(params.shares))
      .accountsPartial({
        user: params.user,
        etf: params.etf.address,
        etfMint: params.etf.etfMint,
        userEtfAccount,
        tokenProgram: TOKEN_PROGRAM_ID,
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
}

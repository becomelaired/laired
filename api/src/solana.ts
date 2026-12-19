import { Connection, PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import {
  EtfBasketAccount,
  EtfSolvencyReport,
  fetchAllEtfs,
  fetchEtfByAddress,
  fetchProtocolConfig,
  fetchVaultBalances,
  ProtocolConfigAccount,
  rawSharesToUi,
  rawToUiAmount,
  VaultBalanceStatus,
} from "@laired/sdk";

export type TokenStandard = "SPL" | "Token-2022";
export type SafetyTier = "strict_trustless" | "regulated_rwa";
export type ProofOfReserveStatus =
  | "PASS_EXACT"
  | "PASS_SURPLUS"
  | "FAIL_SHORTFALL"
  | "UNFINALIZED";

export interface ComponentDetailDto {
  index: number;
  mint: string;
  vault: string;
  tokenProgram: string;
  standard: TokenStandard;
  decimals: number;
  unitsPerShare: string;
  vaultBalanceRaw: string;
  vaultBalanceUi: string;
  requiredBalanceRaw: string;
  requiredBalanceUi: string;
  surplusRaw: string;
  isExact: boolean;
  isSolvent: boolean;
}

export interface BasketSummaryDto {
  address: string;
  etfId: string;
  symbol: string;
  name: string;
  shareMint: string;
  creator: string;
  totalSharesRaw: string;
  totalSharesUi: string;
  mintFeeBps: number;
  mintPaused: boolean;
  finalized: boolean;
  allowIssuerControlled: boolean;
  safetyTier: SafetyTier;
  componentCount: number;
  standards: {
    splCount: number;
    token2022Count: number;
    isMixed: boolean;
  };
  proofOfReserve: {
    verified: boolean;
    isSolvent: boolean;
    isExact: boolean;
    status: ProofOfReserveStatus;
  };
}

export interface BasketDetailDto extends BasketSummaryDto {
  slot: number;
  fetchedAt: string;
  components: ComponentDetailDto[];
}

export interface BasketVerifyDto {
  basketAddress: string;
  etfId: string;
  symbol: string;
  name: string;
  shareMint: string;
  slot: number;
  verifiedAt: string;
  finalized: boolean;
  allowIssuerControlled: boolean;
  safetyTier: SafetyTier;
  verified: boolean;
  isSolvent: boolean;
  isExact: boolean;
  status: ProofOfReserveStatus;
  totalSharesRaw: string;
  totalSharesUi: string;
  vaults: ComponentDetailDto[];
}

export interface LairedDataSource {
  getSlot(): Promise<number>;
  getProtocolConfig(): Promise<ProtocolConfigAccount>;
  getAllEtfs(): Promise<EtfBasketAccount[]>;
  getEtfByAddress(address: PublicKey): Promise<EtfBasketAccount>;
  getVaultBalances(etf: EtfBasketAccount): Promise<EtfSolvencyReport>;
}

export class RpcLairedDataSource implements LairedDataSource {
  private readonly connection: Connection;

  constructor(
    rpcUrl: string,
    private readonly programId: PublicKey
  ) {
    this.connection = new Connection(rpcUrl, "confirmed");
  }

  async getSlot(): Promise<number> {
    return this.connection.getSlot("confirmed");
  }

  async getProtocolConfig(): Promise<ProtocolConfigAccount> {
    return fetchProtocolConfig(this.connection, this.programId);
  }

  async getAllEtfs(): Promise<EtfBasketAccount[]> {
    return fetchAllEtfs(this.connection, this.programId);
  }

  async getEtfByAddress(address: PublicKey): Promise<EtfBasketAccount> {
    return fetchEtfByAddress(this.connection, address);
  }

  async getVaultBalances(etf: EtfBasketAccount): Promise<EtfSolvencyReport> {
    return fetchVaultBalances(this.connection, etf);
  }
}

export function classifySafetyTier(allowIssuerControlled: boolean): SafetyTier {
  return allowIssuerControlled ? "regulated_rwa" : "strict_trustless";
}

export function classifyTokenStandard(tokenProgram: PublicKey): TokenStandard {
  return tokenProgram.equals(TOKEN_2022_PROGRAM_ID) ? "Token-2022" : "SPL";
}

export function classifyPorStatus(
  finalized: boolean,
  isSolvent: boolean,
  isExact: boolean
): ProofOfReserveStatus {
  if (!finalized) return "UNFINALIZED";
  if (!isSolvent) return "FAIL_SHORTFALL";
  return isExact ? "PASS_EXACT" : "PASS_SURPLUS";
}

export function formatComponentDetail(
  vault: VaultBalanceStatus,
  unitsPerShare: bigint,
  index: number
): ComponentDetailDto {
  const surplus = vault.balance - vault.requiredBalance;
  return {
    index,
    mint: vault.mint.toBase58(),
    vault: vault.vault.toBase58(),
    tokenProgram: vault.tokenProgram.toBase58(),
    standard: classifyTokenStandard(vault.tokenProgram),
    decimals: vault.decimals,
    unitsPerShare: unitsPerShare.toString(),
    vaultBalanceRaw: vault.balance.toString(),
    vaultBalanceUi: rawToUiAmount(vault.balance, vault.decimals),
    requiredBalanceRaw: vault.requiredBalance.toString(),
    requiredBalanceUi: rawToUiAmount(vault.requiredBalance, vault.decimals),
    surplusRaw: surplus.toString(),
    isExact: vault.isExact,
    isSolvent: vault.isSolvent,
  };
}

export function toBasketDetail(
  etf: EtfBasketAccount,
  solvency: EtfSolvencyReport,
  slot: number,
  fetchedAt: string = new Date().toISOString()
): BasketDetailDto {
  const components = solvency.vaults.map((v, idx) =>
    formatComponentDetail(v, etf.components[idx].unitsPerShare, idx)
  );
  const splCount = components.filter((c) => c.standard === "SPL").length;
  const token2022Count = components.filter((c) => c.standard === "Token-2022").length;
  const status = classifyPorStatus(etf.finalized, solvency.isSolvent, solvency.isExact);

  return {
    address: etf.address.toBase58(),
    etfId: etf.etfId.toString(),
    symbol: etf.symbol,
    name: etf.name,
    shareMint: etf.etfMint.toBase58(),
    creator: etf.creator.toBase58(),
    totalSharesRaw: etf.totalShares.toString(),
    totalSharesUi: rawSharesToUi(etf.totalShares),
    mintFeeBps: etf.mintFeeBps,
    mintPaused: etf.mintPaused,
    finalized: etf.finalized,
    allowIssuerControlled: etf.allowIssuerControlled,
    safetyTier: classifySafetyTier(etf.allowIssuerControlled),
    componentCount: etf.componentCount,
    standards: {
      splCount,
      token2022Count,
      isMixed: splCount > 0 && token2022Count > 0,
    },
    proofOfReserve: {
      verified: etf.finalized && solvency.isSolvent,
      isSolvent: solvency.isSolvent,
      isExact: solvency.isExact,
      status,
    },
    slot,
    fetchedAt,
    components,
  };
}

export function toBasketSummary(detail: BasketDetailDto): BasketSummaryDto {
  const { components: _c, slot: _s, fetchedAt: _f, ...summary } = detail;
  return summary;
}

export function toBasketVerify(
  etf: EtfBasketAccount,
  solvency: EtfSolvencyReport,
  slot: number,
  verifiedAt: string = new Date().toISOString()
): BasketVerifyDto {
  const vaults = solvency.vaults.map((v, idx) =>
    formatComponentDetail(v, etf.components[idx].unitsPerShare, idx)
  );
  const status = classifyPorStatus(etf.finalized, solvency.isSolvent, solvency.isExact);
  return {
    basketAddress: etf.address.toBase58(),
    etfId: etf.etfId.toString(),
    symbol: etf.symbol,
    name: etf.name,
    shareMint: etf.etfMint.toBase58(),
    slot,
    verifiedAt,
    finalized: etf.finalized,
    allowIssuerControlled: etf.allowIssuerControlled,
    safetyTier: classifySafetyTier(etf.allowIssuerControlled),
    verified: etf.finalized && solvency.isSolvent,
    isSolvent: solvency.isSolvent,
    isExact: solvency.isExact,
    status,
    totalSharesRaw: etf.totalShares.toString(),
    totalSharesUi: rawSharesToUi(etf.totalShares),
    vaults,
  };
}

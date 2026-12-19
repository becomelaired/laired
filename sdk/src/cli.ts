#!/usr/bin/env node
import { Connection, PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { LairedClient, EtfSolvencyReport, ProtocolConfigAccount } from "./client";
import { ETF_SHARE_DECIMALS, deriveProtocolConfigPda } from "./pda";
import { rawToUiAmount, verifyBasketBacking } from "./math";

const DEFAULT_RPC_URL = "https://api.devnet.solana.com";
const DEFAULT_PROGRAM_ID = "2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg";

interface CliOptions {
  rpcUrl: string;
  programId: string;
  json: boolean;
  help: boolean;
}

interface JsonVaultAudit {
  mint: string;
  vault: string;
  tokenProgram: string;
  tokenStandard: "SPL" | "Token-2022";
  decimals: number;
  unitsPerShareRaw: string;
  balanceRaw: string;
  balanceUi: string;
  requiredBalanceRaw: string;
  requiredBalanceUi: string;
  backingRatioBps: number;
  isExact: boolean;
  isSolvent: boolean;
}

interface JsonEtfAudit {
  etfId: string;
  address: string;
  name: string;
  symbol: string;
  etfMint: string;
  creator: string;
  finalized: boolean;
  mintPaused: boolean;
  mintFeeBps: number;
  totalSharesRaw: string;
  totalSharesUi: string;
  componentCount: number;
  isSolvent: boolean;
  isExact: boolean;
  status: "BACKED_1_TO_1_EXACT" | "BACKED_SURPLUS" | "SHORTFALL" | "UNFINALIZED";
  vaults: JsonVaultAudit[];
}

interface JsonProofOfReserveReport {
  timestamp: string;
  rpcUrl: string;
  slot: number;
  programId: string;
  protocolConfigPda: string;
  protocolConfig: {
    authority: string;
    treasury: string;
    maxMintFeeBps: number;
    globalMintPaused: boolean;
    etfCount: string;
  };
  summary: {
    totalEtfsDiscovered: number;
    finalizedEtfs: number;
    unfinalizedEtfs: number;
    allFinalizedSolvent: boolean;
    allFinalizedExact: boolean;
    shortfallCount: number;
  };
  etfs: JsonEtfAudit[];
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    rpcUrl: DEFAULT_RPC_URL,
    programId: DEFAULT_PROGRAM_ID,
    json: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--rpc" || arg === "-r") {
      const val = argv[++i];
      if (!val) throw new Error("Missing value for --rpc");
      opts.rpcUrl = val;
    } else if (arg.startsWith("--rpc=")) {
      opts.rpcUrl = arg.slice("--rpc=".length);
    } else if (arg === "--program" || arg === "-p") {
      const val = argv[++i];
      if (!val) throw new Error("Missing value for --program");
      opts.programId = val;
    } else if (arg.startsWith("--program=")) {
      opts.programId = arg.slice("--program=".length);
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return opts;
}

function formatFixedDecimals(rawAmount: bigint, decimals: number): string {
  if (decimals === 0) return rawAmount.toString();
  const scale = 10n ** BigInt(decimals);
  const whole = rawAmount / scale;
  const frac = (rawAmount % scale).toString().padStart(decimals, "0");
  return `${whole}.${frac}`;
}

function computeBackingRatioBps(balance: bigint, required: bigint): number {
  if (required === 0n) return 10000;
  const bps = (balance * 10000n) / required;
  return bps > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(bps);
}

function printHelp(): void {
  console.log(`laired-verify — Read-only Proof-of-Reserve Auditor for Laired On-Chain ETFs

Usage:
  laired-verify [options]

Options:
  --rpc <url>        Solana RPC endpoint (default: ${DEFAULT_RPC_URL})
  --program <id>     Laired program ID (default: ${DEFAULT_PROGRAM_ID})
  --json             Output machine-readable JSON report
  -h, --help         Show this help message

Exit codes:
  0  All finalized on-chain ETFs are 100% 1:1 backed across all custody vaults
  1  One or more finalized on-chain ETFs have a custody shortfall or RPC/audit error
`);
}

function renderTerminalReport(report: JsonProofOfReserveReport): void {
  const hr = "=".repeat(78);
  const sep = "-".repeat(78);
  console.log(hr);
  console.log(" LAIRED PROTOCOL — LIVE PROOF-OF-RESERVE AUDIT (READ-ONLY)");
  console.log(hr);
  console.log(` Timestamp : ${report.timestamp}`);
  console.log(` RPC       : ${report.rpcUrl}`);
  console.log(` Slot      : ${report.slot}`);
  console.log(` Program   : ${report.programId}`);
  console.log(sep);
  console.log(" PROTOCOL CONFIG");
  console.log(`   Config PDA         : ${report.protocolConfigPda}`);
  console.log(`   Authority          : ${report.protocolConfig.authority}`);
  console.log(`   Treasury           : ${report.protocolConfig.treasury}`);
  console.log(`   Max Mint Fee       : ${report.protocolConfig.maxMintFeeBps} bps (${(report.protocolConfig.maxMintFeeBps / 100).toFixed(2)}%)`);
  console.log(`   Global Mint Paused : ${report.protocolConfig.globalMintPaused ? "YES (redemptions remain unrestricted)" : "NO"}`);
  console.log(`   Registered ETFs    : ${report.protocolConfig.etfCount}`);
  console.log(sep);

  if (report.etfs.length === 0) {
    console.log(" ON-CHAIN ETFs: none discovered");
  } else {
    console.log(` ON-CHAIN ETFs DISCOVERED: ${report.etfs.length}`);
    for (const etf of report.etfs) {
      const badge =
        etf.status === "BACKED_1_TO_1_EXACT"
          ? "[PASS] 100% 1:1 BACKED (EXACT)"
          : etf.status === "BACKED_SURPLUS"
          ? "[PASS] >=100% BACKED (SURPLUS)"
          : etf.status === "UNFINALIZED"
          ? "[INFO] UNFINALIZED"
          : "[FAIL] COLLATERAL SHORTFALL";
      console.log("");
      console.log(` ETF #${etf.etfId} — ${etf.symbol} (${etf.name})  ${badge}`);
      console.log(`   ETF PDA      : ${etf.address}`);
      console.log(`   Share Mint   : ${etf.etfMint}`);
      console.log(`   Live Shares  : ${etf.totalSharesUi} (${etf.totalSharesRaw} raw)`);
      console.log(`   Mint Fee     : ${etf.mintFeeBps} bps | Finalized: ${etf.finalized} | Mint Paused: ${etf.mintPaused}`);
      console.log(`   Custody Vaults (${etf.vaults.length}):`);
      for (let i = 0; i < etf.vaults.length; i++) {
        const v = etf.vaults[i];
        const vStatus = v.isExact ? "EXACT 1:1" : v.isSolvent ? "SURPLUS" : "SHORTFALL";
        console.log(`     [${i + 1}] Mint  : ${v.mint} [${v.tokenStandard}] (decimals=${v.decimals}, units/share=${v.unitsPerShareRaw})`);
        console.log(`         Vault : ${v.vault}`);
        console.log(`         Bal   : ${v.balanceUi} (${v.balanceRaw} raw) / Required: ${v.requiredBalanceUi} (${v.requiredBalanceRaw} raw) -> ${vStatus} (${(v.backingRatioBps / 100).toFixed(2)}%)`);
      }
    }
  }

  console.log("");
  console.log(sep);
  const verdict = report.summary.allFinalizedSolvent
    ? report.summary.allFinalizedExact
      ? "VERDICT: PASS — All finalized on-chain ETFs are 100% 1:1 backed (EXACT)."
      : "VERDICT: PASS — All finalized on-chain ETFs are >=100% backed (SOLVENT)."
    : `VERDICT: FAIL — ${report.summary.shortfallCount} finalized on-chain ETF(s) have a custody shortfall.`;
  console.log(` ${verdict}`);
  console.log(hr);
}

export async function runProofOfReserveAudit(opts: CliOptions): Promise<{
  report: JsonProofOfReserveReport;
  exitCode: number;
}> {
  const programId = new PublicKey(opts.programId);
  const connection = new Connection(opts.rpcUrl, "confirmed");
  const client = LairedClient.readOnly(connection, programId);

  const [slot, config, etfs] = await Promise.all([
    connection.getSlot("confirmed"),
    client.fetchProtocolConfig(),
    client.fetchAllEtfs(),
  ]);

  const [protocolConfigPda] = deriveProtocolConfigPda(programId);

  const auditedEtfs: JsonEtfAudit[] = [];
  let finalizedCount = 0;
  let unfinalizedCount = 0;
  let shortfallCount = 0;
  let allFinalizedSolvent = true;
  let allFinalizedExact = true;

  for (const etf of etfs) {
    let solvencyReport: EtfSolvencyReport | null = null;
    if (etf.components.length > 0) {
      solvencyReport = await client.fetchVaultBalances(etf);
    }

    const vaults: JsonVaultAudit[] = solvencyReport
      ? solvencyReport.vaults.map((v, idx) => ({
          mint: v.mint.toBase58(),
          vault: v.vault.toBase58(),
          tokenProgram: v.tokenProgram.toBase58(),
          tokenStandard: v.tokenProgram.equals(TOKEN_2022_PROGRAM_ID)
            ? ("Token-2022" as const)
            : ("SPL" as const),
          decimals: v.decimals,
          unitsPerShareRaw: etf.components[idx].unitsPerShare.toString(),
          balanceRaw: v.balance.toString(),
          balanceUi: rawToUiAmount(v.balance, v.decimals),
          requiredBalanceRaw: v.requiredBalance.toString(),
          requiredBalanceUi: rawToUiAmount(v.requiredBalance, v.decimals),
          backingRatioBps: computeBackingRatioBps(v.balance, v.requiredBalance),
          isExact: v.isExact,
          isSolvent: v.isSolvent,
        }))
      : [];

    const isSolvent = solvencyReport
      ? verifyBasketBacking(
          solvencyReport.vaults.map((v) => v.balance),
          etf.totalShares,
          etf.components.map((c) => c.unitsPerShare)
        )
      : etf.totalShares === 0n;
    const isExact = solvencyReport ? solvencyReport.isExact : etf.totalShares === 0n;

    let status: JsonEtfAudit["status"];
    if (!etf.finalized) {
      unfinalizedCount++;
      status = "UNFINALIZED";
    } else {
      finalizedCount++;
      if (!isSolvent) {
        shortfallCount++;
        allFinalizedSolvent = false;
        allFinalizedExact = false;
        status = "SHORTFALL";
      } else if (!isExact) {
        allFinalizedExact = false;
        status = "BACKED_SURPLUS";
      } else {
        status = "BACKED_1_TO_1_EXACT";
      }
    }

    auditedEtfs.push({
      etfId: etf.etfId.toString(),
      address: etf.address.toBase58(),
      name: etf.name,
      symbol: etf.symbol,
      etfMint: etf.etfMint.toBase58(),
      creator: etf.creator.toBase58(),
      finalized: etf.finalized,
      mintPaused: etf.mintPaused,
      mintFeeBps: etf.mintFeeBps,
      totalSharesRaw: etf.totalShares.toString(),
      totalSharesUi: formatFixedDecimals(etf.totalShares, ETF_SHARE_DECIMALS),
      componentCount: etf.componentCount,
      isSolvent,
      isExact,
      status,
      vaults,
    });
  }

  const report: JsonProofOfReserveReport = {
    timestamp: new Date().toISOString(),
    rpcUrl: opts.rpcUrl,
    slot,
    programId: programId.toBase58(),
    protocolConfigPda: protocolConfigPda.toBase58(),
    protocolConfig: {
      authority: config.authority.toBase58(),
      treasury: config.treasury.toBase58(),
      maxMintFeeBps: config.maxMintFeeBps,
      globalMintPaused: config.globalMintPaused,
      etfCount: config.etfCount.toString(),
    },
    summary: {
      totalEtfsDiscovered: etfs.length,
      finalizedEtfs: finalizedCount,
      unfinalizedEtfs: unfinalizedCount,
      allFinalizedSolvent,
      allFinalizedExact,
      shortfallCount,
    },
    etfs: auditedEtfs,
  };

  return {
    report,
    exitCode: allFinalizedSolvent ? 0 : 1,
  };
}

async function main(): Promise<void> {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      printHelp();
      process.exit(0);
    }
    const { report, exitCode } = await runProofOfReserveAudit(opts);
    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      renderTerminalReport(report);
    }
    process.exit(exitCode);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`laired-verify error: ${message}`);
    process.exit(1);
  }
}

if (require.main === module) {
  void main();
}

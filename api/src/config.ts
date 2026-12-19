import path from "node:path";
import { existsSync } from "node:fs";
import { PublicKey } from "@solana/web3.js";
import { LAIRED_PROGRAM_ID } from "@laired/sdk";

export interface ApiConfig {
  host: string;
  port: number;
  rpcUrl: string;
  programId: PublicKey;
  cluster: string;
  cacheTtlMs: number;
  corsOrigin: string;
  proofsDir: string;
}

function resolveDefaultProofsDir(): string {
  const candidates = [
    path.resolve(process.cwd(), "../proofs"),
    path.resolve(process.cwd(), "proofs"),
    path.resolve(__dirname, "../../proofs"),
    path.resolve(__dirname, "../../../proofs"),
  ];
  for (const dir of candidates) {
    if (existsSync(path.join(dir, "Laired"))) {
      return dir;
    }
  }
  return candidates[0];
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
    return fallback;
  }
  return n;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const programIdStr = env.LAIRED_PROGRAM_ID?.trim() || LAIRED_PROGRAM_ID.toBase58();
  return {
    host: env.HOST?.trim() || "0.0.0.0",
    port: parsePositiveInt(env.PORT, 3001),
    rpcUrl: env.SOLANA_RPC_URL?.trim() || "https://api.devnet.solana.com",
    programId: new PublicKey(programIdStr),
    cluster: env.SOLANA_CLUSTER?.trim() || "devnet",
    cacheTtlMs: parsePositiveInt(env.CACHE_TTL_MS, 12_000),
    corsOrigin: env.CORS_ORIGIN?.trim() || "*",
    proofsDir: env.PROOFS_DIR?.trim() || resolveDefaultProofsDir(),
  };
}

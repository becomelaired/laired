import http, { IncomingMessage, Server, ServerResponse } from "node:http";
import { PublicKey } from "@solana/web3.js";
import {
  quoteMint,
  quoteRedeem,
  rawSharesToUi,
  uiSharesToRaw,
} from "@laired/sdk";

import { ApiConfig } from "./config";
import { TtlCache } from "./cache";
import { LeanProofsSummary, loadLeanProofs } from "./proofs";
import {
  BasketDetailDto,
  LairedDataSource,
  RpcLairedDataSource,
  toBasketDetail,
  toBasketSummary,
  toBasketVerify,
} from "./solana";

export interface AppDependencies {
  config: ApiConfig;
  dataSource?: LairedDataSource;
  proofs?: LeanProofsSummary;
  startedAtMs?: number;
}

class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
  }
}

const MAX_JSON_BODY_BYTES = 32 * 1024; // 32 KB

function setCorsHeaders(res: ServerResponse, origin: string): void {
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept");
  res.setHeader("Access-Control-Max-Age", "86400");
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown, origin: string): void {
  setCorsHeaders(res, origin);
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_JSON_BODY_BYTES) {
      throw new HttpError(413, "PAYLOAD_TOO_LARGE", "Request body exceeds 32 KB limit");
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    throw new HttpError(400, "INVALID_JSON", "Request body must be a JSON object");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "INVALID_JSON", "Malformed JSON request body");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "INVALID_JSON", "Request body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}

function parsePublicKey(raw: unknown, fieldName: string): PublicKey {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new HttpError(400, "INVALID_ADDRESS", `${fieldName} must be a non-empty base58 Solana address`);
  }
  try {
    return new PublicKey(raw.trim());
  } catch {
    throw new HttpError(400, "INVALID_ADDRESS", `Invalid Solana public key for ${fieldName}: ${raw}`);
  }
}

function parseRawShareAmount(body: Record<string, unknown>): bigint {
  const hasRaw = body.shareAmount !== undefined && body.shareAmount !== null;
  const hasUi = body.shareAmountUi !== undefined && body.shareAmountUi !== null;

  if (!hasRaw && !hasUi) {
    throw new HttpError(
      400,
      "INVALID_SHARE_AMOUNT",
      "Provide shareAmount (positive raw integer base units) or shareAmountUi (decimal share string)"
    );
  }

  if (hasRaw) {
    const val = body.shareAmount;
    if (typeof val === "number") {
      if (!Number.isSafeInteger(val) || val <= 0) {
        throw new HttpError(
          400,
          "INVALID_SHARE_AMOUNT",
          "shareAmount as number must be a positive safe integer (pass a base-10 string for larger u64 values)"
        );
      }
      return BigInt(val);
    }
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (!/^[0-9]+$/.test(trimmed)) {
        throw new HttpError(
          400,
          "INVALID_SHARE_AMOUNT",
          "shareAmount must be a positive base-10 integer string (e.g. \"1000000\")"
        );
      }
      const bi = BigInt(trimmed);
      if (bi <= 0n || bi > 0xffff_ffff_ffff_ffffn) {
        throw new HttpError(400, "INVALID_SHARE_AMOUNT", "shareAmount must be in range [1, 2^64 - 1]");
      }
      return bi;
    }
    throw new HttpError(400, "INVALID_SHARE_AMOUNT", "shareAmount must be a positive integer string or number");
  }

  try {
    const raw = uiSharesToRaw(String(body.shareAmountUi));
    if (raw <= 0n || raw > 0xffff_ffff_ffff_ffffn) {
      throw new RangeError("shareAmountUi out of u64 range");
    }
    return raw;
  } catch (err) {
    throw new HttpError(
      400,
      "INVALID_SHARE_AMOUNT",
      err instanceof Error ? err.message : "Invalid shareAmountUi"
    );
  }
}

export function createLairedServer(deps: AppDependencies): Server {
  const { config } = deps;
  const startedAtMs = deps.startedAtMs ?? Date.now();
  const dataSource: LairedDataSource =
    deps.dataSource ?? new RpcLairedDataSource(config.rpcUrl, config.programId);
  const cache = new TtlCache(config.cacheTtlMs);
  const proofsSummary = deps.proofs ?? loadLeanProofs(config.proofsDir);

  async function loadAllBasketDetails(): Promise<{ slot: number; fetchedAt: string; baskets: BasketDetailDto[] }> {
    return cache.getOrSet("all_baskets", async () => {
      const [slot, etfs] = await Promise.all([
        dataSource.getSlot(),
        dataSource.getAllEtfs(),
      ]);
      const fetchedAt = new Date().toISOString();
      const details = await Promise.all(
        etfs.map(async (etf) => {
          const solvency = await dataSource.getVaultBalances(etf);
          return toBasketDetail(etf, solvency, slot, fetchedAt);
        })
      );
      return { slot, fetchedAt, baskets: details };
    });
  }

  async function loadSingleBasketDetail(address: PublicKey, fresh = false): Promise<BasketDetailDto> {
    const key = `basket:${address.toBase58()}`;
    const loader = async () => {
      const [slot, etf] = await Promise.all([
        dataSource.getSlot(),
        dataSource.getEtfByAddress(address),
      ]);
      const solvency = await dataSource.getVaultBalances(etf);
      return toBasketDetail(etf, solvency, slot);
    };
    return fresh ? loader() : cache.getOrSet(key, loader);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const method = (req.method || "GET").toUpperCase();
      const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      const pathname = parsedUrl.pathname.replace(/\/+$/, "") || "/";

      if (method === "OPTIONS") {
        setCorsHeaders(res, config.corsOrigin);
        res.writeHead(204);
        res.end();
        return;
      }

      // GET /health
      if (method === "GET" && pathname === "/health") {
        let rpcReachable = false;
        let slot: number | null = null;
        let rpcError: string | null = null;
        try {
          slot = await cache.getOrSet("health_slot", () => dataSource.getSlot(), Math.min(config.cacheTtlMs, 5_000));
          rpcReachable = true;
        } catch (err) {
          rpcError = err instanceof Error ? err.message : String(err);
        }

        const payload = {
          status: rpcReachable ? "ok" : "degraded",
          service: "@laired/api",
          cluster: config.cluster,
          programId: config.programId.toBase58(),
          rpcUrl: config.rpcUrl,
          rpcReachable,
          slot,
          ...(rpcError ? { rpcError } : {}),
          uptimeSeconds: Math.floor((Date.now() - startedAtMs) / 1000),
          timestamp: new Date().toISOString(),
        };
        sendJson(res, rpcReachable ? 200 : 503, payload, config.corsOrigin);
        return;
      }

      // GET /api/proofs
      if (method === "GET" && pathname === "/api/proofs") {
        sendJson(res, 200, proofsSummary, config.corsOrigin);
        return;
      }

      // GET /api/stats
      if (method === "GET" && pathname === "/api/stats") {
        const [protocolConfig, snapshot] = await Promise.all([
          cache.getOrSet("protocol_config", () => dataSource.getProtocolConfig()),
          loadAllBasketDetails(),
        ]);

        const finalizedBaskets = snapshot.baskets.filter((b) => b.finalized);
        const verified1to1Baskets = finalizedBaskets.filter((b) => b.proofOfReserve.verified);
        const totalCirculatingSharesRaw = snapshot.baskets.reduce(
          (sum, b) => sum + BigInt(b.totalSharesRaw),
          0n
        );

        sendJson(
          res,
          200,
          {
            cluster: config.cluster,
            programId: config.programId.toBase58(),
            slot: snapshot.slot,
            fetchedAt: snapshot.fetchedAt,
            basketCount: snapshot.baskets.length,
            finalizedBaskets: finalizedBaskets.length,
            verified1to1Baskets: verified1to1Baskets.length,
            allFinalizedVerified1to1: finalizedBaskets.length === verified1to1Baskets.length,
            totalCirculatingSharesRaw: totalCirculatingSharesRaw.toString(),
            totalCirculatingSharesUi: rawSharesToUi(totalCirculatingSharesRaw),
            protocolConfig: {
              authority: protocolConfig.authority.toBase58(),
              treasury: protocolConfig.treasury.toBase58(),
              maxMintFeeBps: protocolConfig.maxMintFeeBps,
              globalMintPaused: protocolConfig.globalMintPaused,
              etfCount: protocolConfig.etfCount.toString(),
            },
            proofs: {
              available: proofsSummary.available,
              moduleCount: proofsSummary.moduleCount,
              theoremCount: proofsSummary.theoremCount,
              sorryCount: proofsSummary.sorryCount,
              admitCount: proofsSummary.admitCount,
              axiomCount: proofsSummary.axiomCount,
              zeroSorryVerified: proofsSummary.zeroSorryVerified,
            },
          },
          config.corsOrigin
        );
        return;
      }

      // GET /api/baskets
      if (method === "GET" && pathname === "/api/baskets") {
        const snapshot = await loadAllBasketDetails();
        sendJson(
          res,
          200,
          {
            cluster: config.cluster,
            programId: config.programId.toBase58(),
            slot: snapshot.slot,
            fetchedAt: snapshot.fetchedAt,
            count: snapshot.baskets.length,
            baskets: snapshot.baskets.map(toBasketSummary),
          },
          config.corsOrigin
        );
        return;
      }

      // GET /api/baskets/:address/verify
      const verifyMatch = pathname.match(/^\/api\/baskets\/([^/]+)\/verify$/);
      if (method === "GET" && verifyMatch) {
        const address = parsePublicKey(decodeURIComponent(verifyMatch[1]), "address");
        let etf;
        try {
          etf = await dataSource.getEtfByAddress(address);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes("not found")) {
            throw new HttpError(404, "BASKET_NOT_FOUND", msg);
          }
          throw err;
        }
        const [slot, solvency] = await Promise.all([
          dataSource.getSlot(),
          dataSource.getVaultBalances(etf),
        ]);
        const report = toBasketVerify(etf, solvency, slot);
        sendJson(res, 200, report, config.corsOrigin);
        return;
      }

      // GET /api/baskets/:address
      const basketMatch = pathname.match(/^\/api\/baskets\/([^/]+)$/);
      if (method === "GET" && basketMatch) {
        const address = parsePublicKey(decodeURIComponent(basketMatch[1]), "address");
        const fresh = parsedUrl.searchParams.get("fresh") === "true";
        let detail: BasketDetailDto;
        try {
          detail = await loadSingleBasketDetail(address, fresh);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes("not found")) {
            throw new HttpError(404, "BASKET_NOT_FOUND", msg);
          }
          throw err;
        }
        sendJson(res, 200, detail, config.corsOrigin);
        return;
      }

      // POST /api/quote/mint
      if (method === "POST" && pathname === "/api/quote/mint") {
        const body = await readJsonBody(req);
        const basketAddress = parsePublicKey(body.basketAddress, "basketAddress");
        const shareAmount = parseRawShareAmount(body);

        let etf;
        try {
          etf = await cache.getOrSet(`etf_raw:${basketAddress.toBase58()}`, () =>
            dataSource.getEtfByAddress(basketAddress)
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes("not found")) {
            throw new HttpError(404, "BASKET_NOT_FOUND", msg);
          }
          throw err;
        }

        let quote;
        try {
          quote = quoteMint(shareAmount, etf.mintFeeBps, etf.components);
        } catch (err) {
          throw new HttpError(
            400,
            "QUOTE_ERROR",
            err instanceof Error ? err.message : "Failed to compute mint quote"
          );
        }

        sendJson(
          res,
          200,
          {
            basketAddress: etf.address.toBase58(),
            etfId: etf.etfId.toString(),
            symbol: etf.symbol,
            finalized: etf.finalized,
            mintPaused: etf.mintPaused,
            mintFeeBps: quote.mintFeeBps,
            totalSharesRaw: quote.totalShares.toString(),
            totalSharesUi: rawSharesToUi(quote.totalShares),
            userSharesRaw: quote.userShares.toString(),
            userSharesUi: rawSharesToUi(quote.userShares),
            feeSharesRaw: quote.feeShares.toString(),
            feeSharesUi: rawSharesToUi(quote.feeShares),
            requiredDeposits: quote.requiredDeposits.map((d, index) => ({
              index,
              mint: d.mint.toBase58(),
              vault: d.vault.toBase58(),
              decimals: d.decimals,
              unitsPerShare: etf.components[index].unitsPerShare.toString(),
              rawAmount: d.rawAmount.toString(),
              uiAmount: d.uiAmount,
            })),
          },
          config.corsOrigin
        );
        return;
      }

      // POST /api/quote/redeem
      if (method === "POST" && pathname === "/api/quote/redeem") {
        const body = await readJsonBody(req);
        const basketAddress = parsePublicKey(body.basketAddress, "basketAddress");
        const shareAmount = parseRawShareAmount(body);

        let etf;
        try {
          etf = await cache.getOrSet(`etf_raw:${basketAddress.toBase58()}`, () =>
            dataSource.getEtfByAddress(basketAddress)
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes("not found")) {
            throw new HttpError(404, "BASKET_NOT_FOUND", msg);
          }
          throw err;
        }

        let quote;
        try {
          quote = quoteRedeem(shareAmount, etf.components);
        } catch (err) {
          throw new HttpError(
            400,
            "QUOTE_ERROR",
            err instanceof Error ? err.message : "Failed to compute redeem quote"
          );
        }

        sendJson(
          res,
          200,
          {
            basketAddress: etf.address.toBase58(),
            etfId: etf.etfId.toString(),
            symbol: etf.symbol,
            finalized: etf.finalized,
            redeemFeeBps: 0,
            sharesBurnedRaw: quote.sharesBurned.toString(),
            sharesBurnedUi: rawSharesToUi(quote.sharesBurned),
            returnedComponents: quote.returnedComponents.map((c, index) => ({
              index,
              mint: c.mint.toBase58(),
              vault: c.vault.toBase58(),
              decimals: c.decimals,
              unitsPerShare: etf.components[index].unitsPerShare.toString(),
              rawAmount: c.rawAmount.toString(),
              uiAmount: c.uiAmount,
            })),
          },
          config.corsOrigin
        );
        return;
      }

      throw new HttpError(404, "NOT_FOUND", `No route for ${method} ${pathname}`);
    } catch (err) {
      if (err instanceof HttpError) {
        sendJson(
          res,
          err.statusCode,
          {
            error: {
              code: err.code,
              message: err.message,
            },
          },
          config.corsOrigin
        );
        return;
      }
      const message = err instanceof Error ? err.message : "Internal server error";
      sendJson(
        res,
        500,
        {
          error: {
            code: "INTERNAL_ERROR",
            message,
          },
        },
        config.corsOrigin
      );
    }
  });

  return server;
}

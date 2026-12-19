# @laired/api

Audit-grade TypeScript REST API for **Laired** — permissionless 1:1 backed on-chain ETFs on Solana.

Zero mock data: every endpoint reads live on-chain state through `@laired/sdk` + Solana RPC, and parses real Lean 4 formal proofs directly from `../proofs/`.

## Quick Start

```bash
# Build @laired/sdk first (if not already built)
cd ../sdk && npm install && npm run build

# Install & run @laired/api
cd ../api
npm install
npm run build
npm start
```

Server listens on `http://localhost:3001` by default.

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3001` | HTTP listen port |
| `HOST` | `0.0.0.0` | HTTP bind address |
| `SOLANA_RPC_URL` | `https://api.devnet.solana.com` | Solana JSON-RPC endpoint |
| `LAIRED_PROGRAM_ID` | `2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg` | Laired Anchor program ID |
| `SOLANA_CLUSTER` | `devnet` | Cluster label returned in responses |
| `CACHE_TTL_MS` | `12000` | In-memory TTL cache (ms) with in-flight request deduplication |
| `CORS_ORIGIN` | `*` | `Access-Control-Allow-Origin` header value |
| `PROOFS_DIR` | `../proofs` | Path to Lean 4 `proofs/` directory |

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Service health, cluster, program ID, live RPC reachability, current slot, uptime |
| `GET` | `/api/stats` | Live on-chain basket counts, finalized & verified 1:1 counts, protocol config, Lean 4 theorem count |
| `GET` | `/api/baskets` | All live `EtfBasket` accounts decoded via `@laired/sdk` with SPL/Token-2022 breakdown and 1:1 PoR status |
| `GET` | `/api/baskets/:address` | Full basket detail including every component mint, vault, standard (`SPL` / `Token-2022`), live balance, required backing, and exact surplus |
| `GET` | `/api/baskets/:address/verify` | Fresh live 1:1 Proof-of-Reserve verification on-chain (slot, `verified`, per-vault breakdown) |
| `POST` | `/api/quote/mint` | Exact integer base-unit deposit amounts + mint fee split via `@laired/sdk` `quoteMint` |
| `POST` | `/api/quote/redeem` | Exact integer base-unit returned component amounts (0% fee) via `@laired/sdk` `quoteRedeem` |
| `GET` | `/api/proofs` | Real Lean 4 proof modules from `proofs/Laired/` with theorem names and zero-sorry audit |

### Quote Example

```bash
curl -s -X POST http://localhost:3001/api/quote/mint \
  -H 'content-type: application/json' \
  -d '{"basketAddress":"61DHT3fif1ymViXhUBe6A6bMGWaokaRz6GQrySvD7dwc","shareAmount":"1000000"}' | jq
```

## Scripts

```bash
npm run dev        # Hot-reload dev server via tsx
npm run typecheck  # Strict TypeScript check
npm run build      # Compile to dist/
npm test           # Run automated unit + live Devnet smoke tests
```

## Docker & Render

Build from the repository root:

```bash
docker build -f api/Dockerfile -t laired-api .
docker run -p 3001:3001 laired-api
```

Or deploy 1-click on Render using `api/render.yaml`.

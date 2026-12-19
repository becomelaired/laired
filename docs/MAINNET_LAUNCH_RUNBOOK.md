# Laired Protocol — Mainnet Launch Runbook

Actionable production launch playbook for deploying the Laired 1:1 on-chain ETF protocol, `@laired/api`, and `@laired/web` to Solana Mainnet (`becomelaired.com`).

## 0. Pre-Launch Checklist

1. **Full reproducible verification suite passes (7/7):**
   ```bash
   ./scripts/verify-all.sh
   cd web && npm run test:e2e
   ```
2. **Run live Mainnet preflight check:**
   ```bash
   MAINNET_RPC_URL="https://mainnet.helius-rpc.com/?api-key=<KEY>" node scripts/mainnet-preflight.mjs
   ```
   Confirm `$LAIRED` mainnet mint (`F5eDhfbodUyMS4UCfmnpjNQwte3sPLzZH5XXpwGnXX4e`) reports:
   - Program: `Token-2022`
   - Decimals: `6`
   - Current Supply: `1,000,000,000`
   - Mint Authority: `null (REVOKED) [PASS]`
   - Freeze Authority: `null (REVOKED) [PASS]`
3. **Fund an isolated Mainnet deployer keypair** with ~4.0 SOL (rent-exempt program buffer + deploy fees) and keep it strictly isolated from all other projects.
4. **Provision a dedicated Helius Mainnet RPC endpoint** for deploy, `@laired/api`, and `@laired/web`.

---

## 1. Mainnet Program Deploy & Protocol Initialization

### 1.1 Dry-Run Verification
```bash
MAINNET_RPC_URL="https://mainnet.helius-rpc.com/?api-key=<KEY>" \
DEPLOYER_KEYPAIR="./.keys/mainnet-deployer.json" \
./scripts/deploy-mainnet.sh
```
Confirm the printed SBF binary SHA-256, `verify-all.sh` pass, `mainnet-preflight.mjs` pass, program ID, and deployer SOL balance.

### 1.2 Live Mainnet Deploy
```bash
SKIP_VERIFY=1 \
MAINNET_RPC_URL="https://mainnet.helius-rpc.com/?api-key=<KEY>" \
DEPLOYER_KEYPAIR="./.keys/mainnet-deployer.json" \
./scripts/deploy-mainnet.sh --confirm-mainnet
```

### 1.3 Verify Deployed Program
```bash
solana program show <MAINNET_PROGRAM_ID> --url "$MAINNET_RPC_URL"
```

### 1.4 Initialize Protocol Config
Call `initialize_protocol` via `@laired/sdk` setting:
- `authority`: Squads multisig / governance authority
- `treasury`: Protocol fee treasury address
- `max_mint_fee_bps`: `<= 100` (hard-capped at 1.00% on-chain; redeem fee is permanently 0 bps)

### 1.5 Optional Immutability Lock (Irreversible)
Once initial Mainnet baskets are verified and audited, lock the program permanently by revoking upgrade authority:
```bash
solana program set-upgrade-authority <MAINNET_PROGRAM_ID> \
  --final \
  --keypair ./.keys/mainnet-deployer.json \
  --url "$MAINNET_RPC_URL"
```

---

## 2. Live Mainnet Token Compatibility Matrix

Audited live on Solana Mainnet at slot `483331566` via `node scripts/mainnet-preflight.mjs` against `programs/laired/src/token2022.rs`:

| Symbol | Program | Decimals | Detected Extensions | Laired Custody Status |
| --- | --- | --- | --- | --- |
| `USDC` | SPL | 6 | none | **SUPPORTED** |
| `USDT` | SPL | 6 | none | **SUPPORTED** |
| `WSOL` | SPL | 9 | none | **SUPPORTED** |
| `cbBTC` | SPL | 8 | none | **SUPPORTED** |
| `WETH` | SPL | 8 | none | **SUPPORTED** |
| `WBTC` | SPL | 8 | none | **SUPPORTED** |
| `LINK` | SPL | 8 | none | **SUPPORTED** |
| `JLP` | SPL | 6 | none | **SUPPORTED** |
| `XAUt0` | SPL | 6 | none | **SUPPORTED** |
| `PAXG` | Token-2022 | 6 | `MintCloseAuthority`, `PermanentDelegate`, `TransferFeeConfig`, `ConfidentialTransferMint`, `ConfidentialTransferFeeConfig`, `TransferHook` | **BLOCKED** (`PermanentDelegate`, `TransferFeeConfig`, `ConfidentialTransferMint`, `ConfidentialTransferFeeConfig`, `TransferHook`) |
| `NVDAx` | Token-2022 | 8 | `MetadataPointer`, `PermanentDelegate`, `DefaultAccountState(Initialized)`, `Pausable`, `ConfidentialTransferMint`, `TransferHook`, `TokenMetadata`, `ScaledUiAmount` | **BLOCKED** (`PermanentDelegate`, `Pausable`, `ConfidentialTransferMint`, `TransferHook`) |
| `TSLAx` | Token-2022 | 8 | same as `NVDAx` | **BLOCKED** (`PermanentDelegate`, `Pausable`, `ConfidentialTransferMint`, `TransferHook`) |
| `SPYx` | Token-2022 | 8 | same as `NVDAx` | **BLOCKED** (`PermanentDelegate`, `Pausable`, `ConfidentialTransferMint`, `TransferHook`) |
| `QQQx` | Token-2022 | 8 | same as `NVDAx` | **BLOCKED** (`PermanentDelegate`, `Pausable`, `ConfidentialTransferMint`, `TransferHook`) |
| `COINx` | Token-2022 | 8 | same as `NVDAx` | **BLOCKED** (`PermanentDelegate`, `Pausable`, `ConfidentialTransferMint`, `TransferHook`) |
| `AAPLx` | Token-2022 | 8 | same as `NVDAx` | **BLOCKED** (`PermanentDelegate`, `Pausable`, `ConfidentialTransferMint`, `TransferHook`) |
| `MSTRx` | Token-2022 | 8 | same as `NVDAx` | **BLOCKED** (`PermanentDelegate`, `Pausable`, `ConfidentialTransferMint`, `TransferHook`) |

**Summary:** 17 real Mainnet assets audited — **9 SUPPORTED**, **8 BLOCKED**.

**Why regulated Token-2022 RWAs are blocked by default:**
Laired's formally verified 1:1 custody invariant (`vault_balance[i] == total_shares * units_per_share[i]`, proved in `proofs/Laired/Token2022Safety.lean`) forbids any extension that can skim transfers (`TransferFeeConfig`), seize/burn tokens from a custody PDA (`PermanentDelegate`), halt unconditional redemptions (`Pausable`), or execute arbitrary CPIs during redemption (`TransferHook`). Safe Token-2022 mints using only metadata, grouping, `ScaledUiAmount`, `InterestBearingConfig`, `MintCloseAuthority`, or non-frozen `DefaultAccountState` are natively supported alongside all classic SPL tokens.

---

## 3. Deploying `@laired/api` to Render

`api/render.yaml` defines the Docker web service (`api/Dockerfile`, health check `/health`).

1. Connect `becomelaired/laired` in Render using Blueprint `api/render.yaml`.
2. Override the production environment variables in Render Dashboard:

| Variable | Production Value |
| --- | --- |
| `PORT` | `3001` |
| `SOLANA_CLUSTER` | `mainnet-beta` |
| `SOLANA_RPC_URL` | `https://mainnet.helius-rpc.com/?api-key=<KEY>` |
| `LAIRED_PROGRAM_ID` | `<MAINNET_PROGRAM_ID>` |
| `CACHE_TTL_MS` | `12000` |
| `CORS_ORIGIN` | `https://becomelaired.com` |

3. Verify live API endpoints after deploy:
   ```bash
   curl -sS https://<api-host>/health
   curl -sS https://<api-host>/v1/baskets
   ```

---

## 4. Deploying `@laired/web` to `becomelaired.com`

`@laired/web` is a static Vite + React + Tailwind v4 SPA (`web/dist`, build command `npm run build`, publish directory `dist`).

Configure these build-time environment variables on Netlify or Vercel for `becomelaired.com`:

| Variable | Production Value |
| --- | --- |
| `VITE_CLUSTER` | `mainnet-beta` |
| `VITE_RPC_URL` | `https://mainnet.helius-rpc.com/?api-key=<KEY>` |
| `VITE_PROGRAM_ID` | `<MAINNET_PROGRAM_ID>` |
| `VITE_API_URL` | `https://<api-host>` |

---

## 5. Post-Launch Verification

1. **On-chain Proof-of-Reserve CLI:**
   ```bash
   node sdk/dist/cli.js --rpc "$MAINNET_RPC_URL" --program-id <MAINNET_PROGRAM_ID>
   ```
   Must exit `0` with `BACKED_1_TO_1_EXACT` across every finalized basket.
2. **Frontend E2E check:**
   Open `https://becomelaired.com`, confirm live slot updates, 100% 1:1 PoR badges, exact mixed-decimal UI + raw vault numbers, and zero console errors.

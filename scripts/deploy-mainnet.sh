#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$HOME/.elan/bin:$PATH"

# Laired Protocol — Safe Solana Mainnet Deployment Script
#
# Dry-run by default! Will NOT spend Mainnet SOL unless invoked with:
#   ./scripts/deploy-mainnet.sh --confirm-mainnet
#
# Environment overrides:
#   MAINNET_RPC_URL      Solana Mainnet RPC URL (default: https://api.mainnet-beta.solana.com)
#   DEPLOYER_KEYPAIR     Path to funded Mainnet deployer keypair (required for live deploy)
#   PROGRAM_KEYPAIR      Path to program keypair (default: target/deploy/laired-keypair.json)
#   SKIP_VERIFY=1        Skip running ./scripts/verify-all.sh if you just ran it

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SO_PATH="${ROOT_DIR}/target/deploy/laired.so"
PROGRAM_KEYPAIR="${PROGRAM_KEYPAIR:-${ROOT_DIR}/target/deploy/laired-keypair.json}"
DEPLOYER_KEYPAIR="${DEPLOYER_KEYPAIR:-${ROOT_DIR}/.keys/mainnet-deployer.json}"
RPC_URL="${MAINNET_RPC_URL:-https://api.mainnet-beta.solana.com}"
CONFIRM_MAINNET=0

for arg in "$@"; do
  case "$arg" in
    --confirm-mainnet)
      CONFIRM_MAINNET=1
      ;;
    -h|--help)
      echo "Usage: $0 [--confirm-mainnet]"
      echo "  Dry-run by default. Pass --confirm-mainnet to execute live Mainnet deployment."
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      exit 1
      ;;
  esac
done

echo "============================================================"
echo " Laired Protocol — Solana Mainnet Deployment"
echo " Mode: $([[ ${CONFIRM_MAINNET} -eq 1 ]] && echo 'LIVE MAINNET DEPLOY' || echo 'DRY RUN (no SOL spent)')"
echo "============================================================"

# 1. Verify SBF binary + SHA-256
if [[ ! -f "${SO_PATH}" ]]; then
  echo "ERROR: Missing ${SO_PATH}. Build first with: cargo build-sbf --arch v3" >&2
  exit 1
fi

SO_SHA256="$(sha256sum "${SO_PATH}" | awk '{print $1}')"
SO_SIZE="$(stat -c%s "${SO_PATH}" 2>/dev/null || stat -f%z "${SO_PATH}")"
echo ""
echo "[1/5] SBF Binary Check"
echo "  Path:    ${SO_PATH}"
echo "  Size:    ${SO_SIZE} bytes"
echo "  SHA-256: ${SO_SHA256}"

# 2. Full verification suite
echo ""
echo "[2/5] Verification Suite"
if [[ "${SKIP_VERIFY:-0}" == "1" ]]; then
  echo "  SKIP_VERIFY=1 set — skipping ./scripts/verify-all.sh"
else
  (cd "${ROOT_DIR}" && ./scripts/verify-all.sh)
fi

# 3. Live Mainnet preflight check ($LAIRED mint + candidate asset policy)
echo ""
echo "[3/5] Live Mainnet Preflight Audit"
MAINNET_RPC_URL="${RPC_URL}" node "${ROOT_DIR}/scripts/mainnet-preflight.mjs"

# 4. Keypair & Deployer Balance Check
echo ""
echo "[4/5] Keypair & Balance Check"
if [[ ! -f "${PROGRAM_KEYPAIR}" ]]; then
  echo "  Program keypair: MISSING (${PROGRAM_KEYPAIR})"
  if [[ ${CONFIRM_MAINNET} -eq 1 ]]; then
    echo "ERROR: Program keypair required for --confirm-mainnet." >&2
    exit 1
  fi
else
  PROGRAM_ID="$(solana-keygen pubkey "${PROGRAM_KEYPAIR}")"
  echo "  Program ID:      ${PROGRAM_ID}"
fi

if [[ ! -f "${DEPLOYER_KEYPAIR}" ]]; then
  echo "  Deployer keypair: MISSING (${DEPLOYER_KEYPAIR})"
  if [[ ${CONFIRM_MAINNET} -eq 1 ]]; then
    echo "ERROR: Set DEPLOYER_KEYPAIR to a funded Mainnet keypair before passing --confirm-mainnet." >&2
    exit 1
  fi
else
  DEPLOYER_PUBKEY="$(solana-keygen pubkey "${DEPLOYER_KEYPAIR}")"
  echo "  Deployer Pubkey: ${DEPLOYER_PUBKEY}"
  solana balance "${DEPLOYER_PUBKEY}" --url "${RPC_URL}" || true
fi

# 5. Execute or halt at dry-run guard
echo ""
echo "[5/5] Deployment Action"
if [[ ${CONFIRM_MAINNET} -ne 1 ]]; then
  echo "  DRY RUN COMPLETE — no Mainnet transaction submitted."
  echo "  To deploy live to Solana Mainnet:"
  echo "    MAINNET_RPC_URL=<helius-mainnet-rpc> DEPLOYER_KEYPAIR=<path> ./scripts/deploy-mainnet.sh --confirm-mainnet"
  exit 0
fi

echo "  Deploying ${PROGRAM_ID} to Solana Mainnet (${RPC_URL})..."
solana program deploy "${SO_PATH}" \
  --program-id "${PROGRAM_KEYPAIR}" \
  --keypair "${DEPLOYER_KEYPAIR}" \
  --url "${RPC_URL}" \
  --commitment confirmed

echo ""
echo "============================================================"
echo " Mainnet Deployment Complete"
echo "============================================================"
echo "  Program ID:  ${PROGRAM_ID}"
echo "  Binary SHA:  ${SO_SHA256}"
echo "  Explorer:    https://explorer.solana.com/address/${PROGRAM_ID}"
echo ""
echo "Next steps (see docs/MAINNET_LAUNCH_RUNBOOK.md):"
echo "  1. Verify deployed binary: solana program show ${PROGRAM_ID} --url ${RPC_URL}"
echo "  2. Call initialize_protocol with multisig authority & treasury"
echo "  3. Run PoR audit: node sdk/dist/cli.js --rpc ${RPC_URL} --program-id ${PROGRAM_ID}"
echo "  4. Optional immutability lock (IRREVERSIBLE):"
echo "     solana program set-upgrade-authority ${PROGRAM_ID} --final --keypair ${DEPLOYER_KEYPAIR} --url ${RPC_URL}"

#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PROGRAM_ID="2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg"
SO_PATH="${ROOT_DIR}/target/deploy/laired.so"
LEDGER_DIR="$(mktemp -d /tmp/laired-test-ledger-XXXXXX)"
RPC_PORT="${LAIRED_TEST_RPC_PORT:-18899}"
FAUCET_PORT="${LAIRED_TEST_FAUCET_PORT:-19900}"

if [[ ! -f "${SO_PATH}" ]]; then
  echo "Missing ${SO_PATH}. Build the SBF program first." >&2
  exit 1
fi

cleanup() {
  if [[ -n "${VALIDATOR_PID:-}" ]]; then
    kill "${VALIDATOR_PID}" 2>/dev/null || true
    wait "${VALIDATOR_PID}" 2>/dev/null || true
  fi
  rm -rf "${LEDGER_DIR}"
}
trap cleanup EXIT

solana-test-validator \
  --reset \
  --quiet \
  --ledger "${LEDGER_DIR}" \
  --rpc-port "${RPC_PORT}" \
  --faucet-port "${FAUCET_PORT}" \
  --bpf-program "${PROGRAM_ID}" "${SO_PATH}" \
  > "${LEDGER_DIR}/validator.log" 2>&1 &
VALIDATOR_PID=$!

# Wait for RPC to become ready
for i in $(seq 1 60); do
  if curl -s -X POST "http://127.0.0.1:${RPC_PORT}" \
    -H "Content-Type: application/json" \
    -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' | grep -q '"ok"'; then
    break
  fi
  sleep 0.5
done

NODE_PATH="${ROOT_DIR}/sdk/node_modules" \
LAIRED_RPC_URL="http://127.0.0.1:${RPC_PORT}" \
node --test "${ROOT_DIR}/tests/laired.e2e.test.mjs"

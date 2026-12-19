#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PROGRAM_ID="2Njr9R9SPE3EJrVMUD8RDy23Gm3P6LBFyoCxUWRmwRSg"
SO_PATH="${ROOT_DIR}/target/deploy/laired.so"
RPC_PORT="${LAIRED_TEST_RPC_PORT:-18899}"
FAUCET_PORT="${LAIRED_TEST_FAUCET_PORT:-19900}"

if [[ ! -f "${SO_PATH}" ]]; then
  echo "Missing ${SO_PATH}. Build the SBF program first." >&2
  exit 1
fi

VALIDATOR_PID=""
LEDGER_DIR=""

stop_validator() {
  if [[ -n "${VALIDATOR_PID}" ]]; then
    kill "${VALIDATOR_PID}" 2>/dev/null || true
    wait "${VALIDATOR_PID}" 2>/dev/null || true
    VALIDATOR_PID=""
  fi
  if [[ -n "${LEDGER_DIR}" && -d "${LEDGER_DIR}" ]]; then
    rm -rf "${LEDGER_DIR}"
    LEDGER_DIR=""
  fi
}
trap stop_validator EXIT

run_suite() {
  local test_file="$1"
  stop_validator
  LEDGER_DIR="$(mktemp -d /tmp/laired-test-ledger-XXXXXX)"

  solana-test-validator \
    --reset \
    --quiet \
    --ledger "${LEDGER_DIR}" \
    --rpc-port "${RPC_PORT}" \
    --faucet-port "${FAUCET_PORT}" \
    --bpf-program "${PROGRAM_ID}" "${SO_PATH}" \
    > "${LEDGER_DIR}/validator.log" 2>&1 &
  VALIDATOR_PID=$!

  local ready=0
  for i in $(seq 1 60); do
    if curl -s -X POST "http://127.0.0.1:${RPC_PORT}" \
      -H "Content-Type: application/json" \
      -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' | grep -q '"ok"'; then
      ready=1
      break
    fi
    sleep 0.5
  done
  if [[ "${ready}" -ne 1 ]]; then
    echo "solana-test-validator failed to start:" >&2
    cat "${LEDGER_DIR}/validator.log" >&2 || true
    exit 1
  fi

  echo "==> Running ${test_file}"
  NODE_PATH="${ROOT_DIR}/sdk/node_modules" \
  LAIRED_RPC_URL="http://127.0.0.1:${RPC_PORT}" \
  node --test "${test_file}"

  stop_validator
}

run_suite "${ROOT_DIR}/tests/laired.e2e.test.mjs"
run_suite "${ROOT_DIR}/tests/laired.security.test.mjs"
run_suite "${ROOT_DIR}/tests/laired.events.test.mjs"
run_suite "${ROOT_DIR}/tests/laired.token2022.test.mjs"

#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$HOME/.elan/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SO_PATH="${ROOT_DIR}/target/deploy/laired.so"

PASS_COUNT=0
FAIL_COUNT=0
SUMMARY=()

record_pass() {
  PASS_COUNT=$((PASS_COUNT + 1))
  SUMMARY+=("  [PASS] $1")
}

record_fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  SUMMARY+=("  [FAIL] $1")
}

echo "============================================================"
echo " Laired Protocol — Full Reproducible Verification Suite"
echo "============================================================"

# 1. Rust unit tests
echo ""
echo "[1/7] Running Rust unit tests (cargo test)..."
if (cd "${ROOT_DIR}" && cargo test); then
  record_pass "Rust unit tests (cargo test)"
else
  record_fail "Rust unit tests (cargo test)"
  exit 1
fi

# 2. SBF binary check + SHA-256 hash
echo ""
echo "[2/7] Verifying SBF binary (target/deploy/laired.so)..."
if [[ -f "${SO_PATH}" ]]; then
  SO_SHA256="$(sha256sum "${SO_PATH}" | awk '{print $1}')"
  SO_SIZE="$(stat -c%s "${SO_PATH}" 2>/dev/null || stat -f%z "${SO_PATH}")"
  echo "  Binary:  ${SO_PATH}"
  echo "  Size:    ${SO_SIZE} bytes"
  echo "  SHA-256: ${SO_SHA256}"
  record_pass "SBF binary check (laired.so, ${SO_SIZE} bytes, sha256=${SO_SHA256:0:16}...)"
else
  echo "ERROR: Missing ${SO_PATH}. Build with cargo build-sbf first." >&2
  record_fail "SBF binary check (missing target/deploy/laired.so)"
  exit 1
fi

# 3. TypeScript SDK typecheck & build (before SBF & API tests which import sdk/dist)
echo ""
echo "[3/7] Building & typechecking @laired/sdk..."
if (cd "${ROOT_DIR}/sdk" && npm run typecheck && npm run build); then
  record_pass "@laired/sdk (npm run typecheck && npm run build)"
else
  record_fail "@laired/sdk (npm run typecheck && npm run build)"
  exit 1
fi

# 4. Real SBF integration tests on solana-test-validator
echo ""
echo "[4/7] Running real SBF integration tests (./scripts/run-sbf-tests.sh)..."
if (cd "${ROOT_DIR}" && ./scripts/run-sbf-tests.sh); then
  record_pass "Real SBF integration tests (e2e + security + events + token2022)"
else
  record_fail "Real SBF integration tests (./scripts/run-sbf-tests.sh)"
  exit 1
fi

# 5. TypeScript API typecheck, build & tests
echo ""
echo "[5/7] Typechecking, building & testing @laired/api..."
if (cd "${ROOT_DIR}/api" && npm run typecheck && npm run build && npm test); then
  record_pass "@laired/api (typecheck + build + unit & live Devnet tests)"
else
  record_fail "@laired/api (typecheck + build + tests)"
  exit 1
fi

# 6. Web dApp proofs manifest, typecheck & production build
echo ""
echo "[6/7] Typechecking & building @laired/web..."
if (cd "${ROOT_DIR}/web" && npm run typecheck && npm run build); then
  record_pass "@laired/web (proofs manifest + typecheck + production build)"
else
  record_fail "@laired/web (typecheck + build)"
  exit 1
fi

# 7. Lean 4 formal proofs + zero sorry/admit/axiom audit
echo ""
echo "[7/7] Building Lean 4 formal proofs & auditing for sorry/admit/axiom..."
if (cd "${ROOT_DIR}/proofs" && lake build); then
  if grep -rnE '\bsorry\b|\badmit\b|\baxiom\b' "${ROOT_DIR}/proofs/Laired.lean" "${ROOT_DIR}/proofs/Laired/"; then
    echo "ERROR: Found forbidden sorry, admit, or custom axiom in Lean 4 proofs!" >&2
    record_fail "Lean 4 sorry/admit/axiom audit"
    exit 1
  fi
  THEOREM_COUNT="$(grep -rnE '^(theorem|lemma) ' "${ROOT_DIR}/proofs/Laired.lean" "${ROOT_DIR}/proofs/Laired/" | wc -l | tr -d ' ')"
  echo "  Lean 4 audit: CLEAN (0 sorry, 0 admit, 0 custom axiom; ${THEOREM_COUNT} theorems)"
  record_pass "Lean 4 formal proofs (${THEOREM_COUNT} theorems, 0 sorry, 0 admit, 0 custom axiom)"
else
  record_fail "Lean 4 formal proofs (lake build)"
  exit 1
fi

echo ""
echo "============================================================"
echo " Verification Summary (${PASS_COUNT} passed, ${FAIL_COUNT} failed)"
echo "============================================================"
for line in "${SUMMARY[@]}"; do
  echo "${line}"
done
echo "============================================================"

#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SO_PATH="${ROOT_DIR}/target/deploy/laired.so"
PROGRAM_KEYPAIR="${ROOT_DIR}/target/deploy/laired-keypair.json"
DEPLOYER_KEYPAIR="${DEPLOYER_KEYPAIR:-${ROOT_DIR}/.keys/devnet-deployer.json}"
RPC_URL="${SOLANA_DEVNET_RPC:-https://api.devnet.solana.com}"

if [[ ! -f "${SO_PATH}" ]]; then
  echo "Missing ${SO_PATH}. Build SBF program first with cargo-build-sbf." >&2
  exit 1
fi
if [[ ! -f "${PROGRAM_KEYPAIR}" ]]; then
  echo "Missing ${PROGRAM_KEYPAIR}." >&2
  exit 1
fi
if [[ ! -f "${DEPLOYER_KEYPAIR}" ]]; then
  echo "Missing deployer keypair at ${DEPLOYER_KEYPAIR}." >&2
  exit 1
fi

PROGRAM_ID="$(solana-keygen pubkey "${PROGRAM_KEYPAIR}")"
DEPLOYER_PUBKEY="$(solana-keygen pubkey "${DEPLOYER_KEYPAIR}")"

echo "Deploying Laired program ${PROGRAM_ID} to Devnet (${RPC_URL})"
echo "Deployer: ${DEPLOYER_PUBKEY}"
solana balance "${DEPLOYER_PUBKEY}" --url "${RPC_URL}"

solana program deploy "${SO_PATH}" \
  --program-id "${PROGRAM_KEYPAIR}" \
  --keypair "${DEPLOYER_KEYPAIR}" \
  --url "${RPC_URL}" \
  --commitment confirmed

echo "Deployed! Explorer: https://explorer.solana.com/address/${PROGRAM_ID}?cluster=devnet"

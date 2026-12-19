#!/usr/bin/env node
/**
 * Laired Protocol — Live Solana Mainnet Preflight & Token-2022 Custody Audit CLI
 *
 * Read-only audit against Solana Mainnet RPC (no keypairs, no transactions):
 *   1. Verifies $LAIRED mainnet mint (F5eDhfbodUyMS4UCfmnpjNQwte3sPLzZH5XXpwGnXX4e):
 *      mintAuthority == null (revoked), freezeAuthority == null (revoked), decimals, supply.
 *   2. Audits curated major Solana Mainnet SPL & regulated Token-2022 RWA mints against
 *      Laired's exact on-chain programs/laired/src/token2022.rs extension policy.
 *   3. Prints a clean summary table (or --json) and exits 0 iff $LAIRED mint checks pass.
 *
 * Usage:
 *   node scripts/mainnet-preflight.mjs
 *   MAINNET_RPC_URL=https://mainnet.helius-rpc.com/?api-key=... node scripts/mainnet-preflight.mjs
 *   node scripts/mainnet-preflight.mjs --json
 */

const RPC_URL =
  process.env.MAINNET_RPC_URL ||
  process.env.SOLANA_MAINNET_RPC ||
  "https://api.mainnet-beta.solana.com";

const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

const LAIRED_MINT = "F5eDhfbodUyMS4UCfmnpjNQwte3sPLzZH5XXpwGnXX4e";

const CANDIDATE_TOKENS = [
  // Classic SPL Tokens
  { symbol: "USDC", category: "SPL", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
  { symbol: "USDT", category: "SPL", mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB" },
  { symbol: "WSOL", category: "SPL", mint: "So11111111111111111111111111111111111111112" },
  { symbol: "cbBTC", category: "SPL", mint: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij" },
  { symbol: "WETH", category: "SPL", mint: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs" },
  { symbol: "WBTC", category: "SPL", mint: "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh" },
  { symbol: "LINK", category: "SPL", mint: "2wpTofQ8SkACrkZWrZDjXPitYa8AwWgX8AfxdeBRRVLX" },
  { symbol: "JLP", category: "SPL", mint: "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4" },
  { symbol: "XAUt0", category: "RWA", mint: "AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P" },

  // Regulated Token-2022 RWAs
  { symbol: "PAXG", category: "RWA", mint: "5GgRAEmv8ZxF2PR5hY72Qs5x1bnQ6UK2RbTPoqJ3wSwW" },
  { symbol: "NVDAx", category: "RWA", mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh" },
  { symbol: "TSLAx", category: "RWA", mint: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB" },
  { symbol: "SPYx", category: "RWA", mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W" },
  { symbol: "QQQx", category: "RWA", mint: "Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ" },
  { symbol: "COINx", category: "RWA", mint: "Xs7ZdzSHLU9ftNJsii5fCeJhoRWSC32SQGzGQtePxNu" },
  { symbol: "AAPLx", category: "RWA", mint: "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp" },
  { symbol: "MSTRx", category: "RWA", mint: "XsP7xzNPvEHS1m6qfanPUGjNmdnmsLKEoNAnHjdxxyZ" },
];

// Mirrors spl_token_2022::extension::ExtensionType discriminants
const EXTENSION_NAMES = {
  0: "Uninitialized",
  1: "TransferFeeConfig",
  2: "TransferFeeAmount",
  3: "MintCloseAuthority",
  4: "ConfidentialTransferMint",
  5: "ConfidentialTransferAccount",
  6: "DefaultAccountState",
  7: "ImmutableOwner",
  8: "MemoTransfer",
  9: "NonTransferable",
  10: "InterestBearingConfig",
  11: "CpiGuard",
  12: "PermanentDelegate",
  13: "NonTransferableAccount",
  14: "TransferHook",
  15: "TransferHookAccount",
  16: "ConfidentialTransferFeeConfig",
  17: "ConfidentialTransferFeeAmount",
  18: "MetadataPointer",
  19: "TokenMetadata",
  20: "GroupPointer",
  21: "TokenGroup",
  22: "GroupMemberPointer",
  23: "TokenGroupMember",
  24: "ConfidentialMintBurn",
  25: "ScaledUiAmount",
  26: "Pausable",
  27: "PausableAccount",
};

// Mirrors programs/laired/src/token2022.rs::is_safe_mint_extension
const ALWAYS_SAFE_EXTENSIONS = new Set([
  3,  // MintCloseAuthority
  10, // InterestBearingConfig
  18, // MetadataPointer
  19, // TokenMetadata
  20, // GroupPointer
  21, // TokenGroup
  22, // GroupMemberPointer
  23, // TokenGroupMember
  25, // ScaledUiAmount
]);

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function encodeBase58(bytes) {
  if (bytes.length === 0) return "";
  const digits = [0];
  for (let i = 0; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "";
  for (let i = 0; i < bytes.length && bytes[i] === 0; i++) out += "1";
  for (let i = digits.length - 1; i >= 0; i--) out += BASE58_ALPHABET[digits[i]];
  return out;
}

function formatRawToUi(raw, decimals) {
  if (decimals === 0) return raw.toString();
  const scale = 10n ** BigInt(decimals);
  const whole = raw / scale;
  const frac = (raw % scale).toString().padStart(decimals, "0").replace(/0+$/, "");
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac ? `${wholeStr}.${frac}` : wholeStr;
}

function parseMintAccount(owner, base64Data) {
  const buf = Buffer.from(base64Data, "base64");
  if (buf.length < 82) {
    throw new Error(`Invalid mint account data length (${buf.length} bytes)`);
  }
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const mintAuthOpt = view.getUint32(0, true);
  const mintAuthority = mintAuthOpt === 1 ? encodeBase58(buf.subarray(4, 36)) : null;
  const supplyRaw = view.getBigUint64(36, true);
  const decimals = buf[44];
  const isInitialized = buf[45] === 1;
  const freezeAuthOpt = view.getUint32(46, true);
  const freezeAuthority = freezeAuthOpt === 1 ? encodeBase58(buf.subarray(50, 82)) : null;

  const isToken2022 = owner === TOKEN_2022_PROGRAM_ID;
  const isSpl = owner === TOKEN_PROGRAM_ID;
  const program = isSpl ? "SPL" : isToken2022 ? "Token-2022" : `Unknown(${owner})`;

  const extensions = [];
  const strictBlockedReasons = [];
  const rwaBlockedReasons = [];
  let hasNonZeroTransferFee = false;
  let hasConfidentialTransferFee = false;

  if (!isSpl && !isToken2022) {
    strictBlockedReasons.push(`InvalidTokenProgram(${owner})`);
    rwaBlockedReasons.push(`InvalidTokenProgram(${owner})`);
  } else if (isToken2022 && buf.length > 165) {
    // Byte 165 is AccountType (1 == Mint); TLV starts at offset 166
    let offset = 166;
    while (offset + 4 <= buf.length) {
      const extType = view.getUint16(offset, true);
      const extLen = view.getUint16(offset + 2, true);
      offset += 4;
      if (extType === 0) break; // Uninitialized padding
      if (offset + extLen > buf.length) break;

      const extName = EXTENSION_NAMES[extType] || `UnknownExt(${extType})`;
      if (extType === 6) {
        // DefaultAccountState: byte 0 is AccountState (0=Uninit, 1=Initialized, 2=Frozen)
        const stateByte = extLen >= 1 ? buf[offset] : 0;
        const isFrozen = stateByte === 2;
        extensions.push(isFrozen ? "DefaultAccountState(Frozen)" : "DefaultAccountState(Initialized)");
        if (isFrozen) {
          strictBlockedReasons.push("DefaultAccountState(Frozen)");
          rwaBlockedReasons.push("DefaultAccountState(Frozen)");
        }
      } else if (extType === 1) {
        // TransferFeeConfig: older_bps at +88, newer_bps at +106
        const olderBps = extLen >= 90 ? view.getUint16(offset + 88, true) : 1;
        const newerBps = extLen >= 108 ? view.getUint16(offset + 106, true) : 1;
        const isNonZero = olderBps > 0 || newerBps > 0;
        if (isNonZero) hasNonZeroTransferFee = true;
        extensions.push(`TransferFeeConfig(${olderBps}/${newerBps}bps)`);
        strictBlockedReasons.push("TransferFeeConfig");
        if (isNonZero) {
          rwaBlockedReasons.push(`TransferFeeConfig(${olderBps}/${newerBps}bps)`);
        }
      } else if (extType === 14) {
        // TransferHook: authority [0..32], program_id [32..64] (all zeros == None)
        let hasProgram = false;
        if (extLen >= 64) {
          for (let j = 32; j < 64; j++) {
            if (buf[offset + j] !== 0) {
              hasProgram = true;
              break;
            }
          }
        } else {
          hasProgram = true;
        }
        extensions.push(hasProgram ? "TransferHook(Active)" : "TransferHook(None)");
        strictBlockedReasons.push("TransferHook");
        if (hasProgram) {
          rwaBlockedReasons.push("TransferHook(Active)");
        }
      } else if (extType === 26) {
        // PausableConfig: authority [0..32], paused [32]
        const isPaused = extLen >= 33 ? buf[offset + 32] !== 0 : true;
        extensions.push(isPaused ? "Pausable(Paused)" : "Pausable(Unpaused)");
        strictBlockedReasons.push("Pausable");
        if (isPaused) {
          rwaBlockedReasons.push("Pausable(Paused)");
        }
      } else if (extType === 12 || extType === 4) {
        // PermanentDelegate (12) / ConfidentialTransferMint (4): allowed only in Regulated RWA mode
        extensions.push(extName);
        strictBlockedReasons.push(extName);
      } else if (extType === 16) {
        // ConfidentialTransferFeeConfig (16): allowed in Regulated RWA only when transfer fee == 0 bps
        hasConfidentialTransferFee = true;
        extensions.push(extName);
        strictBlockedReasons.push(extName);
      } else {
        extensions.push(extName);
        if (!ALWAYS_SAFE_EXTENSIONS.has(extType)) {
          strictBlockedReasons.push(extName);
          rwaBlockedReasons.push(extName);
        }
      }
      offset += extLen;
    }
    if (hasConfidentialTransferFee && hasNonZeroTransferFee) {
      rwaBlockedReasons.push("ConfidentialTransferFeeConfig");
    }
  }

  return {
    program,
    decimals,
    isInitialized,
    supplyRaw: supplyRaw.toString(),
    supplyUi: formatRawToUi(supplyRaw, decimals),
    mintAuthority,
    freezeAuthority,
    extensions,
    supported: strictBlockedReasons.length === 0,
    strictSupported: strictBlockedReasons.length === 0,
    regulatedRwaSupported: rwaBlockedReasons.length === 0,
    blockedReasons: strictBlockedReasons,
    rwaBlockedReasons,
  };
}

async function rpcCall(method, params) {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) {
    throw new Error(`RPC HTTP ${res.status}: ${await res.text()}`);
  }
  const json = await res.json();
  if (json.error) {
    throw new Error(`RPC error ${json.error.code}: ${json.error.message}`);
  }
  return json.result;
}

function pad(str, width) {
  const s = String(str);
  return s.length >= width ? s : s + " ".repeat(width - s.length);
}

async function main() {
  const asJson = process.argv.includes("--json");
  const allAddresses = [LAIRED_MINT, ...CANDIDATE_TOKENS.map((t) => t.mint)];

  const [slot, multiRes] = await Promise.all([
    rpcCall("getSlot", [{ commitment: "confirmed" }]),
    rpcCall("getMultipleAccounts", [allAddresses, { commitment: "confirmed", encoding: "base64" }]),
  ]);

  const accounts = multiRes.value;
  const lairedAcc = accounts[0];
  if (!lairedAcc) {
    throw new Error(`$LAIRED mainnet mint ${LAIRED_MINT} not found on RPC ${RPC_URL}`);
  }

  const lairedParsed = parseMintAccount(lairedAcc.owner, lairedAcc.data[0]);
  const lairedChecks = {
    mint: LAIRED_MINT,
    program: lairedParsed.program,
    decimals: lairedParsed.decimals,
    supplyRaw: lairedParsed.supplyRaw,
    supplyUi: lairedParsed.supplyUi,
    mintAuthority: lairedParsed.mintAuthority,
    freezeAuthority: lairedParsed.freezeAuthority,
    mintAuthorityRevoked: lairedParsed.mintAuthority === null,
    freezeAuthorityRevoked: lairedParsed.freezeAuthority === null,
    passed:
      lairedParsed.isInitialized &&
      lairedParsed.mintAuthority === null &&
      lairedParsed.freezeAuthority === null,
  };

  const tokenResults = CANDIDATE_TOKENS.map((token, idx) => {
    const acc = accounts[idx + 1];
    if (!acc) {
      return {
        ...token,
        found: false,
        program: "NOT_FOUND",
        decimals: null,
        extensions: [],
        supported: false,
        status: "BLOCKED (Account not found on Mainnet)",
        blockedReasons: ["AccountNotFound"],
      };
    }
    const parsed = parseMintAccount(acc.owner, acc.data[0]);
    return {
      ...token,
      found: true,
      program: parsed.program,
      decimals: parsed.decimals,
      supplyUi: parsed.supplyUi,
      extensions: parsed.extensions,
      supported: parsed.supported,
      strictSupported: parsed.strictSupported,
      regulatedRwaSupported: parsed.regulatedRwaSupported,
      blockedReasons: parsed.blockedReasons,
      rwaBlockedReasons: parsed.rwaBlockedReasons,
      strictStatus: parsed.strictSupported ? "SUPPORTED" : "BLOCKED",
      rwaStatus: parsed.regulatedRwaSupported
        ? "SUPPORTED"
        : `BLOCKED (${parsed.rwaBlockedReasons.join(", ")})`,
      status: parsed.strictSupported
        ? "STRICT + RWA"
        : parsed.regulatedRwaSupported
          ? "RWA ONLY (opt-in)"
          : `BLOCKED (${parsed.rwaBlockedReasons.join(", ")})`,
    };
  });

  const supportedCount = tokenResults.filter((r) => r.strictSupported).length;
  const rwaSupportedCount = tokenResults.filter((r) => r.regulatedRwaSupported).length;
  const blockedCount = tokenResults.length - rwaSupportedCount;

  const report = {
    cluster: "mainnet-beta",
    rpcUrl: RPC_URL.replace(/api-key=[^&]+/gi, "api-key=REDACTED"),
    slot,
    auditedAt: new Date().toISOString(),
    lairedMint: lairedChecks,
    summary: {
      totalAudited: tokenResults.length,
      strictSupported: supportedCount,
      regulatedRwaSupported: rwaSupportedCount,
      blockedInBoth: blockedCount,
    },
    tokens: tokenResults,
  };

  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
    process.exit(lairedChecks.passed ? 0 : 1);
  }

  console.log("================================================================================================================");
  console.log(` Laired Protocol — Solana Mainnet Preflight Audit  (slot ${slot})`);
  console.log("================================================================================================================");
  console.log("");
  console.log("[1] $LAIRED Mainnet Token Mint Verification");
  console.log(`    Mint:             ${lairedChecks.mint}`);
  console.log(`    Program:          ${lairedChecks.program}`);
  console.log(`    Decimals:         ${lairedChecks.decimals}`);
  console.log(`    Current Supply:   ${lairedChecks.supplyUi} (raw: ${lairedChecks.supplyRaw})`);
  console.log(`    Mint Authority:   ${lairedChecks.mintAuthority ?? "null (REVOKED)"} ${lairedChecks.mintAuthorityRevoked ? "[PASS]" : "[FAIL]"}`);
  console.log(`    Freeze Authority: ${lairedChecks.freezeAuthority ?? "null (REVOKED)"} ${lairedChecks.freezeAuthorityRevoked ? "[PASS]" : "[FAIL]"}`);
  console.log(`    Overall Status:   ${lairedChecks.passed ? "PASS" : "FAIL"}`);
  console.log("");
  console.log("[2] Mainnet Candidate Asset Audit (programs/laired/src/token2022.rs policy)");
  console.log("");

  const header =
    pad("SYMBOL", 8) +
    pad("PROGRAM", 12) +
    pad("DEC", 5) +
    pad("EXTENSIONS", 46) +
    "STATUS";
  console.log(header);
  console.log("-".repeat(112));

  for (const r of tokenResults) {
    const extStr = r.extensions.length > 0 ? r.extensions.join(", ") : "none";
    const extDisplay = extStr.length > 44 ? extStr.slice(0, 41) + "..." : extStr;
    console.log(
      pad(r.symbol, 8) +
        pad(r.program, 12) +
        pad(r.decimals ?? "-", 5) +
        pad(extDisplay, 46) +
        r.status
    );
  }

  console.log("-".repeat(112));
  console.log(
    `Summary: ${tokenResults.length} mainnet assets audited — ${supportedCount} STRICT TRUSTLESS, ${rwaSupportedCount} REGULATED RWA (opt-in), ${blockedCount} BLOCKED in both`
  );
  console.log("================================================================================================================");

  process.exit(lairedChecks.passed ? 0 : 1);
}

main().catch((err) => {
  console.error("MAINNET PREFLIGHT ERROR:", err.message || err);
  process.exit(1);
});

import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  DEVNET_RPC_URL,
  DISC,
  EXTENSION_TYPE_NAMES,
  LAIRED_PROGRAM_ID,
  MAX_COMPONENTS,
  SAFE_EXTENSION_IDS,
  SYSTEM_PROGRAM_ID,
  SYSVAR_RENT_PUBKEY,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "./constants";
import { computeComponentAmount, rawSharesToUi, rawToUiAmount } from "./math";

export type TokenStandard = "SPL" | "Token-2022";
export type ProofOfReserveStatus =
  | "PASS_EXACT"
  | "PASS_SURPLUS"
  | "FAIL_SHORTFALL"
  | "UNFINALIZED";

export interface ProtocolConfigData {
  address: string;
  authority: string;
  treasury: string;
  maxMintFeeBps: number;
  globalMintPaused: boolean;
  etfCount: bigint;
  bump: number;
}

export interface ComponentVaultData {
  index: number;
  mint: string;
  vault: string;
  tokenProgram: string;
  standard: TokenStandard;
  decimals: number;
  unitsPerShare: bigint;
  vaultBalanceRaw: bigint;
  vaultBalanceUi: string;
  requiredBalanceRaw: bigint;
  requiredBalanceUi: string;
  surplusRaw: bigint;
  isExact: boolean;
  isSolvent: boolean;
}

export interface LiveBasketData {
  address: string;
  etfId: bigint;
  creator: string;
  name: string;
  symbol: string;
  shareMint: string;
  totalSharesRaw: bigint;
  totalSharesUi: string;
  mintFeeBps: number;
  mintPaused: boolean;
  finalized: boolean;
  componentCount: number;
  components: ComponentVaultData[];
  standards: {
    splCount: number;
    token2022Count: number;
    isMixed: boolean;
  };
  proofOfReserve: {
    verified: boolean;
    isSolvent: boolean;
    isExact: boolean;
    status: ProofOfReserveStatus;
  };
}

export interface LiveProtocolSnapshot {
  slot: number;
  fetchedAt: string;
  rpcUrl: string;
  protocol: ProtocolConfigData;
  baskets: LiveBasketData[];
}

export interface MintInspectionResult {
  mint: string;
  exists: boolean;
  standard: TokenStandard | "Unknown";
  tokenProgram: string;
  decimals: number;
  supply: bigint;
  extensions: {
    id: number;
    name: string;
    safe: boolean;
    detail?: string;
  }[];
  isSafeForLaired: boolean;
  error?: string;
}

// --- Lightweight binary reader (browser-native DataView) ---

class BorshReader {
  private offset = 0;
  private readonly view: DataView;
  private readonly bytes: Uint8Array;

  constructor(data: Uint8Array) {
    this.bytes = data;
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  skip(n: number): void {
    this.offset += n;
  }

  readU8(): number {
    const v = this.view.getUint8(this.offset);
    this.offset += 1;
    return v;
  }

  readBool(): boolean {
    return this.readU8() !== 0;
  }

  readU16(): number {
    const v = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return v;
  }

  readU32(): number {
    const v = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return v;
  }

  readU64(): bigint {
    const v = this.view.getBigUint64(this.offset, true);
    this.offset += 8;
    return v;
  }

  readPubkey(): PublicKey {
    const slice = this.bytes.subarray(this.offset, this.offset + 32);
    this.offset += 32;
    return new PublicKey(slice);
  }

  readString(): string {
    const len = this.readU32();
    const slice = this.bytes.subarray(this.offset, this.offset + len);
    this.offset += len;
    return new TextDecoder().decode(slice);
  }
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function encodeU64LE(value: bigint): Uint8Array {
  const buf = new Uint8Array(8);
  new DataView(buf.buffer).setBigUint64(0, value, true);
  return buf;
}

function encodeU16LE(value: number): Uint8Array {
  const buf = new Uint8Array(2);
  new DataView(buf.buffer).setUint16(0, value, true);
  return buf;
}

function encodeBorshString(str: string): Uint8Array {
  const bytes = new TextEncoder().encode(str);
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, bytes.length, true);
  return concatBytes(len, bytes);
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

// Base58 encoder for memcmp discriminator filter
const BASE58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function encodeBase58(bytes: Uint8Array): string {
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
  for (let i = 0; i < bytes.length && bytes[i] === 0; i++) {
    out += "1";
  }
  for (let i = digits.length - 1; i >= 0; i--) {
    out += BASE58_ALPHABET[digits[i]];
  }
  return out;
}

// --- PDA Derivation ---

export function deriveProtocolConfigPda(
  programId: PublicKey = LAIRED_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [new TextEncoder().encode("protocol")],
    programId
  );
}

export function deriveEtfPda(
  etfId: bigint,
  programId: PublicKey = LAIRED_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [new TextEncoder().encode("etf"), encodeU64LE(etfId)],
    programId
  );
}

export function deriveEtfMintPda(
  etf: PublicKey,
  programId: PublicKey = LAIRED_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [new TextEncoder().encode("etf_mint"), etf.toBytes()],
    programId
  );
}

export function deriveVaultPda(
  etf: PublicKey,
  componentMint: PublicKey,
  programId: PublicKey = LAIRED_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [new TextEncoder().encode("vault"), etf.toBytes(), componentMint.toBytes()],
    programId
  );
}

export function deriveAssociatedTokenAddress(
  mint: PublicKey,
  owner: PublicKey,
  tokenProgram: PublicKey = TOKEN_PROGRAM_ID
): PublicKey {
  const [ata] = PublicKey.findProgramAddressSync(
    [owner.toBytes(), tokenProgram.toBytes(), mint.toBytes()],
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
  return ata;
}

export function createAssociatedTokenAccountIdempotentIx(
  payer: PublicKey,
  associatedToken: PublicKey,
  owner: PublicKey,
  mint: PublicKey,
  tokenProgram: PublicKey = TOKEN_PROGRAM_ID
): TransactionInstruction {
  return new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: associatedToken, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: tokenProgram, isSigner: false, isWritable: false },
    ],
    // Instruction index 1 = CreateIdempotent
    data: Buffer.from([1]),
  });
}

// --- Decoders ---

function decodeProtocolConfig(
  address: PublicKey,
  data: Uint8Array
): ProtocolConfigData {
  if (data.length < 8 || !bytesEqual(data.subarray(0, 8), DISC.ProtocolConfig)) {
    throw new Error("Invalid ProtocolConfig discriminator");
  }
  const r = new BorshReader(data);
  r.skip(8);
  const authority = r.readPubkey().toBase58();
  const treasury = r.readPubkey().toBase58();
  const maxMintFeeBps = r.readU16();
  const globalMintPaused = r.readBool();
  const etfCount = r.readU64();
  const bump = r.readU8();
  return {
    address: address.toBase58(),
    authority,
    treasury,
    maxMintFeeBps,
    globalMintPaused,
    etfCount,
    bump,
  };
}

interface RawBasket {
  address: PublicKey;
  etfId: bigint;
  creator: PublicKey;
  name: string;
  symbol: string;
  etfMint: PublicKey;
  totalShares: bigint;
  mintFeeBps: number;
  mintPaused: boolean;
  finalized: boolean;
  componentCount: number;
  components: {
    mint: PublicKey;
    vault: PublicKey;
    unitsPerShare: bigint;
    decimals: number;
    bump: number;
  }[];
}

function decodeEtfBasket(address: PublicKey, data: Uint8Array): RawBasket {
  if (data.length < 8 || !bytesEqual(data.subarray(0, 8), DISC.EtfBasket)) {
    throw new Error("Invalid EtfBasket discriminator");
  }
  const r = new BorshReader(data);
  r.skip(8);
  const etfId = r.readU64();
  const creator = r.readPubkey();
  const name = r.readString();
  const symbol = r.readString();
  const etfMint = r.readPubkey();
  const totalShares = r.readU64();
  const mintFeeBps = r.readU16();
  const mintPaused = r.readBool();
  const finalized = r.readBool();
  const componentCount = r.readU8();

  const components: RawBasket["components"] = [];
  for (let i = 0; i < MAX_COMPONENTS; i++) {
    const mint = r.readPubkey();
    const vault = r.readPubkey();
    const unitsPerShare = r.readU64();
    const decimals = r.readU8();
    const bump = r.readU8();
    if (i < componentCount) {
      components.push({ mint, vault, unitsPerShare, decimals, bump });
    }
  }

  return {
    address,
    etfId,
    creator,
    name,
    symbol,
    etfMint,
    totalShares,
    mintFeeBps,
    mintPaused,
    finalized,
    componentCount,
    components,
  };
}

function readSplTokenAccountAmount(data: Uint8Array): bigint {
  if (data.length < 72) {
    throw new Error("Invalid SPL token account data length");
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return view.getBigUint64(64, true);
}

// --- Connection Singleton ---

let cachedConnection: Connection | null = null;

export function getConnection(rpcUrl: string = DEVNET_RPC_URL): Connection {
  if (!cachedConnection || cachedConnection.rpcEndpoint !== rpcUrl) {
    cachedConnection = new Connection(rpcUrl, "confirmed");
  }
  return cachedConnection;
}

// --- Live Devnet Protocol Fetcher ---

export async function fetchLiveProtocolSnapshot(
  rpcUrl: string = DEVNET_RPC_URL
): Promise<LiveProtocolSnapshot> {
  const connection = getConnection(rpcUrl);
  const [protocolPda] = deriveProtocolConfigPda(LAIRED_PROGRAM_ID);

  const [slot, protocolInfo, basketAccounts] = await Promise.all([
    connection.getSlot("confirmed"),
    connection.getAccountInfo(protocolPda, "confirmed"),
    connection.getProgramAccounts(LAIRED_PROGRAM_ID, {
      commitment: "confirmed",
      filters: [
        {
          memcmp: {
            offset: 0,
            bytes: encodeBase58(DISC.EtfBasket),
          },
        },
      ],
    }),
  ]);

  if (!protocolInfo) {
    throw new Error(`ProtocolConfig not found at ${protocolPda.toBase58()}`);
  }

  const protocol = decodeProtocolConfig(protocolPda, protocolInfo.data);
  const rawBaskets = basketAccounts
    .map(({ pubkey, account }) => decodeEtfBasket(pubkey, account.data))
    .sort((a, b) => (a.etfId < b.etfId ? -1 : a.etfId > b.etfId ? 1 : 0));

  // Batch fetch ALL custody vault accounts across all baskets in one RPC call
  const allVaultKeys: PublicKey[] = [];
  for (const b of rawBaskets) {
    for (const c of b.components) {
      allVaultKeys.push(c.vault);
    }
  }

  const vaultInfos =
    allVaultKeys.length > 0
      ? await connection.getMultipleAccountsInfo(allVaultKeys, "confirmed")
      : [];

  let cursor = 0;
  const baskets: LiveBasketData[] = rawBaskets.map((b) => {
    let splCount = 0;
    let token2022Count = 0;

    const components: ComponentVaultData[] = b.components.map((c, index) => {
      const info = vaultInfos[cursor++];
      const isToken2022 = info ? info.owner.equals(TOKEN_2022_PROGRAM_ID) : false;
      const standard: TokenStandard = isToken2022 ? "Token-2022" : "SPL";
      if (isToken2022) token2022Count++;
      else splCount++;

      const vaultBalanceRaw = info ? readSplTokenAccountAmount(info.data) : 0n;
      const requiredBalanceRaw = b.totalShares * c.unitsPerShare;
      const surplusRaw = vaultBalanceRaw - requiredBalanceRaw;
      const isSolvent = vaultBalanceRaw >= requiredBalanceRaw;
      const isExact = vaultBalanceRaw === requiredBalanceRaw;

      return {
        index,
        mint: c.mint.toBase58(),
        vault: c.vault.toBase58(),
        tokenProgram: (isToken2022
          ? TOKEN_2022_PROGRAM_ID
          : TOKEN_PROGRAM_ID
        ).toBase58(),
        standard,
        decimals: c.decimals,
        unitsPerShare: c.unitsPerShare,
        vaultBalanceRaw,
        vaultBalanceUi: rawToUiAmount(vaultBalanceRaw, c.decimals),
        requiredBalanceRaw,
        requiredBalanceUi: rawToUiAmount(requiredBalanceRaw, c.decimals),
        surplusRaw,
        isExact,
        isSolvent,
      };
    });

    const isSolvent = components.every((v) => v.isSolvent);
    const isExact = components.every((v) => v.isExact);
    let status: ProofOfReserveStatus;
    if (!b.finalized) status = "UNFINALIZED";
    else if (!isSolvent) status = "FAIL_SHORTFALL";
    else if (isExact) status = "PASS_EXACT";
    else status = "PASS_SURPLUS";

    return {
      address: b.address.toBase58(),
      etfId: b.etfId,
      creator: b.creator.toBase58(),
      name: b.name,
      symbol: b.symbol,
      shareMint: b.etfMint.toBase58(),
      totalSharesRaw: b.totalShares,
      totalSharesUi: rawSharesToUi(b.totalShares),
      mintFeeBps: b.mintFeeBps,
      mintPaused: b.mintPaused,
      finalized: b.finalized,
      componentCount: b.componentCount,
      components,
      standards: {
        splCount,
        token2022Count,
        isMixed: splCount > 0 && token2022Count > 0,
      },
      proofOfReserve: {
        verified: b.finalized && isSolvent,
        isSolvent,
        isExact,
        status,
      },
    };
  });

  return {
    slot,
    fetchedAt: new Date().toISOString(),
    rpcUrl,
    protocol,
    baskets,
  };
}

// --- Live Token-2022 Mint Inspector (matches programs/laired/src/token2022.rs) ---

export async function inspectDevnetMint(
  mintAddress: string,
  rpcUrl: string = DEVNET_RPC_URL
): Promise<MintInspectionResult> {
  let pubkey: PublicKey;
  try {
    pubkey = new PublicKey(mintAddress.trim());
  } catch {
    return {
      mint: mintAddress,
      exists: false,
      standard: "Unknown",
      tokenProgram: "",
      decimals: 0,
      supply: 0n,
      extensions: [],
      isSafeForLaired: false,
      error: "Invalid Solana base58 public key",
    };
  }

  const connection = getConnection(rpcUrl);
  const info = await connection.getAccountInfo(pubkey, "confirmed");
  if (!info) {
    return {
      mint: pubkey.toBase58(),
      exists: false,
      standard: "Unknown",
      tokenProgram: "",
      decimals: 0,
      supply: 0n,
      extensions: [],
      isSafeForLaired: false,
      error: "Mint account not found on Solana Devnet",
    };
  }

  const isSpl = info.owner.equals(TOKEN_PROGRAM_ID);
  const isT22 = info.owner.equals(TOKEN_2022_PROGRAM_ID);

  if (!isSpl && !isT22) {
    return {
      mint: pubkey.toBase58(),
      exists: true,
      standard: "Unknown",
      tokenProgram: info.owner.toBase58(),
      decimals: 0,
      supply: 0n,
      extensions: [],
      isSafeForLaired: false,
      error: "Account is not owned by SPL Token or Token-2022 program",
    };
  }

  if (info.data.length < 82) {
    return {
      mint: pubkey.toBase58(),
      exists: true,
      standard: isT22 ? "Token-2022" : "SPL",
      tokenProgram: info.owner.toBase58(),
      decimals: 0,
      supply: 0n,
      extensions: [],
      isSafeForLaired: false,
      error: "Account data too small to be a valid Mint",
    };
  }

  const view = new DataView(
    info.data.buffer,
    info.data.byteOffset,
    info.data.byteLength
  );
  const supply = view.getBigUint64(36, true);
  const decimals = view.getUint8(44);
  const isInitialized = view.getUint8(45) !== 0;

  if (!isInitialized) {
    return {
      mint: pubkey.toBase58(),
      exists: true,
      standard: isT22 ? "Token-2022" : "SPL",
      tokenProgram: info.owner.toBase58(),
      decimals,
      supply,
      extensions: [],
      isSafeForLaired: false,
      error: "Mint is uninitialized",
    };
  }

  // Parse Token-2022 TLV extensions starting at byte 166 (82 base + 83 padding + 1 AccountType=1)
  const extensions: MintInspectionResult["extensions"] = [];
  if (isT22 && info.data.length > 166 && info.data[165] === 1) {
    let offset = 166;
    while (offset + 4 <= info.data.length) {
      const extType = view.getUint16(offset, true);
      const extLen = view.getUint16(offset + 2, true);
      offset += 4;
      if (extType === 0 && extLen === 0) break;
      if (offset + extLen > info.data.length) break;

      const name = EXTENSION_TYPE_NAMES[extType] ?? `Extension #${extType}`;
      let safe = SAFE_EXTENSION_IDS.has(extType);
      let detail: string | undefined;

      if (extType === 6 && extLen >= 1) {
        // DefaultAccountState: 1 = Initialized, 2 = Frozen
        const stateByte = info.data[offset];
        const isFrozen = stateByte === 2;
        safe = !isFrozen;
        detail = isFrozen ? "Frozen (Blocked)" : "Initialized (Allowed)";
      }

      extensions.push({ id: extType, name, safe, detail });
      offset += extLen;
    }
  }

  const allSafe = extensions.every((e) => e.safe);
  return {
    mint: pubkey.toBase58(),
    exists: true,
    standard: isT22 ? "Token-2022" : "SPL",
    tokenProgram: info.owner.toBase58(),
    decimals,
    supply,
    extensions,
    isSafeForLaired: allSafe,
    error: allSafe
      ? undefined
      : "Blocked Token-2022 extension detected — rejected by Laired 1:1 custody policy",
  };
}

// --- Anchor Transaction Builders ---

export async function buildMintTransaction(params: {
  connection: Connection;
  user: PublicKey;
  protocol: ProtocolConfigData;
  basket: LiveBasketData;
  rawShares: bigint;
}): Promise<Transaction> {
  const { connection, user, protocol, basket, rawShares } = params;
  // Validate u64 component math client-side first
  for (const c of basket.components) {
    computeComponentAmount(rawShares, c.unitsPerShare);
  }

  const [protocolConfig] = deriveProtocolConfigPda(LAIRED_PROGRAM_ID);
  const etf = new PublicKey(basket.address);
  const etfMint = new PublicKey(basket.shareMint);
  const treasury = new PublicKey(protocol.treasury);

  const userEtfAta = deriveAssociatedTokenAddress(etfMint, user, TOKEN_PROGRAM_ID);
  const treasuryEtfAta = deriveAssociatedTokenAddress(
    etfMint,
    treasury,
    TOKEN_PROGRAM_ID
  );

  const tx = new Transaction();
  tx.add(
    createAssociatedTokenAccountIdempotentIx(
      user,
      userEtfAta,
      user,
      etfMint,
      TOKEN_PROGRAM_ID
    )
  );
  tx.add(
    createAssociatedTokenAccountIdempotentIx(
      user,
      treasuryEtfAta,
      treasury,
      etfMint,
      TOKEN_PROGRAM_ID
    )
  );

  const remainingAccounts = [];
  for (const c of basket.components) {
    const compMint = new PublicKey(c.mint);
    const compVault = new PublicKey(c.vault);
    const tokenProg = new PublicKey(c.tokenProgram);
    const userCompAta = deriveAssociatedTokenAddress(compMint, user, tokenProg);
    remainingAccounts.push(
      { pubkey: userCompAta, isSigner: false, isWritable: true },
      { pubkey: compVault, isSigner: false, isWritable: true }
    );
  }

  const ixData = concatBytes(DISC.mint_shares, encodeU64LE(rawShares));
  tx.add(
    new TransactionInstruction({
      programId: LAIRED_PROGRAM_ID,
      keys: [
        { pubkey: user, isSigner: true, isWritable: true },
        { pubkey: protocolConfig, isSigner: false, isWritable: false },
        { pubkey: etf, isSigner: false, isWritable: true },
        { pubkey: etfMint, isSigner: false, isWritable: true },
        { pubkey: userEtfAta, isSigner: false, isWritable: true },
        { pubkey: treasuryEtfAta, isSigner: false, isWritable: true },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
        ...remainingAccounts,
      ],
      data: Buffer.from(ixData),
    })
  );

  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = user;
  return tx;
}

export async function buildRedeemTransaction(params: {
  connection: Connection;
  user: PublicKey;
  basket: LiveBasketData;
  rawShares: bigint;
}): Promise<Transaction> {
  const { connection, user, basket, rawShares } = params;
  for (const c of basket.components) {
    computeComponentAmount(rawShares, c.unitsPerShare);
  }

  const etf = new PublicKey(basket.address);
  const etfMint = new PublicKey(basket.shareMint);
  const userEtfAta = deriveAssociatedTokenAddress(etfMint, user, TOKEN_PROGRAM_ID);

  const tx = new Transaction();
  const remainingAccounts = [];

  for (const c of basket.components) {
    const compMint = new PublicKey(c.mint);
    const compVault = new PublicKey(c.vault);
    const tokenProg = new PublicKey(c.tokenProgram);
    const userCompAta = deriveAssociatedTokenAddress(compMint, user, tokenProg);
    tx.add(
      createAssociatedTokenAccountIdempotentIx(
        user,
        userCompAta,
        user,
        compMint,
        tokenProg
      )
    );
    remainingAccounts.push(
      { pubkey: userCompAta, isSigner: false, isWritable: true },
      { pubkey: compVault, isSigner: false, isWritable: true }
    );
  }

  const ixData = concatBytes(DISC.redeem_shares, encodeU64LE(rawShares));
  tx.add(
    new TransactionInstruction({
      programId: LAIRED_PROGRAM_ID,
      keys: [
        { pubkey: user, isSigner: true, isWritable: true },
        { pubkey: etf, isSigner: false, isWritable: true },
        { pubkey: etfMint, isSigner: false, isWritable: true },
        { pubkey: userEtfAta, isSigner: false, isWritable: true },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
        ...remainingAccounts,
      ],
      data: Buffer.from(ixData),
    })
  );

  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = user;
  return tx;
}

export async function buildCreateEtfTransaction(params: {
  connection: Connection;
  creator: PublicKey;
  etfId: bigint;
  name: string;
  symbol: string;
  mintFeeBps: number;
  components: {
    mint: PublicKey;
    tokenProgram: PublicKey;
    unitsPerShare: bigint;
  }[];
}): Promise<{ tx: Transaction; etfPda: PublicKey; etfMintPda: PublicKey }> {
  const { connection, creator, etfId, name, symbol, mintFeeBps, components } =
    params;
  const [protocolConfig] = deriveProtocolConfigPda(LAIRED_PROGRAM_ID);
  const [etfPda] = deriveEtfPda(etfId, LAIRED_PROGRAM_ID);
  const [etfMintPda] = deriveEtfMintPda(etfPda, LAIRED_PROGRAM_ID);

  const tx = new Transaction();

  // 1. create_etf
  const createData = concatBytes(
    DISC.create_etf,
    encodeU64LE(etfId),
    encodeBorshString(name),
    encodeBorshString(symbol),
    encodeU16LE(mintFeeBps)
  );
  tx.add(
    new TransactionInstruction({
      programId: LAIRED_PROGRAM_ID,
      keys: [
        { pubkey: creator, isSigner: true, isWritable: true },
        { pubkey: protocolConfig, isSigner: false, isWritable: true },
        { pubkey: etfPda, isSigner: false, isWritable: true },
        { pubkey: etfMintPda, isSigner: false, isWritable: true },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
      ],
      data: Buffer.from(createData),
    })
  );

  // 2. add_component for each component (1..8)
  for (const comp of components) {
    const [vaultPda] = deriveVaultPda(etfPda, comp.mint, LAIRED_PROGRAM_ID);
    const addData = concatBytes(
      DISC.add_component,
      encodeU64LE(comp.unitsPerShare)
    );
    tx.add(
      new TransactionInstruction({
        programId: LAIRED_PROGRAM_ID,
        keys: [
          { pubkey: creator, isSigner: true, isWritable: true },
          { pubkey: etfPda, isSigner: false, isWritable: true },
          { pubkey: comp.mint, isSigner: false, isWritable: false },
          { pubkey: vaultPda, isSigner: false, isWritable: true },
          { pubkey: comp.tokenProgram, isSigner: false, isWritable: false },
          { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
          { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
        ],
        data: Buffer.from(addData),
      })
    );
  }

  // 3. finalize_etf
  tx.add(
    new TransactionInstruction({
      programId: LAIRED_PROGRAM_ID,
      keys: [
        { pubkey: creator, isSigner: true, isWritable: false },
        { pubkey: etfPda, isSigner: false, isWritable: true },
      ],
      data: Buffer.from(DISC.finalize_etf),
    })
  );

  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = creator;
  return { tx, etfPda, etfMintPda };
}

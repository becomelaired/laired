import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { LAIRED_PROGRAM_ID } from "./idl";

export const PROTOCOL_SEED = Buffer.from("protocol");
export const ETF_SEED = Buffer.from("etf");
export const ETF_MINT_SEED = Buffer.from("etf_mint");
export const VAULT_SEED = Buffer.from("vault");

export const MAX_COMPONENTS = 8;
export const MAX_PROTOCOL_FEE_BPS = 100;
export const BPS_DENOMINATOR = 10_000n;
export const ETF_SHARE_DECIMALS = 6;

export type U64Like = bigint | number | BN;

export function toU64LeBuffer(value: U64Like): Buffer {
  const bi = BN.isBN(value) ? BigInt(value.toString(10)) : BigInt(value);
  if (bi < 0n || bi > 0xffff_ffff_ffff_ffffn) {
    throw new RangeError(`Value out of u64 range: ${bi.toString()}`);
  }
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(bi);
  return buf;
}

/** Derives ProtocolConfig PDA: seeds = ["protocol"] */
export function deriveProtocolConfigPda(
  programId: PublicKey = LAIRED_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([PROTOCOL_SEED], programId);
}

/** Derives EtfBasket PDA: seeds = ["etf", etf_id.to_le_bytes()] */
export function deriveEtfPda(
  etfId: U64Like,
  programId: PublicKey = LAIRED_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [ETF_SEED, toU64LeBuffer(etfId)],
    programId
  );
}

/** Derives ETF share Mint PDA: seeds = ["etf_mint", etf.toBuffer()] */
export function deriveEtfMintPda(
  etf: PublicKey,
  programId: PublicKey = LAIRED_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [ETF_MINT_SEED, etf.toBuffer()],
    programId
  );
}

/** Derives custody Vault TokenAccount PDA: seeds = ["vault", etf.toBuffer(), componentMint.toBuffer()] */
export function deriveVaultPda(
  etf: PublicKey,
  componentMint: PublicKey,
  programId: PublicKey = LAIRED_PROGRAM_ID
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [VAULT_SEED, etf.toBuffer(), componentMint.toBuffer()],
    programId
  );
}

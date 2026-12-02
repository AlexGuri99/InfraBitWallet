/**
 * The three instructions this wallet builds: native SOL transfer, idempotent ATA creation and
 * SPL `TransferChecked`.
 *
 * Program ids and instruction discriminants:
 * - SystemProgram::Transfer = 2 (u32 LE) + u64 LE lamports
 * - AssociatedTokenAccount::CreateIdempotent = 1
 * - TokenProgram::TransferChecked = 12 + u64 LE amount + u8 decimals
 * Sources: https://docs.solana.com/developing/runtime-facilities/programs
 */
import { ASSOCIATED_TOKEN_PROGRAM_ID, SYSTEM_PROGRAM_ID, TOKEN_PROGRAM_ID } from './constants.js';
import { isValidAddress } from './address.js';

export interface SolAccountMeta {
  pubkey: string;
  isSigner: boolean;
  isWritable: boolean;
}

export interface SolInstruction {
  programId: string;
  keys: readonly SolAccountMeta[];
  data: Uint8Array;
}

function u64le(value: bigint): Uint8Array {
  if (value < 0n || value > 0xffff_ffff_ffff_ffffn) throw new Error('INVALID_AMOUNT');
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, value, true);
  return bytes;
}

function u32le(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
    throw new Error('INVALID_INSTRUCTION');
  }
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, true);
  return bytes;
}

function assertAddresses(...addresses: string[]): void {
  for (const address of addresses) {
    if (!isValidAddress(address)) throw new Error('INVALID_SOLANA_ADDRESS');
  }
}

/** SystemProgram::transfer — move lamports from a signer to a recipient. */
export function systemTransferInstruction(
  from: string,
  to: string,
  lamports: bigint,
): SolInstruction {
  assertAddresses(from, to);
  if (lamports <= 0n) throw new Error('INVALID_AMOUNT');
  const data = new Uint8Array(12);
  data.set(u32le(2), 0);
  data.set(u64le(lamports), 4);
  return {
    programId: SYSTEM_PROGRAM_ID,
    keys: [
      { pubkey: from, isSigner: true, isWritable: true },
      { pubkey: to, isSigner: false, isWritable: true },
    ],
    data,
  };
}

/** Idempotent ATA creation: a no-op when the account already exists. */
export function createAssociatedTokenAccountIdempotentInstruction(
  payer: string,
  ata: string,
  owner: string,
  mint: string,
): SolInstruction {
  assertAddresses(payer, ata, owner, mint);
  return {
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: Uint8Array.of(1),
  };
}

/** TokenProgram::TransferChecked — decimals are checked against the mint on-chain. */
export function splTransferCheckedInstruction(
  source: string,
  mint: string,
  destination: string,
  owner: string,
  amount: bigint,
  decimals: number,
): SolInstruction {
  assertAddresses(source, mint, destination, owner);
  if (amount <= 0n) throw new Error('INVALID_AMOUNT');
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
    throw new Error('INVALID_DECIMALS');
  }
  const data = new Uint8Array(10);
  data[0] = 12;
  data.set(u64le(amount), 1);
  data[9] = decimals;
  return {
    programId: TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: source, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data,
  };
}

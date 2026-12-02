/**
 * Program-derived addresses, including the Associated Token Account (ATA) address.
 *
 * PDA algorithm: sha256(seeds ‖ bump ‖ programId ‖ "ProgramDerivedAddress"), choosing the first
 * bump (255→0) whose digest is NOT a valid Ed25519 point.
 * Sources: https://solana.com/docs/core/pda and
 * https://github.com/solana-program/associated-token-account
 */
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';
import { base58 } from '@scure/base';
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID } from './constants.js';
import { isValidAddress } from './address.js';

const PDA_MARKER = new TextEncoder().encode('ProgramDerivedAddress');

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function isOnCurve(bytes: Uint8Array): boolean {
  try {
    ed25519.Point.fromHex(bytesToHex(bytes));
    return true;
  } catch {
    return false;
  }
}

export interface ProgramAddress {
  address: Uint8Array;
  bump: number;
}

export function findProgramAddress(
  seeds: readonly Uint8Array[],
  programId: Uint8Array,
): ProgramAddress {
  for (let bump = 255; bump >= 0; bump--) {
    const digest = sha256(concat([...seeds, Uint8Array.of(bump), programId, PDA_MARKER]));
    if (!isOnCurve(digest)) return { address: digest, bump };
  }
  throw new Error('PDA_NOT_FOUND');
}

/** Associated Token Account for `owner` + `mint` under the SPL token program. */
export function deriveAssociatedTokenAddress(
  owner: string,
  mint: string,
  tokenProgramId: string = TOKEN_PROGRAM_ID,
): string {
  if (!isValidAddress(owner) || !isValidAddress(mint) || !isValidAddress(tokenProgramId)) {
    throw new Error('INVALID_SOLANA_ADDRESS');
  }
  const seeds = [base58.decode(owner), base58.decode(tokenProgramId), base58.decode(mint)];
  const programId = base58.decode(ASSOCIATED_TOKEN_PROGRAM_ID);
  return base58.encode(findProgramAddress(seeds, programId).address);
}

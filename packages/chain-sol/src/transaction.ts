/**
 * Minimal legacy Solana transaction compiler and serializer.
 *
 * The wallet signs the serialized message bytes directly (Ed25519 over the message, not a hash).
 * Account ordering follows the runtime's canonical layout: writable signers (payer first),
 * readonly signers, writable non-signers, readonly non-signers.
 *
 * Sources: https://solana.com/docs/core/transactions and
 * https://github.com/solana-labs/solana/blob/master/sdk/program/src/message/legacy.rs
 */
import { base58 } from '@scure/base';
import { MAX_TRANSACTION_BYTES } from './constants.js';
import { isValidAddress } from './address.js';
import type { SolInstruction } from './instructions.js';

export interface SolTransactionRequest {
  payer: string;
  /** Recent blockhash as base58 (32 bytes). */
  blockhash: string;
  instructions: readonly SolInstruction[];
}

export interface CompiledSolMessage {
  bytes: Uint8Array;
  accountKeys: string[];
  numRequiredSignatures: number;
}

function pushCompact(out: number[], value: number): void {
  if (value < 0x80) {
    out.push(value);
    return;
  }
  if (value < 0x4000) {
    out.push((value & 0x7f) | 0x80, value >> 7);
    return;
  }
  out.push((value & 0x7f) | 0x80, ((value >> 7) & 0x7f) | 0x80, value >> 14);
}

function pushBytes(out: number[], bytes: Uint8Array): void {
  for (const byte of bytes) out.push(byte);
}

interface AccountState {
  pubkey: string;
  isSigner: boolean;
  isWritable: boolean;
}

export function compileMessage(request: SolTransactionRequest): CompiledSolMessage {
  if (!isValidAddress(request.payer)) throw new Error('INVALID_SOLANA_ADDRESS');
  if (!isValidAddress(request.blockhash)) throw new Error('INVALID_BLOCKHASH');
  if (request.instructions.length === 0) throw new Error('NO_INSTRUCTIONS');

  const accounts = new Map<string, AccountState>();
  const add = (pubkey: string, isSigner: boolean, isWritable: boolean): void => {
    if (!isValidAddress(pubkey)) throw new Error('INVALID_SOLANA_ADDRESS');
    const current = accounts.get(pubkey);
    if (current) {
      current.isSigner = current.isSigner || isSigner;
      current.isWritable = current.isWritable || isWritable;
    } else {
      accounts.set(pubkey, { pubkey, isSigner, isWritable });
    }
  };

  add(request.payer, true, true);
  for (const instruction of request.instructions) {
    add(instruction.programId, false, false);
    for (const key of instruction.keys) add(key.pubkey, key.isSigner, key.isWritable);
  }

  const all = [...accounts.values()];
  // The fee payer is always the first writable signer.
  const byPayerFirst = (a: AccountState, b: AccountState): number =>
    a.pubkey === request.payer ? -1 : b.pubkey === request.payer ? 1 : 0;
  const writableSigners = all.filter((a) => a.isSigner && a.isWritable).sort(byPayerFirst);
  const readonlySigners = all.filter((a) => a.isSigner && !a.isWritable);
  const writableUnsigned = all.filter((a) => !a.isSigner && a.isWritable);
  const readonlyUnsigned = all.filter((a) => !a.isSigner && !a.isWritable);
  const ordered = [
    ...writableSigners,
    ...readonlySigners,
    ...writableUnsigned,
    ...readonlyUnsigned,
  ];
  if (ordered.length > 256) throw new Error('TOO_MANY_ACCOUNTS');

  const index = new Map<string, number>();
  ordered.forEach((account, position) => index.set(account.pubkey, position));

  const numRequiredSignatures = writableSigners.length + readonlySigners.length;
  const numReadonlySigned = readonlySigners.length;
  const numReadonlyUnsigned = readonlyUnsigned.length;

  const out: number[] = [];
  out.push(numRequiredSignatures, numReadonlySigned, numReadonlyUnsigned);

  pushCompact(out, ordered.length);
  for (const account of ordered) pushBytes(out, base58.decode(account.pubkey));
  pushBytes(out, base58.decode(request.blockhash));

  pushCompact(out, request.instructions.length);
  for (const instruction of request.instructions) {
    const programIndex = index.get(instruction.programId);
    if (programIndex === undefined) throw new Error('MISSING_PROGRAM_ACCOUNT');
    out.push(programIndex);
    pushCompact(out, instruction.keys.length);
    for (const key of instruction.keys) {
      const accountIndex = index.get(key.pubkey);
      if (accountIndex === undefined) throw new Error('MISSING_ACCOUNT');
      out.push(accountIndex);
    }
    pushCompact(out, instruction.data.length);
    pushBytes(out, instruction.data);
  }

  if (out.length > MAX_TRANSACTION_BYTES) throw new Error('TRANSACTION_TOO_LARGE');
  return {
    bytes: Uint8Array.from(out),
    accountKeys: ordered.map((account) => account.pubkey),
    numRequiredSignatures,
  };
}

/** signatures ‖ message — the wire format `sendTransaction` expects (base64 encoded by callers). */
export function serializeTransaction(
  message: Uint8Array,
  signatures: readonly Uint8Array[],
): Uint8Array {
  const out: number[] = [];
  pushCompact(out, signatures.length);
  for (const signature of signatures) {
    if (signature.length !== 64) throw new Error('INVALID_SIGNATURE');
    pushBytes(out, signature);
  }
  pushBytes(out, message);
  if (out.length > MAX_TRANSACTION_BYTES) throw new Error('TRANSACTION_TOO_LARGE');
  return Uint8Array.from(out);
}

/** Assemble a single-signer transaction from the compiled message and its 64-byte signature. */
export function buildSignedTransaction(
  message: CompiledSolMessage,
  signature: Uint8Array,
): Uint8Array {
  if (message.numRequiredSignatures !== 1) throw new Error('UNSUPPORTED_SIGNER_COUNT');
  return serializeTransaction(message.bytes, [signature]);
}

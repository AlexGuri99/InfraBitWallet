/**
 * Solana address validation: Base58 decoding with an exact 32-byte Ed25519 public key length.
 * Sources: https://docs.solana.com/developing/clients/javascript-reference#publickey
 */
import { base58 } from '@scure/base';

/** True when the input decodes from Base58 to exactly 32 bytes. */
export function isValidAddress(address: string): boolean {
  if (typeof address !== 'string' || address.length < 32 || address.length > 44) return false;
  try {
    return base58.decode(address).length === 32;
  } catch {
    return false;
  }
}

/** Decoded 32-byte public key, or null. */
export function decodeAddress(address: string): Uint8Array | null {
  if (!isValidAddress(address)) return null;
  return base58.decode(address);
}

/** Base58 encoding of a 32-byte public key. */
export function encodeAddress(bytes: Uint8Array): string {
  if (bytes.length !== 32) throw new Error('INVALID_SOLANA_ADDRESS');
  return base58.encode(bytes);
}

/** Case-sensitive comparison; Solana addresses have no alternate form. */
export function addressesEqual(a: string, b: string): boolean {
  return a === b;
}

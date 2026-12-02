/**
 * XRP Ledger classic address (`r…`) validation and encoding.
 *
 * Format: Base58Check (XRPL alphabet) over version byte 0x00 + 20-byte account id, with a
 * 4-byte double-SHA-256 checksum. Sources: https://xrpl.org/addresses.html
 */
import { base58xrp } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2';
import { ripemd160 } from '@noble/hashes/legacy';
import { hexToBytes } from '@noble/hashes/utils';

export function decodeXrpAddress(address: string): Uint8Array | null {
  if (typeof address !== 'string' || !/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(address)) return null;
  try {
    const decoded = base58xrp.decode(address);
    if (decoded.length !== 25 || decoded[0] !== 0x00) return null;
    const checksum = sha256(sha256(decoded.slice(0, 21))).slice(0, 4);
    for (let i = 0; i < 4; i++) {
      if (decoded[21 + i] !== checksum[i]) return null;
    }
    return decoded.slice(1, 21);
  } catch {
    return null;
  }
}

export function isValidAddress(address: string): boolean {
  return decodeXrpAddress(address) !== null;
}

/** Classic address from a compressed secp256k1 public key (hex). */
export function xrpAddressFromPublicKey(publicKeyHex: string): string {
  if (!/^[0-9a-fA-F]{66}$/.test(publicKeyHex)) throw new Error('INVALID_XRP_PUBLIC_KEY');
  const accountId = ripemd160(sha256(hexToBytes(publicKeyHex.toLowerCase())));
  const payload = new Uint8Array(21);
  payload[0] = 0x00;
  payload.set(accountId, 1);
  const checksum = sha256(sha256(payload)).slice(0, 4);
  const full = new Uint8Array(25);
  full.set(payload, 0);
  full.set(checksum, 21);
  return base58xrp.encode(full);
}

/**
 * EIP-55 address validation and normalization.
 *
 * Sources:
 * - EIP-55: https://eips.ethereum.org/EIPS/eip-55
 * - viem `getAddress`/`isAddress` (MIT): https://viem.sh/docs/utilities/getAddress
 *
 * EIP-55 accepts an all-lowercase or all-uppercase address as "not checksummed"; a mixed-case
 * address must match the checksum exactly. viem's strict `isAddress` rejects all-uppercase input,
 * so this module implements the EIP-55 rule directly and uses viem only to compute the checksum.
 */
import { getAddress } from 'viem';

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/** EIP-55 checksummed form. Throws on a malformed or mixed-case-invalid address. */
export function toChecksumAddress(address: string): string {
  return getAddress(address);
}

/** Validate an EVM address with the EIP-55 rule described above. */
export function isValidAddress(address: string): boolean {
  if (typeof address !== 'string' || !EVM_ADDRESS.test(address)) return false;
  const raw = address.slice(2);
  if (raw === raw.toLowerCase() || raw === raw.toUpperCase()) return true;
  try {
    return toChecksumAddress(address) === address;
  } catch {
    return false;
  }
}

/** Canonical checksummed form, or null when invalid. */
export function normalizeAddress(address: string): string | null {
  return isValidAddress(address) ? toChecksumAddress(address) : null;
}

/** Lowercase form used for comparisons and allowlist lookups. */
export function lowerAddress(address: string): string {
  return address.toLowerCase();
}

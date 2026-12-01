import { describe, expect, it } from 'vitest';
import { isValidAddress, normalizeAddress, toChecksumAddress } from './address.js';

// EIP-55 reference vectors: https://eips.ethereum.org/EIPS/eip-55
const EIP55_VECTORS = [
  '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
  '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359',
  '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB',
  '0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb',
] as const;

describe('EIP-55 validation', () => {
  it('accepts the EIP-55 reference checksums', () => {
    for (const address of EIP55_VECTORS) {
      expect(isValidAddress(address)).toBe(true);
      expect(toChecksumAddress(address.toLowerCase())).toBe(address);
    }
  });

  it('accepts all-lowercase and all-uppercase as non-checksummed (EIP-55 rule)', () => {
    expect(isValidAddress('0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed')).toBe(true);
    expect(isValidAddress('0x5AAEB6053F3E94C9B9A09F33669435E7EF1BEAED')).toBe(true);
  });

  it('rejects a mixed-case address with a wrong checksum', () => {
    expect(isValidAddress('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD')).toBe(false);
  });

  it('rejects malformed input', () => {
    for (const value of [
      '',
      '0x',
      '5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
      '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAe',
      '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed00',
      '0xZZAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
    ]) {
      expect(isValidAddress(value)).toBe(false);
    }
  });

  it('normalizes to the checksummed form or null', () => {
    expect(normalizeAddress('0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed')).toBe(
      '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
    );
    expect(normalizeAddress('not-an-address')).toBeNull();
  });
});

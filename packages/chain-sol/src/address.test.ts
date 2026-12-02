import { describe, expect, it } from 'vitest';
import { base58 } from '@scure/base';
import { isValidAddress, decodeAddress, encodeAddress } from './address.js';
import { SYSTEM_PROGRAM_ID, TOKEN_PROGRAM_ID } from './constants.js';

describe('Solana address validation', () => {
  it('accepts canonical 32-byte Base58 program ids and mints', () => {
    for (const address of [
      SYSTEM_PROGRAM_ID,
      TOKEN_PROGRAM_ID,
      'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    ]) {
      expect(isValidAddress(address)).toBe(true);
      expect(decodeAddress(address)?.length).toBe(32);
    }
  });

  it('rejects non-Base58, wrong-length and malformed inputs', () => {
    for (const value of [
      '',
      '0OIl',
      'not-a-solana-address',
      '1111',
      base58.encode(new Uint8Array(31)),
    ]) {
      expect(isValidAddress(value)).toBe(false);
    }
  });

  it('round-trips a 32-byte key', () => {
    const key = Uint8Array.from({ length: 32 }, (_, index) => index + 1);
    const encoded = encodeAddress(key);
    expect(isValidAddress(encoded)).toBe(true);
    expect([...(decodeAddress(encoded) ?? [])]).toEqual([...key]);
  });

  it('rejects encoding a non-32-byte key', () => {
    expect(() => encodeAddress(new Uint8Array(31))).toThrow('INVALID_SOLANA_ADDRESS');
  });
});

import { describe, expect, it } from 'vitest';
import { decodeBtcAddress, isValidAddress } from './address.js';

// BIP-173 / BIP-350 test vectors and a canonical mainnet P2WPKH address.
const P2WPKH = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const P2TR = 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0';

describe('Bitcoin address validation', () => {
  it('accepts mainnet P2WPKH and Taproot recipients', () => {
    expect(isValidAddress(P2WPKH)).toBe(true);
    expect(decodeBtcAddress(P2WPKH)?.script[0]).toBe(0x00);
    expect(isValidAddress(P2TR)).toBe(true);
    expect(decodeBtcAddress(P2TR)?.script[0]).toBe(0x51);
  });

  it('rejects testnet, uppercase, bad checksums and garbage', () => {
    for (const value of [
      'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx',
      P2WPKH.toUpperCase(),
      'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5',
      'bc1',
      'not-a-bitcoin-address',
      '',
    ]) {
      expect(isValidAddress(value)).toBe(false);
    }
  });
});

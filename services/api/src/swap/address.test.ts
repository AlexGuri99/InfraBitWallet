import { describe, expect, it } from 'vitest';
import { isValidAddressForChain, isValidTonAddress, isValidTronAddress } from './address.js';

const EVM = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const SOL = 'Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS';
const BTC = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const XRP = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const TON_UQ = 'UQBmn0C-ziiDxxvjpyr-gtmQs76U0eQNUOj9XM0yIufV_fO0';
const TON_EQ = 'EQBmn0C-ziiDxxvjpyr-gtmQs76U0eQNUOj9XM0yIufV_fO0';
const TON_RAW = '0:debd442a01d7562dfa3f37c44d9d440e39aa2ef4f9f7a402ed1e3b9c0e389287';
const TRON = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';

describe('cross-chain address format validation', () => {
  it('accepts each family in its own chain', () => {
    expect(isValidAddressForChain('ethereum', EVM)).toBe(true);
    expect(isValidAddressForChain('base', EVM)).toBe(true);
    expect(isValidAddressForChain('polygon', EVM)).toBe(true);
    expect(isValidAddressForChain('solana', SOL)).toBe(true);
    expect(isValidAddressForChain('bitcoin', BTC)).toBe(true);
    expect(isValidAddressForChain('xrp', XRP)).toBe(true);
    expect(isValidAddressForChain('ton', TON_UQ)).toBe(true);
    expect(isValidAddressForChain('ton', TON_EQ)).toBe(true);
    expect(isValidAddressForChain('tron', TRON)).toBe(true);
  });

  it('rejects an address from the wrong family', () => {
    expect(isValidAddressForChain('xrp', EVM)).toBe(false);
    expect(isValidAddressForChain('ethereum', XRP)).toBe(false);
    expect(isValidAddressForChain('solana', BTC)).toBe(false);
    expect(isValidAddressForChain('bitcoin', SOL)).toBe(false);
    expect(isValidAddressForChain('ton', EVM)).toBe(false);
    expect(isValidAddressForChain('tron', EVM)).toBe(false);
    expect(isValidAddressForChain('xrp', 'not-an-address')).toBe(false);
    expect(isValidAddressForChain('ethereum', '0x1234')).toBe(false);
  });

  it('validates TON user-friendly and raw forms only', () => {
    expect(isValidTonAddress(TON_UQ)).toBe(true);
    expect(isValidTonAddress(TON_RAW)).toBe(true);
    expect(isValidTonAddress('0QDevUQqAddWLfo_N8RNnUIOOaou9Pn3pALtHjucDjiSh3EY')).toBe(true);
    expect(isValidTonAddress('kQDevUQqAddWLfo_N8RNnUIOOaou9Pn3pALtHjucDjiSh3EY')).toBe(true);
    expect(isValidTonAddress('TQDevUQqAddWLfo_N8RNnUIOOaou9Pn3pALtHjucDjiSh3EY')).toBe(false);
    expect(isValidTonAddress('UQtoo-short')).toBe(false);
  });
});

describe('TRON Base58Check validation', () => {
  it('accepts a checksummed T… address', () => {
    expect(isValidTronAddress(TRON)).toBe(true);
  });

  it('rejects bad checksums, wrong prefixes and wrong lengths', () => {
    // Flip the last character: the checksum no longer matches.
    const corrupted = `${TRON.slice(0, -1)}${TRON.endsWith('t') ? 'u' : 't'}`;
    expect(isValidTronAddress(corrupted)).toBe(false);
    expect(isValidTronAddress(`A${TRON.slice(1)}`)).toBe(false);
    expect(isValidTronAddress(TRON.slice(0, 33))).toBe(false);
    expect(isValidTronAddress('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed')).toBe(false);
  });
});

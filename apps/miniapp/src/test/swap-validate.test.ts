/**
 * Cross-chain client guards: per-chain address format and provider amount parsing.
 */
import { describe, expect, it } from 'vitest';
import { isValidAddressForChain, isValidTonAddress, parseProviderAmount } from '../swap/validate';

const EVM = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const SOL = 'Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS';
const BTC = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const XRP = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const TON_UQ = 'UQBmn0C-ziiDxxvjpyr-gtmQs76U0eQNUOj9XM0yIufV_fO0';
const TON_RAW = '0:debd442a01d7562dfa3f37c44d9d440e39aa2ef4f9f7a402ed1e3b9c0e389287';

describe('isValidAddressForChain', () => {
  it('accepts each family in its own chain', () => {
    expect(isValidAddressForChain('base', EVM)).toBe(true);
    expect(isValidAddressForChain('solana', SOL)).toBe(true);
    expect(isValidAddressForChain('bitcoin', BTC)).toBe(true);
    expect(isValidAddressForChain('xrp', XRP)).toBe(true);
    expect(isValidAddressForChain('ton', TON_UQ)).toBe(true);
  });

  it('rejects cross-family and malformed addresses', () => {
    expect(isValidAddressForChain('xrp', EVM)).toBe(false);
    expect(isValidAddressForChain('ethereum', XRP)).toBe(false);
    expect(isValidAddressForChain('solana', BTC)).toBe(false);
    expect(isValidAddressForChain('bitcoin', SOL)).toBe(false);
    expect(isValidAddressForChain('ton', EVM)).toBe(false);
    expect(isValidAddressForChain('ethereum', '0x1234')).toBe(false);
  });

  it('validates TON user-friendly and raw forms only', () => {
    expect(isValidTonAddress(TON_UQ)).toBe(true);
    expect(isValidTonAddress(TON_RAW)).toBe(true);
    expect(isValidTonAddress('TQDevUQqAddWLfo_N8RNnUIOOaou9Pn3pALtHjucDjiSh3EY')).toBe(false);
  });
});

describe('parseProviderAmount', () => {
  it('parses positive decimals against the asset precision', () => {
    expect(parseProviderAmount('0.002', 18)).toBe('2000000000000000');
    expect(parseProviderAmount('1.8', 6)).toBe('1800000');
    expect(parseProviderAmount('  2  ', 9)).toBe('2000000000');
  });

  it('rejects malformed, zero, negative and over-precise values', () => {
    expect(parseProviderAmount('', 18)).toBeNull();
    expect(parseProviderAmount('0', 18)).toBeNull();
    expect(parseProviderAmount('-1', 18)).toBeNull();
    expect(parseProviderAmount('1e3', 18)).toBeNull();
    expect(parseProviderAmount('1,5', 18)).toBeNull();
    expect(parseProviderAmount('0.0000001', 6)).toBeNull();
    expect(parseProviderAmount('NaN', 6)).toBeNull();
  });
});

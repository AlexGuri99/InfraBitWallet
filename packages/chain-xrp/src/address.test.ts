import { describe, expect, it } from 'vitest';
import { decodeXrpAddress, isValidAddress, xrpAddressFromPublicKey } from './address.js';
import {
  BASE_RESERVE_DROPS,
  MAX_DESTINATION_TAG,
  checkReserve,
  parseDestinationTag,
} from './constants.js';

// XRPL genesis account.
const ADDRESS = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';

describe('XRP classic addresses', () => {
  it('validates the checksum and decodes the 20-byte account id', () => {
    expect(isValidAddress(ADDRESS)).toBe(true);
    expect(decodeXrpAddress(ADDRESS)?.length).toBe(20);
  });

  it('rejects bad checksums, wrong prefixes and malformed input', () => {
    for (const value of [
      'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTi',
      'xHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
      ADDRESS.toLowerCase(),
      '',
      'not-an-xrp-address',
    ]) {
      expect(isValidAddress(value)).toBe(false);
    }
  });

  it('encodes a classic address from a compressed public key', () => {
    const publicKey = '0330e7fc9d56bb25d6893ba3f317ae5bce6b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b';
    const address = xrpAddressFromPublicKey(publicKey);
    expect(isValidAddress(address)).toBe(true);
  });
});

describe('Destination Tag bounds', () => {
  it('accepts unsigned 32-bit integers', () => {
    expect(parseDestinationTag('0')).toBe(0);
    expect(parseDestinationTag('42')).toBe(42);
    expect(parseDestinationTag(String(MAX_DESTINATION_TAG))).toBe(MAX_DESTINATION_TAG);
    expect(parseDestinationTag(undefined)).toBeUndefined();
    expect(parseDestinationTag('')).toBeUndefined();
  });

  it('rejects negative, fractional and out-of-range tags', () => {
    for (const value of ['-1', '1.5', 'abc', String(MAX_DESTINATION_TAG + 1)]) {
      expect(() => parseDestinationTag(value)).toThrow('INVALID_DESTINATION_TAG');
    }
  });
});

describe('account reserve', () => {
  it('rejects spending below the 1 XRP base reserve', () => {
    expect(() =>
      checkReserve({
        balanceDrops: 1_500_000n,
        amountDrops: 1_000_000n,
        feeDrops: 10n,
        recipientActivated: true,
      }),
    ).toThrow('INSUFFICIENT_RESERVE');
    expect(
      checkReserve({
        balanceDrops: 3_000_000n,
        amountDrops: 1_000_000n,
        feeDrops: 10n,
        recipientActivated: true,
      }).ok,
    ).toBe(true);
  });

  it('warns when an unactivated recipient receives less than 1 XRP', () => {
    const result = checkReserve({
      balanceDrops: 5_000_000n,
      amountDrops: BASE_RESERVE_DROPS / 2n,
      feeDrops: 10n,
      recipientActivated: false,
    });
    expect(result.warnings[0]).toMatch(/not activated/);
  });
});

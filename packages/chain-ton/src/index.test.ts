/**
 * P2a: pure TON read helpers — BigInt formatting, testnet address selection, comment
 * neutralization and spam filtering.
 */
import { describe, it, expect } from 'vitest';
import {
  formatDecimal,
  formatDecimalShort,
  parseDecimal,
  formatUsd,
  formatChange,
  truncateAddress,
  neutralizeComment,
  commentHasLink,
  filterActivity,
  tonAddressForNetwork,
  isTestnetUserFriendlyAddress,
  isProbablyTonAddress,
  normalizeTokenSymbol,
  TON_NETWORK_GLOBAL_ID,
  tonNetworkGlobalId,
  type TonActivityItem,
} from './index.js';

const FORMS = {
  raw: '0:debd442a01d7562dfa3f37c44d9d420e39aa2ef4f9f7a402ed1e3b9c0e389287',
  bounceable: 'EQDevUQqAddWLfo_N8RNnUIOOaou9Pn3pALtHjucDjiShaVv',
  nonBounceable: 'UQDevUQqAddWLfo_N8RNnUIOOaou9Pn3pALtHjucDjiShaVv',
  testnetBounceable: 'kQDevUQqAddWLfo_N8RNnUIOOaou9Pn3pALtHjucDjiShhZ',
  testnetNonBounceable: '0QDevUQqAddWLfo_N8RNnUIOOaou9Pn3pALtHjucDjiSh3EY',
};

function item(overrides: Partial<TonActivityItem> = {}): TonActivityItem {
  return {
    id: '1',
    direction: 'in',
    standard: 'native',
    symbol: 'TON',
    decimals: 9,
    amountRaw: '2000000000',
    amount: '2',
    counterparty: 'UQ…',
    timestamp: 1_700_000_000,
    feeRaw: '0',
    fee: '0',
    status: 'ok',
    hash: 'abc=',
    comment: null,
    isScam: false,
    ...overrides,
  };
}

describe('BigInt decimal formatting', () => {
  it.each([
    ['0', 9, '0'],
    ['1', 9, '0.000000001'],
    ['1000000000', 9, '1'],
    ['1234567890', 9, '1.23456789'],
    ['1234567890000', 9, '1234.56789'],
    ['500', 3, '0.5'],
    ['1000000', 6, '1'],
    ['-1500000000', 9, '-1.5'],
    ['9007199254740993', 9, '9007199.254740993'],
  ])('%s with %i decimals -> %s', (raw, decimals, expected) => {
    expect(formatDecimal(raw, decimals)).toBe(expected);
  });

  it('formats compact hero amounts with at most 4 decimals (truncated)', () => {
    expect(formatDecimalShort('3999999979', 9, 4)).toBe('3.9999');
    expect(formatDecimalShort('1500000000', 9, 4)).toBe('1.5');
    expect(formatDecimalShort('49933333', 9, 4)).toBe('0.0499');
    expect(formatDecimalShort('1', 9, 4)).toBe('0');
    expect(formatDecimalShort('-1500000000', 9, 4)).toBe('-1.5');
    expect(formatDecimalShort('1234567890', 9, 9)).toBe('1.23456789');
  });

  it('pins the V5R1 network global ids (testnet address hash differs from mainnet)', () => {
    expect(TON_NETWORK_GLOBAL_ID).toEqual({ mainnet: -239, testnet: -3 });
    expect(tonNetworkGlobalId('testnet')).toBe(-3);
    expect(tonNetworkGlobalId('mainnet')).toBe(-239);
  });

  it('parses decimal strings exactly and rejects over-precision', () => {
    expect(parseDecimal('1.5', 9)).toBe(1500000000n);
    expect(parseDecimal('1.2345678912', 9)).toBeNull();
    expect(parseDecimal('abc', 9)).toBeNull();
    expect(parseDecimal('0', 9)).toBe(0n);
  });

  it('formats USD and 24h change', () => {
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(1234.5)).toBe('$1,234.50');
    expect(formatUsd(null)).toBe('$0.00');
    expect(formatUsd(Number.NaN)).toBe('$0.00');
    expect(formatChange(3.05)).toBe('+3.05%');
    expect(formatChange(-4.48)).toBe('-4.48%');
    expect(formatChange(null)).toBe('0.00%');
  });

  it('truncates addresses without echoing the middle', () => {
    expect(truncateAddress('0QDevUQqAddWLfo_N8RNnUIOOaou9Pn3pALtHjucDjiSh3EY')).toBe('0QDe…h3EY');
    expect(truncateAddress('short')).toBe('short');
  });
});

describe('network-aware TON addresses', () => {
  it('selects testnet 0Q/kQ by default and mainnet UQ/EQ otherwise', () => {
    expect(tonAddressForNetwork(FORMS, 'testnet')).toBe(FORMS.testnetNonBounceable);
    expect(tonAddressForNetwork(FORMS, 'testnet', true)).toBe(FORMS.testnetBounceable);
    expect(tonAddressForNetwork(FORMS, 'mainnet')).toBe(FORMS.nonBounceable);
    expect(tonAddressForNetwork(FORMS, 'mainnet', true)).toBe(FORMS.bounceable);
  });

  it('detects testnet user-friendly prefixes and plausible addresses', () => {
    expect(isTestnetUserFriendlyAddress(FORMS.testnetNonBounceable)).toBe(true);
    expect(isTestnetUserFriendlyAddress(FORMS.testnetBounceable)).toBe(true);
    expect(isTestnetUserFriendlyAddress(FORMS.nonBounceable)).toBe(false);
    expect(isTestnetUserFriendlyAddress(FORMS.raw)).toBe(false);
    expect(isProbablyTonAddress(FORMS.raw)).toBe(true);
    expect(isProbablyTonAddress(FORMS.testnetNonBounceable)).toBe(true);
    expect(isProbablyTonAddress('not an address')).toBe(false);
  });
});

describe('comment neutralization and spam filtering', () => {
  it('removes URLs, control characters and caps length', () => {
    expect(neutralizeComment('Claim at https://scam.example/airdrop now')).toBe(
      'Claim at [link removed] now',
    );
    expect(neutralizeComment('visit www.bad.example')).toBe('visit [link removed]');
    expect(neutralizeComment('a\u0000b\u001fc')).toBe('a b c');
    expect(neutralizeComment('   ')).toBeNull();
    expect(neutralizeComment(null)).toBeNull();
    const long = neutralizeComment('x'.repeat(500));
    expect(long?.length).toBeLessThanOrEqual(201);
    expect(commentHasLink('https://scam')).toBe(true);
    expect(commentHasLink('hello')).toBe(false);
  });

  it('filters zero-value dust and scam items, and neutralizes comments', () => {
    const items = [
      item({ id: 'keep', comment: 'pay https://scam' }),
      item({ id: 'dust', amountRaw: '0', amount: '0' }),
      item({ id: 'scam', isScam: true }),
    ];
    const out = filterActivity(items);
    expect(out.map((entry) => entry.id)).toEqual(['keep']);
    expect(out[0]?.comment).toBe('pay [link removed]');
  });

  it('keeps bounced/refund items but preserves the flag', () => {
    const out = filterActivity([
      item({
        id: 'bounce',
        direction: 'out',
        amountRaw: '49933333',
        amount: '0.049933333',
        isBounce: true,
      }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]?.isBounce).toBe(true);
  });
});

describe('symbol normalization', () => {
  it('collapses the STON.fi/TonAPI USD₮ label onto USDT', () => {
    expect(normalizeTokenSymbol('USD₮')).toBe('USDT');
    expect(normalizeTokenSymbol(' usd₮ ')).toBe('USDT');
    expect(normalizeTokenSymbol('usdt')).toBe('USDT');
    expect(normalizeTokenSymbol('USDC')).toBe('USDC');
  });
});

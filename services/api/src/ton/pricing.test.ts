/** Jetton USD pricing, total aggregation and spoofed-native detection. */
import { describe, expect, it } from 'vitest';
import { buildPortfolio } from './normalize.js';
import { jettonAsset } from './token-registry.js';

const NATIVE = '0:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const USDT = '0:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const FAKE_GRAM = '0:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';

const META = (symbol: string, decimals: number) => ({
  symbol,
  name: symbol,
  decimals,
  isScam: false,
});

describe('jetton pricing', () => {
  it('multiplies balance by the provider price and flags spoofed native names', () => {
    const priced = jettonAsset(USDT, '289000', META('USD₮', 6), undefined, 0.999335);
    expect(priced.usdValue).toBeCloseTo(0.2888, 4);

    const unpriced = jettonAsset(USDT, '289000', META('USD₮', 6));
    expect(unpriced.usdValue).toBeNull();

    const spoof = jettonAsset(FAKE_GRAM, '1000000000', META('GRAM', 9), undefined, 1);
    expect(spoof.isScam).toBe(true);
  });

  it('includes priced jettons in the portfolio total', () => {
    const portfolio = buildPortfolio({
      address: NATIVE,
      network: 'mainnet',
      status: 'active',
      balanceRaw: '855067165',
      jettonWallets: [{ address: FAKE_GRAM, jetton: USDT, balanceRaw: '289000' }],
      metadata: { [USDT]: META('USD₮', 6) },
      price: { usd: 1, change24h: 0 },
      jettonPrices: new Map([[USDT, 0.999335]]),
      updatedAt: 0,
    });
    expect(portfolio.assets[0]?.usdValue).toBeCloseTo(0.855067165, 6);
    expect(portfolio.assets[1]?.usdValue).toBeCloseTo(0.2888, 4);
    expect(portfolio.totalUsd).toBeCloseTo(1.1439, 3);
  });
});

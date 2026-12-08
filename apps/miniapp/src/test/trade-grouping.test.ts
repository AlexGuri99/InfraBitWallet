/**
 * Trade picker order: grouped by canonical coin, ranked by market volume (TON first), with the
 * multi-chain variants of each coin ordered by chain depth. `USD₮ · ton` and `USDT · bsc` must
 * land in the same group.
 */
import { describe, expect, it } from 'vitest';
import { groupTradeAssets, orderedTradeAssets } from '../ui/trade-asset-groups';
import type { SwapAssetOption, SwapChainKey } from '../swap/assets';

function asset(
  chain: SwapChainKey,
  symbol: string,
  overrides: Partial<SwapAssetOption> = {},
): SwapAssetOption {
  const key = `${chain}:${symbol.toLowerCase()}:${overrides.balanceRaw ?? '1'}`;
  return {
    swapId: key,
    key,
    chain,
    symbol,
    decimals: chain === 'ton' ? 6 : 18,
    balanceRaw: '1000000',
    usdValue: null,
    assetId: 'native',
    address: 'addr',
    crossChain: true,
    ...overrides,
  };
}

const ALL: SwapAssetOption[] = [
  asset('polygon', 'POL'),
  asset('solana', 'SOL'),
  asset('bitcoin', 'BTC'),
  asset('xrp', 'XRP'),
  asset('tron', 'TRX'),
  asset('bsc', 'BNB'),
  asset('tron', 'USDT'),
  asset('bsc', 'USDT'),
  asset('ethereum', 'USDT'),
  asset('solana', 'USDT'),
  asset('ton', 'USD₮', { assetId: '0:usdt' }),
  asset('ton', 'TON', { assetId: 'native', decimals: 9 }),
  asset('arbitrum', 'ETH'),
  asset('base', 'ETH'),
  asset('ethereum', 'ETH'),
  asset('arbitrum', 'USDC'),
  asset('base', 'USDC'),
  asset('ethereum', 'USDC'),
];

describe('groupTradeAssets', () => {
  it('orders coin groups by market volume with the TON ecosystem first', () => {
    const coins = groupTradeAssets(ALL).map((group) => group.coin);
    expect(coins).toEqual(['TON', 'USDT', 'BTC', 'USDC', 'ETH', 'SOL', 'XRP', 'BNB', 'TRX', 'POL']);
  });

  it('groups USD₮ on TON with every USDT and orders chains by depth', () => {
    const usdt = groupTradeAssets(ALL).find((group) => group.coin === 'USDT');
    expect(usdt?.assets.map((entry) => `${entry.symbol}·${entry.chain}`)).toEqual([
      'USD₮·ton',
      'USDT·tron',
      'USDT·ethereum',
      'USDT·bsc',
      'USDT·solana',
    ]);
  });

  it('orders USDC and ETH by chain depth', () => {
    const groups = groupTradeAssets(ALL);
    expect(groups.find((group) => group.coin === 'USDC')?.assets.map((e) => e.chain)).toEqual([
      'ethereum',
      'base',
      'arbitrum',
    ]);
    expect(groups.find((group) => group.coin === 'ETH')?.assets.map((e) => e.chain)).toEqual([
      'ethereum',
      'base',
      'arbitrum',
    ]);
  });

  it('never drops an unranked coin: it is appended alphabetically', () => {
    const extra = [asset('ton', 'TSTON'), asset('ton', 'NOT')];
    const coins = groupTradeAssets([...ALL, ...extra]).map((group) => group.coin);
    expect(coins.slice(10)).toEqual(['NOT', 'TSTON']);
    expect(orderedTradeAssets([...ALL, ...extra])).toHaveLength(ALL.length + 2);
  });
});

/**
 * Trade pair defaults: canonical USDT by address (STON.fi may label it USD₮), never the sell
 * side, and a safe fallback for pairs without USDT.
 */
import { describe, expect, it } from 'vitest';
import { MAINNET_USDT_ADDRESS, pickDefaultAsk } from '../ui/trade-defaults';
import type { SwapAssetPayload } from '../ton/api';

const JETTON_A = '0:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const JETTON_B = '0:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';

function asset(overrides: Partial<SwapAssetPayload> & { id: string }): SwapAssetPayload {
  return {
    symbol: 'JET',
    name: 'Jetton',
    decimals: 9,
    kind: 'jetton',
    contractAddress: overrides.id,
    imageUrl: null,
    verified: true,
    ...overrides,
  };
}

const NATIVE: SwapAssetPayload = {
  id: 'native',
  symbol: 'GRAM',
  name: 'Gram',
  decimals: 9,
  kind: 'native',
  contractAddress: 'EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c',
  imageUrl: null,
  verified: true,
};

describe('pickDefaultAsk', () => {
  it('prefers canonical USDT by address even when labelled USD₮', () => {
    const usdt = asset({
      id: MAINNET_USDT_ADDRESS,
      contractAddress: MAINNET_USDT_ADDRESS,
      symbol: 'USD₮',
      name: 'Tether USD',
      decimals: 6,
    });
    // A decoy that sorts first and carries the plain USDT symbol.
    const decoy = asset({ id: JETTON_A, symbol: 'USDT' });
    expect(pickDefaultAsk([NATIVE, decoy, usdt], 'native')).toBe(usdt);
  });

  it('falls back to the USDT symbol when the canonical address is absent', () => {
    const symbolMatch = asset({ id: JETTON_A, symbol: 'USDT' });
    const other = asset({ id: JETTON_B, symbol: 'DOGE' });
    expect(pickDefaultAsk([NATIVE, other, symbolMatch], 'native')).toBe(symbolMatch);
  });

  it('never defaults to the same asset on both sides', () => {
    const usdt = asset({
      id: MAINNET_USDT_ADDRESS,
      contractAddress: MAINNET_USDT_ADDRESS,
      symbol: 'USD₮',
    });
    const other = asset({ id: JETTON_A, symbol: 'TON' });
    const picked = pickDefaultAsk([NATIVE, usdt, other], MAINNET_USDT_ADDRESS);
    expect(picked).not.toBeNull();
    expect(picked?.id).not.toBe(MAINNET_USDT_ADDRESS);
    expect(picked).toBe(other);
  });

  it('returns the first non-native jetton when no stablecoin exists', () => {
    const first = asset({ id: JETTON_A, symbol: 'AAA' });
    const second = asset({ id: JETTON_B, symbol: 'BBB' });
    expect(pickDefaultAsk([NATIVE, first, second], 'native')).toBe(first);
  });

  it('returns null when nothing is swappable', () => {
    expect(pickDefaultAsk([NATIVE], 'native')).toBeNull();
    expect(pickDefaultAsk([], 'native')).toBeNull();
  });
});

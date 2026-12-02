import { describe, expect, it, vi } from 'vitest';
import { findSwapAsset, SWAP_ASSETS } from './assets.js';
import {
  CrossSwapError,
  createCrossSwapOrder,
  getCrossSwapQuote,
  loadCrossSwapConfig,
} from './crosschain.js';
import type { FetchLike } from '../ton/http.js';

const CONFIG = { apiBase: 'https://swap.test', apiKey: 'test-key' };

function response(body: unknown, status = 200): Awaited<ReturnType<FetchLike>> {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

const QUOTE = {
  toAmount: '0.05',
  minAmount: '0.001',
  estimatedTime: 900,
  networkFee: '0.0001',
};

describe('cross-chain asset registry', () => {
  it('covers all nine chains with provider identifiers', () => {
    const chains = new Set(SWAP_ASSETS.map((asset) => asset.chain));
    expect([...chains].sort()).toEqual(
      ['arbitrum', 'base', 'bitcoin', 'bsc', 'ethereum', 'polygon', 'solana', 'ton', 'xrp'].sort(),
    );
    expect(findSwapAsset('btc:native')?.providerCurrency).toBe('btc');
    expect(findSwapAsset('evm:base:native')?.providerNetwork).toBe('base');
    expect(findSwapAsset('unknown:native')).toBeUndefined();
  });
});

describe('loadCrossSwapConfig', () => {
  it('defaults the base and only uses a non-empty key', () => {
    expect(loadCrossSwapConfig({}).apiBase).toBe('https://api.changenow.io');
    expect(loadCrossSwapConfig({}).apiKey).toBeUndefined();
    const configured = loadCrossSwapConfig({
      SWAP_API_BASE: 'https://swap.example/',
      SWAP_API_KEY: 'k',
    });
    expect(configured.apiBase).toBe('https://swap.example');
    expect(configured.apiKey).toBe('k');
  });
});

describe('getCrossSwapQuote', () => {
  it('requests the provider with mapped currencies and normalizes the quote', async () => {
    const fetchImpl = vi.fn((url: string) => {
      const parsed = new URL(url);
      expect(parsed.pathname).toBe('/v2/exchange/estimated-amount');
      expect(parsed.searchParams.get('fromCurrency')).toBe('btc');
      expect(parsed.searchParams.get('toCurrency')).toBe('xrp');
      expect(parsed.searchParams.get('fromNetwork')).toBe('btc');
      expect(parsed.searchParams.get('toNetwork')).toBe('xrp');
      expect(parsed.searchParams.get('fromAmount')).toBe('0.01');
      expect(parsed.searchParams.get('api_key')).toBe('test-key');
      return Promise.resolve(response(QUOTE));
    });
    const quote = await getCrossSwapQuote(
      { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '1000000' },
      { config: CONFIG, fetchImpl },
    );
    expect(quote.provider).toBe('changenow');
    expect(quote.toAmountRaw).toBe('50000');
    expect(quote.toAmount).toBe('0.05');
    expect(quote.minAmountRaw).toBe('100000');
    expect(quote.networkFeeRaw).toBe('10000');
    expect(quote.rate).toBeCloseTo(5, 9);
    expect(quote.estimatedTimeSeconds).toBe(900);
  });

  it('fails closed without an API key and never calls the provider', async () => {
    const fetchImpl = vi.fn();
    await expect(
      getCrossSwapQuote(
        { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '1' },
        { config: { apiBase: 'https://swap.test' }, fetchImpl },
      ),
    ).rejects.toMatchObject({ code: 'swap_unavailable', reason: 'not_configured' });
    expect(fetchImpl).toHaveBeenCalledTimes(0);
  });

  it('rejects same-asset and unknown-asset pairs', async () => {
    await expect(
      getCrossSwapQuote(
        { fromAsset: 'btc:native', toAsset: 'btc:native', fromAmountRaw: '1' },
        { config: CONFIG },
      ),
    ).rejects.toMatchObject({ code: 'invalid_request', reason: 'same_asset' });
    await expect(
      getCrossSwapQuote(
        { fromAsset: 'doge:native', toAsset: 'xrp:native', fromAmountRaw: '1' },
        { config: CONFIG },
      ),
    ).rejects.toBeInstanceOf(CrossSwapError);
  });

  it('maps provider failures and empty quotes to swap_unavailable', async () => {
    await expect(
      getCrossSwapQuote(
        { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '1' },
        {
          config: CONFIG,
          fetchImpl: () => Promise.resolve(response({}, 500)),
        },
      ),
    ).rejects.toMatchObject({ code: 'swap_unavailable' });
    await expect(
      getCrossSwapQuote(
        { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '1' },
        {
          config: CONFIG,
          fetchImpl: () => Promise.resolve(response({ toAmount: '0' })),
        },
      ),
    ).rejects.toMatchObject({ code: 'swap_unavailable', reason: 'no_quote' });
  });
});

describe('createCrossSwapOrder', () => {
  it('creates an order with the payout address and returns the payin details', async () => {
    const fetchImpl = vi.fn((_url: string, init?: Parameters<FetchLike>[1]) => {
      expect(init?.method).toBe('POST');
      const body = JSON.parse(init?.body ?? '{}') as Record<string, unknown>;
      expect(body['fromCurrency']).toBe('eth');
      expect(body['fromNetwork']).toBe('base');
      expect(body['toCurrency']).toBe('xrp');
      expect(body['fromAmount']).toBe('0.01');
      expect(body['address']).toBe('rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe');
      expect(body['api_key']).toBe('test-key');
      return Promise.resolve(
        response({
          id: 'order-1',
          payinAddress: '0xdeposit',
          payinExtraId: 'memo-7',
          status: 'new',
        }),
      );
    });
    const order = await createCrossSwapOrder(
      {
        fromAsset: 'evm:base:native',
        toAsset: 'xrp:native',
        fromAmountRaw: '10000000000000000',
        payoutAddress: 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe',
      },
      { config: CONFIG, fetchImpl },
    );
    expect(order).toMatchObject({
      provider: 'changenow',
      id: 'order-1',
      payinAddress: '0xdeposit',
      payinExtraId: 'memo-7',
      status: 'new',
    });
  });

  it('rejects unsafe payout addresses before any provider call', async () => {
    const fetchImpl = vi.fn();
    await expect(
      createCrossSwapOrder(
        {
          fromAsset: 'btc:native',
          toAsset: 'xrp:native',
          fromAmountRaw: '1',
          payoutAddress: '<script>',
        },
        { config: CONFIG, fetchImpl },
      ),
    ).rejects.toMatchObject({ code: 'invalid_request', reason: 'invalid_payout_address' });
    expect(fetchImpl).toHaveBeenCalledTimes(0);
  });
});

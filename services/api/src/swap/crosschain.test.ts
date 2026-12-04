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

  it('classifies a 400 "deposit_too_small" rejection as amount_too_small with minAmount', async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(response({ error: 'deposit_too_small', minAmount: '0.002' }, 400)),
    );
    await expect(
      getCrossSwapQuote(
        { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '2000' },
        { config: CONFIG, fetchImpl },
      ),
    ).rejects.toMatchObject({
      code: 'amount_too_small',
      reason: 'amount_too_small',
      details: { minAmount: '0.002' },
    });
  });

  it('looks up the provider minimum when the rejection omits minAmount', async () => {
    const fetchImpl = vi.fn((url: string) =>
      Promise.resolve(
        url.includes('/min-amount')
          ? response({ minAmount: '0.003' })
          : response({ error: 'out_of_range' }, 422),
      ),
    );
    await expect(
      getCrossSwapQuote(
        { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '3000' },
        { config: CONFIG, fetchImpl },
      ),
    ).rejects.toMatchObject({
      code: 'amount_too_small',
      details: { minAmount: '0.003' },
    });
    expect(fetchImpl.mock.calls.some(([url]) => url.includes('/min-amount'))).toBe(true);
  });

  it('keeps amount_too_small without minAmount when the min-amount lookup fails', async () => {
    const fetchImpl = vi.fn((url: string) =>
      Promise.resolve(
        url.includes('/min-amount')
          ? response({}, 500)
          : response({ error: 'deposit_too_small' }, 400),
      ),
    );
    await expect(
      getCrossSwapQuote(
        { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '4000' },
        { config: CONFIG, fetchImpl },
      ),
    ).rejects.toMatchObject({ code: 'amount_too_small', details: {} });
  });

  it('classifies a max-amount rejection as amount_too_large', async () => {
    await expect(
      getCrossSwapQuote(
        { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '5000' },
        {
          config: CONFIG,
          fetchImpl: () =>
            Promise.resolve(response({ error: 'amount_exceeds_limit', maxAmount: '1.5' }, 400)),
        },
      ),
    ).rejects.toMatchObject({ code: 'amount_too_large', details: { maxAmount: '1.5' } });
  });

  it('turns a generic dust rejection into amount_too_small using the min-amount lookup', async () => {
    const fetchImpl = vi.fn((url: string) =>
      Promise.resolve(
        url.includes('/min-amount')
          ? response({ minAmount: '1.8' })
          : response({ error: 'pair_is_inactive' }, 400),
      ),
    );
    await expect(
      getCrossSwapQuote(
        { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '100000' },
        { config: CONFIG, fetchImpl },
      ),
    ).rejects.toMatchObject({
      code: 'amount_too_small',
      reason: 'amount_too_small',
      details: { minAmount: '1.8' },
    });
    expect(fetchImpl.mock.calls.some(([url]) => url.includes('/min-amount'))).toBe(true);
  });

  it('keeps pair_unavailable when the amount is not below the resolved minimum', async () => {
    const fetchImpl = vi.fn((url: string) =>
      Promise.resolve(
        url.includes('/min-amount')
          ? response({ minAmount: '0.001' })
          : response({ error: 'pair_is_inactive' }, 400),
      ),
    );
    await expect(
      getCrossSwapQuote(
        { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '100000' },
        { config: CONFIG, fetchImpl },
      ),
    ).rejects.toMatchObject({ code: 'pair_unavailable' });
  });

  it('classifies an unsupported pair as pair_unavailable', async () => {
    await expect(
      getCrossSwapQuote(
        { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '6000' },
        {
          config: CONFIG,
          fetchImpl: () => Promise.resolve(response({ error: 'currency_is_not_available' }, 400)),
        },
      ),
    ).rejects.toMatchObject({ code: 'pair_unavailable', reason: 'pair_unavailable' });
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
    ).rejects.toMatchObject({ code: 'swap_unavailable', reason: 'provider_unavailable' });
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
          payinAddress: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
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
      payinAddress: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
      payinExtraId: 'memo-7',
      status: 'new',
    });
  });

  it('rejects a payout address from the wrong chain family', async () => {
    const fetchImpl = vi.fn();
    await expect(
      createCrossSwapOrder(
        {
          fromAsset: 'evm:base:native',
          toAsset: 'xrp:native',
          fromAmountRaw: '10000000000000000',
          // A valid EVM address can never be an XRP payout.
          payoutAddress: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
        },
        { config: CONFIG, fetchImpl },
      ),
    ).rejects.toMatchObject({ code: 'invalid_request', reason: 'invalid_payout_address' });
    expect(fetchImpl).toHaveBeenCalledTimes(0);
  });

  it('fails closed when the provider returns a deposit address for the wrong chain', async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(
        response({ id: 'order-2', payinAddress: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh' }),
      ),
    );
    await expect(
      createCrossSwapOrder(
        {
          fromAsset: 'evm:base:native',
          toAsset: 'xrp:native',
          fromAmountRaw: '10000000000000000',
          payoutAddress: 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe',
        },
        { config: CONFIG, fetchImpl },
      ),
    ).rejects.toMatchObject({ code: 'swap_unavailable', reason: 'invalid_payin_address' });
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

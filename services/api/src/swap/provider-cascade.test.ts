import { describe, expect, it, vi } from 'vitest';
import { createCrossSwapOrder, getCrossSwapQuote } from './crosschain.js';
import type { FetchLike } from '../ton/http.js';

function response(body: unknown, status = 200): Awaited<ReturnType<FetchLike>> {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

describe('provider cascade (ChangeNOW -> SimpleSwap -> Changelly)', () => {
  const CASCADE = {
    apiBase: 'https://cn.test',
    apiKey: 'cn-key',
    simpleSwapBase: 'https://ss.test',
    simpleSwapApiKey: 'ss-key',
  };

  it('falls through to SimpleSwap when ChangeNOW pauses the pair', async () => {
    const fetchImpl = vi.fn((url: string) => {
      const parsed = new URL(url);
      if (parsed.host === 'cn.test') {
        if (parsed.pathname.includes('/estimated-amount')) {
          return Promise.resolve(response({ error: 'pair_is_inactive' }, 400));
        }
        // Min-amount lookup fails: the pause is not a dust rejection.
        return Promise.resolve(response({}, 500));
      }
      expect(parsed.host).toBe('ss.test');
      expect(parsed.pathname).toBe('/v3/estimates');
      expect(parsed.searchParams.get('currency_from')).toBe('ton');
      expect(parsed.searchParams.get('currency_to')).toBe('sol');
      return Promise.resolve(response({ estimated_amount: '2.5' }));
    });

    const quote = await getCrossSwapQuote(
      { fromAsset: 'ton:native', toAsset: 'sol:native', fromAmountRaw: '1000000000' },
      { config: CASCADE, fetchImpl: fetchImpl },
    );
    expect(quote.routeType).toBe('direct');
    expect(quote.provider).toBe('simpleswap');
    expect(quote.toAmountRaw).toBe('2500000000');
    expect(quote.toAmount).toBe('2.5');
    expect(
      (fetchImpl.mock.calls as unknown[][]).some(([url]) =>
        String(url).startsWith('https://ss.test'),
      ),
    ).toBe(true);
  });

  it('skips an unconfigured SimpleSwap key instead of failing', async () => {
    const onlyChangeNow = { apiBase: 'https://cn.test', apiKey: 'cn-key' };
    const fetchImpl = vi.fn(() =>
      Promise.resolve(response({ error: 'currency_is_not_available' }, 400)),
    );
    await expect(
      getCrossSwapQuote(
        { fromAsset: 'ton:native', toAsset: 'sol:native', fromAmountRaw: '1000000000' },
        { config: onlyChangeNow, fetchImpl: fetchImpl },
      ),
    ).rejects.toMatchObject({ code: 'pair_unavailable' });
    // Only the ChangeNOW host was ever called (min-amount lookups included).
    expect(
      (fetchImpl.mock.calls as unknown[][]).every(([url]) =>
        String(url).startsWith('https://cn.test'),
      ),
    ).toBe(true);
  });
});

describe('automated 2-leg routing via USDT', () => {
  const CONFIG_2LEG = { apiBase: 'https://cn.test', apiKey: 'cn-key' };
  const TON_A = '0:debd442a01d7562dfa3f37c44d9d420e39aa2ef4f9f7a402ed1e3b9c0e389287';
  const TON_B = '0:1111111111111111111111111111111111111111111111111111111111111111';
  const SOL_ADDR = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

  function pausedDirectAndLegs(estimate: Record<string, string>): FetchLike {
    return vi.fn((url: string) => {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith('/estimated-amount')) {
        const key = `${parsed.searchParams.get('fromCurrency') ?? ''}:${parsed.searchParams.get('toCurrency') ?? ''}`;
        if (key === 'ton:sol') {
          return Promise.resolve(response({ error: 'pair_is_inactive' }, 400));
        }
        const amount = estimate[key];
        if (amount !== undefined) return Promise.resolve(response({ toAmount: amount }));
      }
      if (parsed.pathname.includes('/min-amount') || parsed.pathname.includes('/range')) {
        return Promise.resolve(response({}, 500));
      }
      return Promise.resolve(response({ error: 'pair_is_inactive' }, 400));
    });
  }

  it('quotes TON -> USDT -> SOL when every direct provider pauses TON -> SOL', async () => {
    const fetchImpl = pausedDirectAndLegs({ 'ton:usdt': '100', 'usdt:sol': '0.5' });
    const quote = await getCrossSwapQuote(
      { fromAsset: 'ton:native', toAsset: 'sol:native', fromAmountRaw: '1000000000' },
      { config: CONFIG_2LEG, fetchImpl },
    );
    expect(quote.routeType).toBe('two_leg');
    expect(quote.bridgeAsset).toBe('USDT');
    expect(quote.provider).toBe('changenow');
    expect(quote.toAmountRaw).toBe('500000000');
    expect(quote.toAmount).toBe('0.5');
    expect(quote.legs).toHaveLength(2);
    expect(quote.legs?.[0]?.toAsset.id).toBe('ton:usdt');
    expect(quote.legs?.[1]?.fromAsset.id).toBe('ton:usdt');
    expect(quote.legs?.[1]?.toAsset.id).toBe('sol:native');
  });

  it('does not invent a 2-leg route when the destination is USDT', async () => {
    const fetchImpl = pausedDirectAndLegs({});
    await expect(
      getCrossSwapQuote(
        { fromAsset: 'ton:native', toAsset: 'tron:usdt', fromAmountRaw: '1000000000' },
        { config: CONFIG_2LEG, fetchImpl },
      ),
    ).rejects.toMatchObject({ code: 'pair_unavailable' });
  });

  it('creates both provider orders and returns a composite 2-leg order', async () => {
    const fetchImpl = vi.fn((url: string, init?: Parameters<FetchLike>[1]) => {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith('/estimated-amount')) {
        expect(parsed.searchParams.get('fromCurrency')).toBe('ton');
        expect(parsed.searchParams.get('toCurrency')).toBe('usdt');
        return Promise.resolve(response({ toAmount: '100' }));
      }
      if (parsed.pathname === '/v2/exchange' && init?.method === 'POST') {
        const body = JSON.parse(init.body ?? '{}') as Record<string, unknown>;
        if (body['toCurrency'] === 'usdt') {
          expect(body['address']).toBe(TON_A);
          return Promise.resolve(response({ id: 'leg1', payinAddress: TON_A, status: 'new' }));
        }
        expect(body['fromCurrency']).toBe('usdt');
        expect(body['toCurrency']).toBe('sol');
        expect(body['address']).toBe(SOL_ADDR);
        return Promise.resolve(
          response({ id: 'leg2', payinAddress: TON_B, payinExtraId: 'memo-2', status: 'new' }),
        );
      }
      return Promise.resolve(response({}, 500));
    }) as unknown as FetchLike;

    const order = await createCrossSwapOrder(
      {
        fromAsset: 'ton:native',
        toAsset: 'sol:native',
        fromAmountRaw: '1000000000',
        payoutAddress: SOL_ADDR,
        routeType: 'two_leg',
        bridgeAddress: TON_A,
      },
      { config: CONFIG_2LEG, fetchImpl },
    );
    expect(order.routeType).toBe('two_leg');
    expect(order.bridgeAsset).toBe('USDT');
    expect(order.id).toBe('leg1+leg2');
    expect(order.payinAddress).toBe(TON_A);
    expect(order.legs).toHaveLength(2);
    expect(order.legs?.[1]?.payinExtraId).toBe('memo-2');
  });

  it('rejects a 2-leg request without a bridge address before any provider call', async () => {
    const fetchImpl = vi.fn();
    await expect(
      createCrossSwapOrder(
        {
          fromAsset: 'ton:native',
          toAsset: 'sol:native',
          fromAmountRaw: '1000000000',
          payoutAddress: SOL_ADDR,
          routeType: 'two_leg',
        },
        { config: CONFIG_2LEG, fetchImpl: fetchImpl },
      ),
    ).rejects.toMatchObject({ code: 'invalid_request', reason: 'missing_bridge_address' });
    expect(fetchImpl).toHaveBeenCalledTimes(0);
  });
});

describe('USD₮ · ton as the sell asset', () => {
  const CONFIG_2LEG = { apiBase: 'https://cn.test', apiKey: 'cn-key' };
  const USDT_BSC = 'evm:bsc:0x55d398326f99059ff775485246999027b3197955';

  it('quotes TON USDT -> USDT on BSC as a direct cross-chain hop', async () => {
    const fetchImpl = vi.fn((url: string) => {
      const parsed = new URL(url);
      expect(parsed.pathname).toBe('/v2/exchange/estimated-amount');
      expect(parsed.searchParams.get('fromCurrency')).toBe('usdt');
      expect(parsed.searchParams.get('fromNetwork')).toBe('ton');
      expect(parsed.searchParams.get('toCurrency')).toBe('usdt');
      expect(parsed.searchParams.get('toNetwork')).toBe('bsc');
      return Promise.resolve(response({ toAmount: '2.5' }));
    });
    const quote = await getCrossSwapQuote(
      { fromAsset: 'ton:usdt', toAsset: USDT_BSC, fromAmountRaw: '1000000' },
      { config: CONFIG_2LEG, fetchImpl },
    );
    expect(quote.routeType).toBe('direct');
    expect(quote.fromAsset.id).toBe('ton:usdt');
    expect(quote.toAsset.id).toBe(USDT_BSC);
    // 6 decimals in, 18 decimals out — never a float.
    expect(quote.toAmountRaw).toBe('2500000000000000000');
    expect(quote.toAmount).toBe('2.5');
  });

  it('skips the redundant USDT -> USDT leg 1 and bridges through another USDT network', async () => {
    const seen: string[] = [];
    const fetchImpl = vi.fn((url: string) => {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith('/estimated-amount')) {
        const key = [
          parsed.searchParams.get('fromCurrency'),
          parsed.searchParams.get('fromNetwork'),
          parsed.searchParams.get('toCurrency'),
          parsed.searchParams.get('toNetwork'),
        ].join('/');
        seen.push(key);
        if (key === 'usdt/ton/usdt/trx') return Promise.resolve(response({ toAmount: '2' }));
        if (key === 'usdt/trx/btc/btc') return Promise.resolve(response({ toAmount: '0.0002' }));
        if (key === 'usdt/ton/btc/btc') {
          return Promise.resolve(response({ error: 'pair_is_inactive' }, 400));
        }
      }
      if (parsed.pathname.includes('/min-amount') || parsed.pathname.includes('/range')) {
        return Promise.resolve(response({}, 500));
      }
      return Promise.resolve(response({ error: 'pair_is_inactive' }, 400));
    });

    const quote = await getCrossSwapQuote(
      { fromAsset: 'ton:usdt', toAsset: 'btc:native', fromAmountRaw: '1000000' },
      { config: CONFIG_2LEG, fetchImpl },
    );
    expect(quote.routeType).toBe('two_leg');
    expect(quote.bridgeAsset).toBe('USDT');
    expect(quote.legs).toHaveLength(2);
    expect(quote.legs?.[0]).toMatchObject({
      fromAsset: { id: 'ton:usdt' },
      toAsset: { id: 'tron:usdt' },
    });
    expect(quote.legs?.[1]).toMatchObject({
      fromAsset: { id: 'tron:usdt' },
      toAsset: { id: 'btc:native' },
    });
    // The TON USDT sell asset is never swapped for itself: no `usdt/ton -> usdt/ton` request.
    expect(seen).not.toContain('usdt/ton/usdt/ton');
  });
});

describe('proactive minimum + universal USDT hub fallback', () => {
  const CONFIG = { apiBase: 'https://cn.test', apiKey: 'cn-key' };
  const USDT_ETH = 'evm:0xdac17f958d2ee523a2206206994597c13d831ec7';
  const USDT_BSC = 'evm:bsc:0x55d398326f99059ff775485246999027b3197955';

  function pairKey(url: URL): string {
    return [
      url.searchParams.get('fromCurrency'),
      url.searchParams.get('fromNetwork'),
      url.searchParams.get('toCurrency'),
      url.searchParams.get('toNetwork'),
    ].join('/');
  }

  it('resolves the provider minimum when a small pair returns no_quote (0.804 TON -> USDT·eth)', async () => {
    const fetchImpl = vi.fn((url: string) => {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith('/estimated-amount')) {
        // A real 200 with no output, then a paused error for the 2-leg probe.
        return Promise.resolve(response({ toAmount: '0' }));
      }
      if (parsed.pathname.endsWith('/min-amount')) {
        return Promise.resolve(response({ minAmount: '1.2' }));
      }
      if (parsed.pathname.endsWith('/range')) return Promise.resolve(response({}, 500));
      return Promise.resolve(response({ error: 'pair_is_inactive' }, 400));
    });

    await expect(
      getCrossSwapQuote(
        { fromAsset: 'ton:native', toAsset: USDT_ETH, fromAmountRaw: '804000000' },
        { config: CONFIG, fetchImpl },
      ),
    ).rejects.toMatchObject({
      code: 'amount_too_small',
      reason: 'amount_too_small',
      details: { minAmount: '1.2' },
    });
    expect(
      (fetchImpl.mock.calls as unknown[][]).some(([url]) => String(url).includes('/min-amount')),
    ).toBe(true);
  });

  it('keeps pair_unavailable when the amount is above the resolved minimum', async () => {
    const fetchImpl = vi.fn((url: string) => {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith('/estimated-amount')) {
        return Promise.resolve(response({ toAmount: '0' }));
      }
      if (parsed.pathname.endsWith('/min-amount')) {
        return Promise.resolve(response({ minAmount: '0.5' }));
      }
      if (parsed.pathname.endsWith('/range')) return Promise.resolve(response({}, 500));
      return Promise.resolve(response({ error: 'pair_is_inactive' }, 400));
    });
    await expect(
      getCrossSwapQuote(
        { fromAsset: 'ton:native', toAsset: USDT_ETH, fromAmountRaw: '804000000' },
        { config: CONFIG, fetchImpl },
      ),
    ).rejects.toMatchObject({ code: 'pair_unavailable' });
  });

  it('bridges through USDT · tron when a direct pair has no provider route', async () => {
    const fetchImpl = vi.fn((url: string) => {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith('/estimated-amount')) {
        const key = pairKey(parsed);
        if (key === 'xrp/xrp/usdt/trx') return Promise.resolve(response({ toAmount: '100' }));
        if (key === 'usdt/trx/sol/sol') return Promise.resolve(response({ toAmount: '2.5' }));
        if (key === 'xrp/xrp/sol/sol') {
          return Promise.resolve(response({ error: 'pair_is_inactive' }, 400));
        }
      }
      if (parsed.pathname.endsWith('/min-amount') || parsed.pathname.endsWith('/range')) {
        return Promise.resolve(response({}, 500));
      }
      return Promise.resolve(response({ error: 'pair_is_inactive' }, 400));
    });

    const quote = await getCrossSwapQuote(
      { fromAsset: 'xrp:native', toAsset: 'sol:native', fromAmountRaw: '10000000' },
      { config: CONFIG, fetchImpl },
    );
    expect(quote.routeType).toBe('two_leg');
    expect(quote.legs?.[0]?.toAsset.id).toBe('tron:usdt');
    expect(quote.legs?.[1]?.fromAsset.id).toBe('tron:usdt');
    expect(quote.toAmount).toBe('2.5');
  });

  it('falls back to USDT · bsc when the TRON hub leg is unavailable', async () => {
    const fetchImpl = vi.fn((url: string) => {
      const parsed = new URL(url);
      if (parsed.pathname.endsWith('/estimated-amount')) {
        const key = pairKey(parsed);
        if (key === 'xrp/xrp/usdt/bsc') return Promise.resolve(response({ toAmount: '100' }));
        if (key === 'usdt/bsc/sol/sol') return Promise.resolve(response({ toAmount: '2' }));
        if (key === 'xrp/xrp/sol/sol') {
          return Promise.resolve(response({ error: 'pair_is_inactive' }, 400));
        }
      }
      if (parsed.pathname.endsWith('/min-amount') || parsed.pathname.endsWith('/range')) {
        return Promise.resolve(response({}, 500));
      }
      return Promise.resolve(response({ error: 'pair_is_inactive' }, 400));
    });

    const quote = await getCrossSwapQuote(
      { fromAsset: 'xrp:native', toAsset: 'sol:native', fromAmountRaw: '10000000' },
      { config: CONFIG, fetchImpl },
    );
    expect(quote.routeType).toBe('two_leg');
    expect(quote.legs?.[0]?.toAsset.id).toBe(USDT_BSC);
    expect(quote.legs?.[1]?.fromAsset.id).toBe(USDT_BSC);
  });
});

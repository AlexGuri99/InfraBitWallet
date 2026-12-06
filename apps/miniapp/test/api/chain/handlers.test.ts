/**
 * Unified `/api/chain/<chain>/<route>` router: dispatch for EVM, Solana, Bitcoin and XRP, shared
 * guard/headers, method checks and the broadcast kill switch. Provider traffic is mocked at the
 * global fetch boundary.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCache } from '@onezerowallet/api';
import chainHandler from '../../../api/chain/[chain]/[route].js';

const EVM_ADDRESS = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const SOL_ADDRESS = 'Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS';
const BTC_ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const XRP_ADDRESS = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';

interface ResponseState {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

function makeResponse(): { state: ResponseState; res: Parameters<typeof chainHandler>[1] } {
  const state: ResponseState = { statusCode: 0, headers: {}, body: '' };
  const res = {
    set statusCode(value: number) {
      state.statusCode = value;
    },
    get statusCode() {
      return state.statusCode;
    },
    setHeader(name: string, value: string) {
      state.headers[name.toLowerCase()] = value;
    },
    end(body = '') {
      state.body = body;
    },
  };
  return { state, res };
}

function json(
  body: unknown,
  status = 200,
): {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
} {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

function mockProviders(): ReturnType<typeof vi.fn> {
  const mock = vi.fn((input: string, init?: { body?: string }) => {
    if (input.startsWith('https://coins.llama.fi/')) {
      return Promise.resolve(
        json({
          coins: {
            'coingecko:ethereum': { price: 2000 },
            'coingecko:bitcoin': { price: 50000 },
            'coingecko:ripple': { price: 2 },
            'solana:So11111111111111111111111111111111111111112': { price: 20 },
            'ethereum:0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48': { price: 1 },
          },
        }),
      );
    }
    let method = '';
    let params: unknown[] = [];
    try {
      const parsed = JSON.parse(init?.body ?? '{}') as { method?: string; params?: unknown[] };
      method = parsed.method ?? '';
      params = parsed.params ?? [];
    } catch {
      // GET provider call with no JSON body.
    }
    if (input.includes('ethereum-rpc.publicnode.com')) {
      const calls = JSON.parse(init?.body ?? '[]') as Array<{ id: number; method: string }>;
      return Promise.resolve(
        json(
          calls.map((call) => ({
            jsonrpc: '2.0',
            id: call.id,
            result: call.method === 'eth_getBalance' ? '0xde0b6b3a7640000' : `0x${'0'.repeat(64)}`,
          })),
        ),
      );
    }
    if (input.includes('api.mainnet-beta.solana.com')) {
      if (method === 'getBalance')
        return Promise.resolve(json({ jsonrpc: '2.0', id: 1, result: { value: 1_500_000_000 } }));
      if (method === 'getTokenAccountsByOwner')
        return Promise.resolve(json({ jsonrpc: '2.0', id: 1, result: { value: [] } }));
      throw new Error(`unexpected sol method ${method}`);
    }
    if (input.startsWith('https://mempool.space/api/address/')) {
      return Promise.resolve(
        json({
          chain_stats: { funded_txo_sum: 100000, spent_txo_sum: 0 },
          mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0 },
        }),
      );
    }
    if (input.includes('xrplcluster.com')) {
      if (method === 'account_info') {
        return Promise.resolve(
          json({ result: { account_data: { Balance: '5000000', Sequence: 1 } } }),
        );
      }
      throw new Error(`unexpected xrp method ${method} ${String(params.length)}`);
    }
    throw new Error(`unexpected fetch ${input}`);
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

beforeEach(() => {
  clearCache();
  vi.stubEnv('EVM_ENABLED_NETWORKS', 'ethereum');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('unified chain router', () => {
  it('serves EVM, Solana, Bitcoin and XRP portfolios with private no-store responses', async () => {
    mockProviders();
    const cases = [
      { chain: 'evm', address: EVM_ADDRESS },
      { chain: 'sol', address: SOL_ADDRESS },
      { chain: 'btc', address: BTC_ADDRESS },
      { chain: 'xrp', address: XRP_ADDRESS },
    ];
    for (const entry of cases) {
      const { state, res } = makeResponse();
      await chainHandler(
        {
          method: 'GET',
          query: { chain: entry.chain, route: 'portfolio', address: entry.address },
        },
        res,
      );
      expect(state.statusCode, entry.chain).toBe(200);
      expect(state.headers['cache-control']).toBe('private, no-store');
    }
  });

  it('rejects malformed addresses per chain without provider calls', async () => {
    const mock = vi.fn();
    vi.stubGlobal('fetch', mock);
    const cases = [
      { chain: 'evm', address: '0x1234' },
      { chain: 'sol', address: 'not-base58' },
      { chain: 'btc', address: 'not-a-bitcoin-address' },
      { chain: 'xrp', address: 'not-an-xrp-address' },
    ];
    for (const entry of cases) {
      const { state, res } = makeResponse();
      await chainHandler(
        {
          method: 'GET',
          query: { chain: entry.chain, route: 'portfolio', address: entry.address },
        },
        res,
      );
      expect(state.statusCode, entry.chain).toBe(400);
      expect(JSON.parse(state.body)).toEqual({ error: 'invalid_address' });
    }
    expect(mock).toHaveBeenCalledTimes(0);
  });

  it('rejects incomplete estimate bodies for every chain', async () => {
    for (const chain of ['evm', 'sol', 'btc', 'xrp']) {
      const { state, res } = makeResponse();
      await chainHandler(
        { method: 'POST', query: { chain, route: 'estimate-fee' }, body: {} },
        res,
      );
      expect(state.statusCode, chain).toBe(400);
      expect(JSON.parse(state.body)).toEqual({ error: 'invalid_request' });
    }
  });

  it('applies the signing kill switch to every broadcast route', async () => {
    vi.stubEnv('SIGNING_DISABLED', 'true');
    const mock = vi.fn();
    vi.stubGlobal('fetch', mock);
    for (const chain of ['evm', 'sol', 'btc', 'xrp']) {
      const { state, res } = makeResponse();
      await chainHandler(
        { method: 'POST', query: { chain, route: 'broadcast' }, body: { rawTransaction: 'x' } },
        res,
      );
      expect(state.statusCode, chain).toBe(503);
      expect(JSON.parse(state.body)).toEqual({ error: 'signing_disabled' });
    }
    expect(mock).toHaveBeenCalledTimes(0);
  });

  it('returns 404 for unknown chains and routes, and 405 for wrong methods', async () => {
    for (const query of [
      { chain: 'doge', route: 'portfolio' },
      { chain: 'evm', route: 'nope' },
      {},
    ]) {
      const { state, res } = makeResponse();
      await chainHandler({ method: 'GET', query }, res);
      expect(state.statusCode).toBe(404);
      expect(JSON.parse(state.body)).toEqual({ error: 'not_found' });
    }
    const { state, res } = makeResponse();
    await chainHandler({ method: 'GET', query: { chain: 'evm', route: 'broadcast' } }, res);
    expect(state.statusCode).toBe(405);
  });
});

describe('TRON routes', () => {
  it('serves the reviewed asset list', async () => {
    const { state, res } = makeResponse();
    await chainHandler({ method: 'GET', query: { chain: 'tron', route: 'assets' } }, res);
    expect(state.statusCode).toBe(200);
    const body = JSON.parse(state.body) as { assets: Array<{ symbol: string }> };
    expect(body.assets.map((asset) => asset.symbol)).toEqual(['TRX', 'USDT']);
  });

  it('returns 200 with an empty list for an unactivated TRON address', async () => {
    // TronGrid answers 404 (native) / 400 (TRC-20) for an address with no history yet.
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(url.includes('/transactions/trc20') ? json({}, 404) : json({}, 400)),
      ),
    );
    const { state, res } = makeResponse();
    await chainHandler(
      {
        method: 'GET',
        query: { chain: 'tron', route: 'activity', address: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' },
      },
      res,
    );
    expect(state.statusCode).toBe(200);
    expect(JSON.parse(state.body)).toEqual({ items: [] });
  });

  it('rejects an invalid TRON address before any upstream call', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const { state, res } = makeResponse();
    await chainHandler(
      { method: 'GET', query: { chain: 'tron', route: 'portfolio', address: '0xabc' } },
      res,
    );
    expect(state.statusCode).toBe(400);
    expect(JSON.parse(state.body)).toEqual({ error: 'invalid_address' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses to broadcast while signing is disabled', async () => {
    vi.stubEnv('SIGNING_DISABLED', 'true');
    const { state, res } = makeResponse();
    await chainHandler(
      {
        method: 'POST',
        query: { chain: 'tron', route: 'broadcast' },
        body: {
          signed: { signature: ['ab'.repeat(65)] },
          txID: 'e'.repeat(64),
          raw_data_hex: '0a',
        },
      },
      res,
    );
    expect(state.statusCode).toBe(503);
    expect(JSON.parse(state.body)).toEqual({ error: 'signing_disabled' });
  });
});

describe('cross-chain swap routes', () => {
  it('returns 503 swap_unavailable when the provider is not configured', async () => {
    const { state, res } = makeResponse();
    await chainHandler(
      {
        method: 'POST',
        query: { chain: 'swap', route: 'quote' },
        body: { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '1000' },
      },
      res,
    );
    expect(state.statusCode).toBe(503);
    expect(JSON.parse(state.body)).toMatchObject({
      error: 'swap_unavailable',
      reason: 'not_configured',
    });
  });

  it('rejects incomplete quote/create bodies', async () => {
    for (const route of ['quote', 'create']) {
      const { state, res } = makeResponse();
      await chainHandler({ method: 'POST', query: { chain: 'swap', route }, body: {} }, res);
      expect(state.statusCode).toBe(400);
      expect(JSON.parse(state.body)).toEqual({ error: 'invalid_request' });
    }
  });

  it('refuses to create an order while signing is disabled', async () => {
    vi.stubEnv('SIGNING_DISABLED', 'true');
    const { state, res } = makeResponse();
    await chainHandler(
      {
        method: 'POST',
        query: { chain: 'swap', route: 'create' },
        body: {
          fromAsset: 'btc:native',
          toAsset: 'xrp:native',
          fromAmountRaw: '1000',
          payoutAddress: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
        },
      },
      res,
    );
    expect(state.statusCode).toBe(503);
    expect(JSON.parse(state.body)).toEqual({ error: 'signing_disabled' });
  });

  it('forwards a provider minimum as HTTP 400 amount_too_small with minAmount', async () => {
    vi.stubEnv('SWAP_API_BASE', 'https://swap.test');
    vi.stubEnv('SWAP_API_KEY', 'key');
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json({ error: 'deposit_too_small', minAmount: '0.002' }, 400))),
    );
    const { state, res } = makeResponse();
    await chainHandler(
      {
        method: 'POST',
        query: { chain: 'swap', route: 'quote' },
        body: { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '20000' },
      },
      res,
    );
    expect(state.statusCode).toBe(400);
    expect(JSON.parse(state.body)).toEqual({
      error: 'amount_too_small',
      reason: 'amount_too_small',
      minAmount: '0.002',
    });
  });

  it('resolves a dust rejection into 400 amount_too_small with the provider minimum', async () => {
    vi.stubEnv('SWAP_API_BASE', 'https://swap.test');
    vi.stubEnv('SWAP_API_KEY', 'key');
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          url.includes('/min-amount')
            ? json({ minAmount: '1.8' })
            : json({ error: 'pair_is_inactive' }, 400),
        ),
      ),
    );
    const { state, res } = makeResponse();
    await chainHandler(
      {
        method: 'POST',
        query: { chain: 'swap', route: 'quote' },
        body: { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '50000' },
      },
      res,
    );
    expect(state.statusCode).toBe(400);
    expect(JSON.parse(state.body)).toEqual({
      error: 'amount_too_small',
      reason: 'amount_too_small',
      minAmount: '1.8',
    });
  });

  it('forwards an unsupported pair as HTTP 400 pair_unavailable', async () => {
    vi.stubEnv('SWAP_API_BASE', 'https://swap.test');
    vi.stubEnv('SWAP_API_KEY', 'key');
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json({ error: 'currency_is_not_available' }, 400))),
    );
    const { state, res } = makeResponse();
    await chainHandler(
      {
        method: 'POST',
        query: { chain: 'swap', route: 'quote' },
        body: { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '30000' },
      },
      res,
    );
    expect(state.statusCode).toBe(400);
    expect(JSON.parse(state.body)).toMatchObject({
      error: 'pair_unavailable',
      reason: 'pair_unavailable',
    });
  });

  it('keeps an upstream 5xx as HTTP 503 swap_unavailable', async () => {
    vi.stubEnv('SWAP_API_BASE', 'https://swap.test');
    vi.stubEnv('SWAP_API_KEY', 'key');
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(json({ error: 'internal' }, 503))),
    );
    const { state, res } = makeResponse();
    await chainHandler(
      {
        method: 'POST',
        query: { chain: 'swap', route: 'quote' },
        body: { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '40000' },
      },
      res,
    );
    expect(state.statusCode).toBe(503);
    expect(JSON.parse(state.body)).toEqual({
      error: 'swap_unavailable',
      reason: 'provider_unavailable',
    });
  });

  it('quotes through the provider when configured', async () => {
    vi.stubEnv('SWAP_API_BASE', 'https://swap.test');
    vi.stubEnv('SWAP_API_KEY', 'key');
    const mock = vi.fn(() =>
      Promise.resolve(
        json({ toAmount: '0.05', minAmount: '0.001', estimatedTime: 600, networkFee: '0.0001' }),
      ),
    );
    vi.stubGlobal('fetch', mock);
    const { state, res } = makeResponse();
    await chainHandler(
      {
        method: 'POST',
        query: { chain: 'swap', route: 'quote' },
        body: { fromAsset: 'btc:native', toAsset: 'xrp:native', fromAmountRaw: '1000000' },
      },
      res,
    );
    expect(state.statusCode).toBe(200);
    const body = JSON.parse(state.body) as { toAmount: string; provider: string };
    expect(body.provider).toBe('changenow');
    expect(body.toAmount).toBe('0.05');
    const calledUrl = String(mock.mock.calls[0]?.[0]);
    expect(calledUrl).toContain('/v2/exchange/estimated-amount');
    expect(calledUrl).toContain('api_key=key');
  });
});

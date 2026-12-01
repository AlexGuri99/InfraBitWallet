/**
 * Vercel route adapters for `/api/evm/*`: method checks, address validation, fail-closed
 * activity without an explorer key, private no-store responses and the operator kill switch.
 * Provider traffic is mocked at the global fetch boundary; no network is touched.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCache } from '@onezerowallet/api';
import evmHandler, {
  activityHandler,
  broadcastHandler,
  estimateFeeHandler as estimateHandler,
  portfolioHandler,
} from '../../../api/evm/[route].js';

const ADDRESS = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';

interface ResponseState {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

function makeResponse(): { state: ResponseState; res: Parameters<typeof portfolioHandler>[1] } {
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

function word(value: bigint): string {
  return `0x${value.toString(16).padStart(64, '0')}`;
}

/** Mock RPC + price + explorer traffic used by the success paths. */
function mockProviders(): ReturnType<typeof vi.fn> {
  const mock = vi.fn((input: string, init?: { body?: string }) => {
    const url = input;
    if (url.startsWith('https://coins.llama.fi/')) {
      return Promise.resolve(json({ coins: { 'coingecko:ethereum': { price: 2000 } } }));
    }
    if (url.includes('ethereum-rpc.publicnode.com')) {
      const calls = JSON.parse(init?.body ?? '[]') as Array<{ id: number; method: string }>;
      const results = calls.map((call) => ({
        jsonrpc: '2.0',
        id: call.id,
        result: call.method === 'eth_estimateGas' ? '0x5208' : word(0n),
      }));
      return Promise.resolve(json(results));
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

beforeEach(() => {
  clearCache();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GET /api/evm/portfolio', () => {
  it('returns a portfolio with a private no-store response', async () => {
    mockProviders();
    const { state, res } = makeResponse();
    await portfolioHandler(
      { method: 'GET', query: { address: ADDRESS, networks: 'ethereum' } },
      res,
    );
    expect(state.statusCode).toBe(200);
    expect(state.headers['cache-control']).toBe('private, no-store');
    const body = JSON.parse(state.body) as { networks: Array<{ network: string }> };
    expect(body.networks[0]?.network).toBe('ethereum');
  });

  it('rejects a malformed address without calling a provider', async () => {
    const mock = vi.fn();
    vi.stubGlobal('fetch', mock);
    const { state, res } = makeResponse();
    await portfolioHandler({ method: 'GET', query: { address: '0x1234' } }, res);
    expect(state.statusCode).toBe(400);
    expect(JSON.parse(state.body)).toEqual({ error: 'invalid_address' });
    expect(mock).toHaveBeenCalledTimes(0);
  });

  it('rejects an unknown network filter', async () => {
    const { state, res } = makeResponse();
    await portfolioHandler({ method: 'GET', query: { address: ADDRESS, networks: 'solana' } }, res);
    expect(state.statusCode).toBe(400);
    expect(JSON.parse(state.body)).toEqual({ error: 'invalid_network' });
  });

  it('rejects non-GET methods', async () => {
    const { state, res } = makeResponse();
    await portfolioHandler({ method: 'POST', query: {} }, res);
    expect(state.statusCode).toBe(405);
  });
});

describe('GET /api/evm/activity', () => {
  it('returns an empty list without an explorer key and never calls a provider', async () => {
    const mock = vi.fn();
    vi.stubGlobal('fetch', mock);
    const { state, res } = makeResponse();
    await activityHandler({ method: 'GET', query: { address: ADDRESS } }, res);
    expect(state.statusCode).toBe(200);
    expect(JSON.parse(state.body)).toEqual({ items: [] });
    expect(state.headers['cache-control']).toBe('private, no-store');
    expect(mock).toHaveBeenCalledTimes(0);
  });

  it('rejects a malformed address', async () => {
    const { state, res } = makeResponse();
    await activityHandler({ method: 'GET', query: { address: 'nope' } }, res);
    expect(state.statusCode).toBe(400);
  });
});

describe('POST /api/evm/estimate-fee', () => {
  it('returns a fee estimate for a valid request', async () => {
    mockProviders();
    const { state, res } = makeResponse();
    await estimateHandler(
      {
        method: 'POST',
        body: {
          network: 'ethereum',
          from: ADDRESS,
          to: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
          assetId: 'native',
          amountRaw: '1000',
        },
      },
      res,
    );
    expect(state.statusCode).toBe(200);
    const body = JSON.parse(state.body) as { network: string; gasLimit: string };
    expect(body.network).toBe('ethereum');
    expect(body.gasLimit).toBe('21000');
  });

  it('rejects an incomplete body', async () => {
    const { state, res } = makeResponse();
    await estimateHandler({ method: 'POST', body: { network: 'ethereum' } }, res);
    expect(state.statusCode).toBe(400);
    expect(JSON.parse(state.body)).toEqual({ error: 'invalid_request' });
  });

  it('rejects non-POST methods', async () => {
    const { state, res } = makeResponse();
    await estimateHandler({ method: 'GET' }, res);
    expect(state.statusCode).toBe(405);
  });
});

describe('POST /api/evm/broadcast', () => {
  it('refuses while the operator kill switch is on', async () => {
    vi.stubEnv('SIGNING_DISABLED', 'true');
    const mock = vi.fn();
    vi.stubGlobal('fetch', mock);
    const { state, res } = makeResponse();
    await broadcastHandler(
      { method: 'POST', body: { network: 'ethereum', rawTransaction: '0x02deadbeef' } },
      res,
    );
    expect(state.statusCode).toBe(503);
    expect(JSON.parse(state.body)).toEqual({ error: 'signing_disabled' });
    expect(mock).toHaveBeenCalledTimes(0);
  });

  it('rejects a malformed payload before any network call', async () => {
    const mock = vi.fn();
    vi.stubGlobal('fetch', mock);
    const { state, res } = makeResponse();
    await broadcastHandler(
      { method: 'POST', body: { network: 'ethereum', rawTransaction: '0xdeadbeef' } },
      res,
    );
    expect(state.statusCode).toBe(400);
    expect(JSON.parse(state.body)).toEqual({ error: 'invalid_transaction' });
    expect(mock).toHaveBeenCalledTimes(0);
  });

  it('rejects an unknown network', async () => {
    const { state, res } = makeResponse();
    await broadcastHandler(
      { method: 'POST', body: { network: 'solana', rawTransaction: '0x02deadbeef' } },
      res,
    );
    expect(state.statusCode).toBe(400);
    expect(JSON.parse(state.body)).toEqual({ error: 'invalid_request' });
  });
});

describe('evm/[route] dispatcher', () => {
  it('routes portfolio and activity with the same auth and validation path', async () => {
    const portfolio = makeResponse();
    await evmHandler(
      { method: 'GET', query: { route: 'portfolio', address: '0x1234' } },
      portfolio.res,
    );
    expect(portfolio.state.statusCode).toBe(400);
    expect(JSON.parse(portfolio.state.body)).toEqual({ error: 'invalid_address' });

    const activity = makeResponse();
    await evmHandler(
      { method: 'GET', query: { route: 'activity', address: '0x1234' } },
      activity.res,
    );
    expect(activity.state.statusCode).toBe(400);
    expect(JSON.parse(activity.state.body)).toEqual({ error: 'invalid_address' });
  });

  it('routes estimate-fee and broadcast POST bodies to their handlers', async () => {
    const estimate = makeResponse();
    await evmHandler(
      { method: 'POST', query: { route: 'estimate-fee' }, body: { network: 'ethereum' } },
      estimate.res,
    );
    expect(estimate.state.statusCode).toBe(400);
    expect(JSON.parse(estimate.state.body)).toEqual({ error: 'invalid_request' });
    expect(estimate.state.headers['cache-control']).toBe('private, no-store');

    const broadcast = makeResponse();
    await evmHandler(
      { method: 'POST', query: { route: 'broadcast' }, body: { network: 'ethereum' } },
      broadcast.res,
    );
    expect(broadcast.state.statusCode).toBe(400);
    expect(JSON.parse(broadcast.state.body)).toEqual({ error: 'invalid_request' });
  });

  it('returns a clean 404 for an unknown or missing route', async () => {
    for (const query of [{ route: 'unknown' }, {}]) {
      const { state, res } = makeResponse();
      await evmHandler({ method: 'GET', query }, res);
      expect(state.statusCode).toBe(404);
      expect(JSON.parse(state.body)).toEqual({ error: 'not_found' });
      expect(state.headers['cache-control']).toBe('private, no-store');
    }
  });

  it('keeps the successful portfolio path identical through the dispatcher', async () => {
    mockProviders();
    const { state, res } = makeResponse();
    await evmHandler(
      { method: 'GET', query: { route: 'portfolio', address: ADDRESS, networks: 'ethereum' } },
      res,
    );
    expect(state.statusCode).toBe(200);
    const body = JSON.parse(state.body) as { networks: Array<{ network: string }> };
    expect(body.networks[0]?.network).toBe('ethereum');
  });
});

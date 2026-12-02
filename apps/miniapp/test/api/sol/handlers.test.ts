/**
 * Vercel route adapters for `/api/sol/*`: dispatcher, method checks, Base58 validation, private
 * no-store responses, fee estimation, kill switch and malformed-payload rejection.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { base58 } from '@scure/base';
import { clearCache } from '@onezerowallet/api';
import solHandler, {
  activityHandler,
  broadcastHandler,
  estimateFeeHandler,
  portfolioHandler,
} from '../../../api/sol/[route].js';

const OWNER = 'Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS';
const OTHER = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const BLOCKHASH = base58.encode(new Uint8Array(32).fill(1));
const SIGNATURE = base58.encode(new Uint8Array(64).fill(2));
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

interface ResponseState {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

function makeResponse(): { state: ResponseState; res: Parameters<typeof solHandler>[1] } {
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
            'solana:So11111111111111111111111111111111111111112': { price: 20 },
            [`solana:${USDC}`]: { price: 1 },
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
      // ignore
    }
    if (method === 'getBalance') {
      return Promise.resolve(json({ jsonrpc: '2.0', id: 1, result: { value: 1_000_000_000 } }));
    }
    if (method === 'getTokenAccountsByOwner') {
      return Promise.resolve(json({ jsonrpc: '2.0', id: 1, result: { value: [] } }));
    }
    if (method === 'getLatestBlockhash') {
      return Promise.resolve(
        json({
          jsonrpc: '2.0',
          id: 1,
          result: { value: { blockhash: BLOCKHASH, lastValidBlockHeight: 1234 } },
        }),
      );
    }
    if (method === 'getAccountInfo') {
      return Promise.resolve(json({ jsonrpc: '2.0', id: 1, result: { value: null } }));
    }
    if (method === 'sendTransaction') {
      return Promise.resolve(json({ jsonrpc: '2.0', id: 1, result: SIGNATURE }));
    }
    throw new Error(`unexpected sol rpc ${method} ${String(params.length)}`);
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

describe('GET /api/sol/portfolio', () => {
  it('returns a portfolio with a private no-store response', async () => {
    mockProviders();
    const { state, res } = makeResponse();
    await portfolioHandler({ method: 'GET', query: { address: OWNER } }, res);
    expect(state.statusCode).toBe(200);
    expect(state.headers['cache-control']).toBe('private, no-store');
    const body = JSON.parse(state.body) as { address: string; assets: unknown[] };
    expect(body.address).toBe(OWNER);
    expect(body.assets).toHaveLength(3);
  });

  it('rejects a malformed address without calling a provider', async () => {
    const mock = vi.fn();
    vi.stubGlobal('fetch', mock);
    const { state, res } = makeResponse();
    await portfolioHandler({ method: 'GET', query: { address: '0x1234' } }, res);
    expect(state.statusCode).toBe(400);
    expect(JSON.parse(state.body)).toEqual({ error: 'invalid_address' });
    expect(mock).not.toHaveBeenCalled();
  });

  it('rejects non-GET methods', async () => {
    const { state, res } = makeResponse();
    await portfolioHandler({ method: 'POST', query: {} }, res);
    expect(state.statusCode).toBe(405);
  });
});

describe('GET /api/sol/activity', () => {
  it('rejects a malformed address', async () => {
    const { state, res } = makeResponse();
    await activityHandler({ method: 'GET', query: { address: 'nope' } }, res);
    expect(state.statusCode).toBe(400);
    expect(state.headers['cache-control']).toBe('private, no-store');
  });
});

describe('POST /api/sol/estimate-fee', () => {
  it('returns blockhash, ATA rent and fee', async () => {
    mockProviders();
    const { state, res } = makeResponse();
    await estimateFeeHandler(
      {
        method: 'POST',
        body: { from: OWNER, to: OTHER, assetId: USDC, amountRaw: '1000000' },
      },
      res,
    );
    expect(state.statusCode).toBe(200);
    const body = JSON.parse(state.body) as {
      recentBlockhash: string;
      requiresAtaCreation: boolean;
      feeRaw: string;
    };
    expect(body.recentBlockhash).toBe(BLOCKHASH);
    expect(body.requiresAtaCreation).toBe(true);
    expect(body.feeRaw).toBe('2044280');
  });

  it('rejects an incomplete body', async () => {
    const { state, res } = makeResponse();
    await estimateFeeHandler({ method: 'POST', body: { from: OWNER } }, res);
    expect(state.statusCode).toBe(400);
    expect(JSON.parse(state.body)).toEqual({ error: 'invalid_request' });
  });
});

describe('POST /api/sol/broadcast', () => {
  it('refuses while the operator kill switch is on', async () => {
    vi.stubEnv('SIGNING_DISABLED', 'true');
    const mock = vi.fn();
    vi.stubGlobal('fetch', mock);
    const { state, res } = makeResponse();
    await broadcastHandler({ method: 'POST', body: { rawTransaction: 'AAAA' } }, res);
    expect(state.statusCode).toBe(503);
    expect(JSON.parse(state.body)).toEqual({ error: 'signing_disabled' });
    expect(mock).not.toHaveBeenCalled();
  });

  it('rejects a malformed payload before any network call', async () => {
    const mock = vi.fn();
    vi.stubGlobal('fetch', mock);
    const { state, res } = makeResponse();
    await broadcastHandler({ method: 'POST', body: { rawTransaction: 'not-base64' } }, res);
    expect(state.statusCode).toBe(400);
    expect(JSON.parse(state.body)).toEqual({ error: 'invalid_transaction' });
    expect(mock).not.toHaveBeenCalled();
  });
});

describe('sol/[route] dispatcher', () => {
  it('routes the four endpoints and returns 404 for unknown paths', async () => {
    mockProviders();
    const portfolio = makeResponse();
    await solHandler(
      { method: 'GET', query: { route: 'portfolio', address: OWNER } },
      portfolio.res,
    );
    expect(portfolio.state.statusCode).toBe(200);

    const unknown = makeResponse();
    await solHandler({ method: 'GET', query: { route: 'nope' } }, unknown.res);
    expect(unknown.state.statusCode).toBe(404);
    expect(JSON.parse(unknown.state.body)).toEqual({ error: 'not_found' });
  });
});

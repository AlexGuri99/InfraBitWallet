import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCache } from '../ton/cache.js';
import type { FetchLike } from '../ton/http.js';
import type { BtcServerConfig } from './config.js';
import {
  broadcastBtcTransaction,
  estimateBtcFee,
  getBtcActivity,
  getBtcPortfolio,
} from './service.js';

const ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const OTHER = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
const API = 'https://mempool.test/api';
const PRICES = 'https://prices.test';

function config(): BtcServerConfig {
  return { apiBase: API, priceApiBase: PRICES };
}

function response(body: unknown, status = 200): Awaited<ReturnType<FetchLike>> {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

beforeEach(() => {
  clearCache();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('getBtcPortfolio', () => {
  it('combines confirmed and mempool balances and prices them', async () => {
    const fetchImpl: FetchLike = (url) => {
      if (url.startsWith(`${PRICES}/`)) {
        return Promise.resolve(response({ coins: { 'coingecko:bitcoin': { price: 50000 } } }));
      }
      return Promise.resolve(
        response({
          chain_stats: { funded_txo_sum: 200_000, spent_txo_sum: 0 },
          mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 50_000 },
        }),
      );
    };
    const portfolio = await getBtcPortfolio(ADDRESS, { config: config(), fetchImpl });
    expect(portfolio.balanceRaw).toBe('150000');
    expect(portfolio.balance).toBe('0.0015');
    expect(portfolio.usdValue).toBeCloseTo(75, 6);
  });

  it('rejects malformed addresses', async () => {
    await expect(getBtcPortfolio('tb1qxyz', { config: config() })).rejects.toThrow(
      'INVALID_BITCOIN_ADDRESS',
    );
  });
});

describe('getBtcActivity', () => {
  it('normalizes incoming and outgoing transactions', async () => {
    const fetchImpl: FetchLike = () =>
      Promise.resolve(
        response([
          {
            txid: 'in-tx',
            fee: 1000,
            status: { confirmed: true, block_time: 1_700_000_000 },
            vin: [{ prevout: { scriptpubkey_address: OTHER, value: 120_000 } }],
            vout: [{ scriptpubkey_address: ADDRESS, value: 119_000 }],
          },
          {
            txid: 'out-tx',
            fee: 2000,
            status: { confirmed: false },
            vin: [{ prevout: { scriptpubkey_address: ADDRESS, value: 200_000 } }],
            vout: [
              { scriptpubkey_address: OTHER, value: 150_000 },
              { scriptpubkey_address: ADDRESS, value: 48_000 },
            ],
          },
        ]),
      );
    const items = await getBtcActivity(ADDRESS, 20, { config: config(), fetchImpl });
    expect(items).toHaveLength(2);
    const outgoing = items.find((item) => item.id === 'out-tx');
    expect(outgoing?.direction).toBe('out');
    expect(outgoing?.amountRaw).toBe('152000');
    expect(outgoing?.status).toBe('pending');
    const incoming = items.find((item) => item.id === 'in-tx');
    expect(incoming?.direction).toBe('in');
    expect(incoming?.amount).toBe('0.00119');
  });
});

describe('estimateBtcFee', () => {
  it('selects UTXOs and returns the exact fee/change', async () => {
    const fetchImpl: FetchLike = (url) => {
      if (url.startsWith(`${PRICES}/`)) {
        return Promise.resolve(response({ coins: { 'coingecko:bitcoin': { price: 50000 } } }));
      }
      if (url.endsWith('/utxo')) {
        return Promise.resolve(
          response([
            { txid: 'aa'.repeat(32), vout: 0, value: 100_000, status: { confirmed: true } },
            { txid: 'bb'.repeat(32), vout: 1, value: 5_000, status: { confirmed: false } },
          ]),
        );
      }
      return Promise.resolve(response({ halfHourFee: 2, hourFee: 3 }));
    };
    const estimate = await estimateBtcFee(
      { from: ADDRESS, to: OTHER, amountRaw: '50000' },
      { config: config(), fetchImpl },
    );
    expect(estimate.inputCount).toBe(1);
    expect(estimate.feeRate).toBe(2);
    expect(estimate.feeRaw).toBe('282');
    expect(estimate.changeRaw).toBe('49718');
    expect(estimate.usdValue).toBeCloseTo((282 / 1e8) * 50000, 10);
  });
});

describe('broadcastBtcTransaction', () => {
  it('posts the raw hex and returns the txid', async () => {
    const txid = 'cd'.repeat(32);
    const mock = vi.fn(() =>
      Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(txid) }),
    );
    vi.stubGlobal('fetch', mock);
    const result = await broadcastBtcTransaction('0200000001' + 'aa'.repeat(8), {
      config: config(),
    });
    expect(result.txid).toBe(txid);
    expect(result.explorerUrl).toContain(txid);
  });

  it('rejects malformed hex before any network call', async () => {
    const mock = vi.fn();
    vi.stubGlobal('fetch', mock);
    await expect(broadcastBtcTransaction('zz', { config: config() })).rejects.toThrow(
      'INVALID_TRANSACTION',
    );
    expect(mock).toHaveBeenCalledTimes(0);
  });
});

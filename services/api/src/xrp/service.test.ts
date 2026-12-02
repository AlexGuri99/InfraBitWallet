import { beforeEach, describe, expect, it } from 'vitest';
import { clearCache } from '../ton/cache.js';
import type { FetchLike } from '../ton/http.js';
import type { XrpServerConfig } from './config.js';
import {
  broadcastXrpTransaction,
  estimateXrpFee,
  getXrpActivity,
  getXrpPortfolio,
} from './service.js';

const ADDRESS = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const OTHER = 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe';
const RPC = 'https://xrp.rpc.test';
const PRICES = 'https://prices.test';
const HASH = 'AB'.repeat(32);

function config(): XrpServerConfig {
  return { rpcUrl: RPC, priceApiBase: PRICES };
}

function response(body: unknown, status = 200): Awaited<ReturnType<FetchLike>> {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

interface RpcBody {
  method: string;
  params: Array<Record<string, unknown>>;
}

function rpc(body: unknown): RpcBody {
  return body as RpcBody;
}

beforeEach(() => {
  clearCache();
});

describe('getXrpPortfolio', () => {
  it('reads the account balance and prices it', async () => {
    const fetchImpl: FetchLike = (url, init) => {
      if (url.startsWith(`${PRICES}/`)) {
        return Promise.resolve(response({ coins: { 'coingecko:ripple': { price: 2 } } }));
      }
      expect(rpc(JSON.parse(init?.body ?? '{}')).method).toBe('account_info');
      return Promise.resolve(
        response({ result: { account_data: { Balance: '5000000', Sequence: 1 } } }),
      );
    };
    const portfolio = await getXrpPortfolio(ADDRESS, { config: config(), fetchImpl });
    expect(portfolio.balanceRaw).toBe('5000000');
    expect(portfolio.activated).toBe(true);
    expect(portfolio.usdValue).toBeCloseTo(10, 6);
  });

  it('treats actNotFound as an unfunded account', async () => {
    const fetchImpl: FetchLike = (url) => {
      if (url.startsWith(`${PRICES}/`)) return Promise.resolve(response({ coins: {} }));
      return Promise.resolve(response({ result: { error: 'actNotFound' } }));
    };
    const portfolio = await getXrpPortfolio(ADDRESS, { config: config(), fetchImpl });
    expect(portfolio.balanceRaw).toBe('0');
    expect(portfolio.activated).toBe(false);
  });
});

describe('getXrpActivity', () => {
  it('normalizes Payment transactions with destination tags', async () => {
    const fetchImpl: FetchLike = () =>
      Promise.resolve(
        response({
          result: {
            transactions: [
              {
                hash: HASH,
                tx: {
                  TransactionType: 'Payment',
                  Account: OTHER,
                  Destination: ADDRESS,
                  Amount: '1500000',
                  Fee: '10',
                  DestinationTag: 42,
                  date: 800_000_000,
                },
                meta: { TransactionResult: 'tesSUCCESS', delivered_amount: '1500000' },
              },
            ],
          },
        }),
      );
    const items = await getXrpActivity(ADDRESS, 20, { config: config(), fetchImpl });
    expect(items).toHaveLength(1);
    expect(items[0]?.direction).toBe('in');
    expect(items[0]?.amount).toBe('1.5');
    expect(items[0]?.comment).toBe('Tag 42');
    expect(items[0]?.timestamp).toBe(800_000_000 + 946_684_800);
  });
});

describe('estimateXrpFee', () => {
  it('returns sequence, fee, ledger and recipient activation', async () => {
    const fetchImpl: FetchLike = (url, init) => {
      if (url.startsWith(`${PRICES}/`)) {
        return Promise.resolve(response({ coins: { 'coingecko:ripple': { price: 2 } } }));
      }
      const request = rpc(JSON.parse(init?.body ?? '{}'));
      if (request.method === 'fee') {
        return Promise.resolve(response({ result: { drops: { open_ledger_fee: '12' } } }));
      }
      if (request.method === 'account_info') {
        const account = request.params[0]?.['account'];
        return Promise.resolve(
          response({
            result:
              account === ADDRESS
                ? { account_data: { Balance: '5000000', Sequence: 7 } }
                : { error: 'actNotFound' },
          }),
        );
      }
      if (request.method === 'ledger') {
        return Promise.resolve(response({ result: { ledger_index: 900 } }));
      }
      throw new Error(`unexpected ${request.method}`);
    };
    const estimate = await estimateXrpFee(
      { from: ADDRESS, to: OTHER, amountRaw: '1000000' },
      { config: config(), fetchImpl },
    );
    expect(estimate.sequence).toBe(7);
    expect(estimate.feeDrops).toBe('12');
    expect(estimate.lastLedgerSequence).toBe(920);
    expect(estimate.recipientActivated).toBe(false);
    expect(estimate.balanceDrops).toBe('5000000');
    expect(estimate.reserveDrops).toBe('1000000');
  });
});

describe('broadcastXrpTransaction', () => {
  it('submits the tx_blob and returns the hash', async () => {
    const fetchImpl: FetchLike = (_url, init) => {
      const request = rpc(JSON.parse(init?.body ?? '{}'));
      expect(request.method).toBe('submit');
      expect(request.params[0]?.['tx_blob']).toBe('1200abcd');
      return Promise.resolve(
        response({ result: { engine_result: 'tesSUCCESS', tx_json: { hash: HASH } } }),
      );
    };
    const result = await broadcastXrpTransaction('1200abcd', { config: config(), fetchImpl });
    expect(result.txHash).toBe(HASH);
    expect(result.explorerUrl).toBe(`https://xrpscan.com/tx/${HASH}`);
  });

  it('rejects malformed blobs before any network call', async () => {
    let called = false;
    const fetchImpl: FetchLike = () => {
      called = true;
      return Promise.resolve(response({}));
    };
    await expect(broadcastXrpTransaction('zz', { config: config(), fetchImpl })).rejects.toThrow(
      'INVALID_TRANSACTION',
    );
    expect(called).toBe(false);
  });
});

/**
 * TRON same-origin client: URL shapes, error codes and the broadcast payload contract.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  TRON_USDT_CONTRACT,
  TronApiError,
  createTronApi,
  toTronChainActivityItem,
} from '../tron/api';

const ADDRESS = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const TO = 'TNXoiAJ3dct8Fjg4M9fkLFh9S2v9TXc32G';
const TXID = 'e'.repeat(64);

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('TronApi', () => {
  it('reads the portfolio from the same-origin proxy', async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(
        json({
          address: ADDRESS,
          network: 'mainnet',
          balanceRaw: '1000000',
          balance: '1',
          assets: [],
          totalUsd: null,
          updatedAt: 1,
          source: 'trongrid',
        }),
      ),
    );
    const portfolio = await createTronApi(fetchImpl).getPortfolio(ADDRESS);
    expect(portfolio.balanceRaw).toBe('1000000');
    const firstCall = fetchImpl.mock.calls[0] as unknown as [string] | undefined;
    expect(firstCall?.[0]).toContain(`/api/chain/tron/portfolio?address=${ADDRESS}`);
  });

  it('maps activity items into the unified shape', async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(
        json({
          items: [
            {
              id: 'tron:1',
              direction: 'in',
              standard: 'tron',
              symbol: 'USDT',
              decimals: 6,
              amountRaw: '2500000',
              amount: '2.5',
              counterparty: TO,
              timestamp: 1_700_000_000,
              hash: TXID,
              status: 'ok',
              comment: null,
            },
          ],
        }),
      ),
    );
    const items = await createTronApi(fetchImpl).getActivity(ADDRESS, 10);
    const first = items[0];
    if (!first) throw new Error('missing activity item');
    const mapped = toTronChainActivityItem(first);
    expect(mapped).toMatchObject({
      chainId: 'tron',
      direction: 'in',
      standard: 'token',
      symbol: 'USDT',
      amount: '2.5',
      hash: TXID,
    });
  });

  it('builds an estimate and broadcasts the signed transaction verbatim', async () => {
    const fetchImpl = vi.fn((url: string, _init?: { body?: string | undefined }) =>
      Promise.resolve(
        url.endsWith('/estimate')
          ? json({
              transaction: { txID: TXID, raw_data_hex: '0a01' },
              feeLimitSun: '0',
              network: 'mainnet',
            })
          : json({ txId: TXID }),
      ),
    );
    const api = createTronApi(fetchImpl);
    const estimate = await api.estimate({
      address: ADDRESS,
      to: TO,
      assetId: TRON_USDT_CONTRACT,
      amountRaw: '2500000',
    });
    expect(estimate.transaction.txID).toBe(TXID);

    const result = await api.broadcast({
      txID: TXID,
      raw_data_hex: '0a01',
      signature: ['ab'.repeat(65)],
    });
    expect(result.txId).toBe(TXID);

    const broadcastCall = fetchImpl.mock.calls.find(([url]) => url.endsWith('/broadcast'));
    const body = JSON.parse(String(broadcastCall?.[1]?.body)) as {
      txID: string;
      raw_data_hex: string;
      signed: { signature: string[] };
    };
    expect(body.txID).toBe(TXID);
    expect(body.raw_data_hex).toBe('0a01');
    expect(body.signed.signature).toEqual(['ab'.repeat(65)]);
  });

  it('surfaces server error codes', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(json({ error: 'signing_disabled' }, 503)));
    await expect(createTronApi(fetchImpl).getPortfolio(ADDRESS)).rejects.toMatchObject({
      code: 'signing_disabled',
    });
    const offline = vi.fn(() => Promise.reject(new Error('offline')));
    await expect(createTronApi(offline).getPortfolio(ADDRESS)).rejects.toBeInstanceOf(TronApiError);
  });
});

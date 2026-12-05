/**
 * TRON service: config (https-only, key header), portfolio/activity normalization from TronGrid,
 * unsigned-transaction building and strict broadcast validation. Reads are mocked at the fetch
 * boundary; transaction building uses an injected TronWeb stand-in (no network, no keys).
 */
import { describe, expect, it, vi } from 'vitest';
import type { TronWeb } from 'tronweb';
import {
  DEFAULT_TRON_RPC_URL,
  TRON_USDT_CONTRACT,
  isTronAddress,
  loadTronConfig,
  tronHeaders,
} from './config.js';
import { TronError, TronService } from './service.js';

const ADDRESS = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const TO = 'TNXoiAJ3dct8Fjg4M9fkLFh9S2v9TXc32G';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function service(fetchImpl: typeof fetch, tronWeb?: unknown): TronService {
  const loaded = loadTronConfig({});
  if (!loaded.ok) throw new Error('config');
  return new TronService({
    config: loaded.config,
    fetchImpl,
    // Structurally identical stand-in: the service only calls methods it needs.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    ...(tronWeb ? { tronWeb: tronWeb as TronWeb } : {}),
  });
}

describe('TRON config', () => {
  it('defaults to mainnet TronGrid and accepts an https override', () => {
    const empty = loadTronConfig({});
    expect(empty.ok).toBe(true);
    if (empty.ok) {
      expect(empty.config.baseUrl).toBe(DEFAULT_TRON_RPC_URL);
      expect(empty.config.network).toBe('mainnet');
    }
    const nile = loadTronConfig({ TRON_RPC_URL: 'https://nile.trongrid.io/' });
    expect(nile.ok && nile.config.baseUrl).toBe('https://nile.trongrid.io');
    expect(nile.ok && nile.config.network).toBe('nile');
  });

  it('fails closed on a non-https or malformed RPC URL', () => {
    expect(loadTronConfig({ TRON_RPC_URL: 'http://api.trongrid.io' })).toEqual({
      ok: false,
      error: 'INVALID_TRON_ENV',
    });
    expect(loadTronConfig({ TRON_RPC_URL: 'not-a-url' })).toEqual({
      ok: false,
      error: 'INVALID_TRON_ENV',
    });
  });

  it('sends the API key only as TRON-PRO-API-KEY', () => {
    const loaded = loadTronConfig({ TRONGRID_API_KEY: 'secret-key' });
    if (!loaded.ok) throw new Error('config');
    expect(tronHeaders(loaded.config)).toEqual({
      accept: 'application/json',
      'TRON-PRO-API-KEY': 'secret-key',
    });
    expect(JSON.stringify(loaded.config)).toContain('secret-key');
  });

  it('recognises T… addresses only', () => {
    expect(isTronAddress(ADDRESS)).toBe(true);
    expect(isTronAddress('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed')).toBe(false);
    expect(isTronAddress('T123')).toBe(false);
  });
});

describe('TRON portfolio and activity', () => {
  it('maps TRX and the USDT TRC-20 balance', async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(
        json({
          data: [{ balance: 2_500_000, trc20: [{ [TRON_USDT_CONTRACT]: '7500000' }] }],
        }),
      ),
    );
    const portfolio = await service(fetchImpl).portfolio(ADDRESS);
    expect(portfolio.balanceRaw).toBe('2500000');
    expect(portfolio.balance).toBe('2.5');
    expect(portfolio.assets[0]).toMatchObject({ symbol: 'TRX', balance: '2.5' });
    expect(portfolio.assets[1]).toMatchObject({
      symbol: 'USDT',
      assetId: TRON_USDT_CONTRACT,
      balanceRaw: '7500000',
      balance: '7.5',
    });
    const firstCall = fetchImpl.mock.calls[0] as unknown as [string] | undefined;
    expect(firstCall?.[0]).toContain(`/v1/accounts/${ADDRESS}`);
  });

  it('rejects an invalid address before any request', async () => {
    const fetchImpl = vi.fn();
    await expect(service(fetchImpl).portfolio('0xabc')).rejects.toBeInstanceOf(TronError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('maps native and TRC-20 activity rows', async () => {
    const fetchImpl = vi.fn((input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      return Promise.resolve(
        url.includes('/transactions/trc20')
          ? json({
              data: [
                {
                  transaction_id: 'a'.repeat(64),
                  from: TO,
                  to: ADDRESS,
                  value: '1000000',
                  block_timestamp: 1_700_000_000_000,
                },
              ],
            })
          : json({
              data: [
                {
                  txID: 'b'.repeat(64),
                  block_timestamp: 1_700_000_100_000,
                  raw_data: {
                    contract: [
                      {
                        parameter: {
                          value: {
                            amount: 1_000_000,
                            owner_address: '41' + '12'.repeat(20),
                            to_address: TO,
                          },
                        },
                      },
                    ],
                  },
                },
              ],
            }),
      );
    });
    const items = await service(fetchImpl).activity(ADDRESS, 10);
    expect(items).toHaveLength(2);
    const usdt = items.find((item) => item.symbol === 'USDT');
    expect(usdt).toMatchObject({ amount: '1', hash: 'a'.repeat(64) });
    const trx = items.find((item) => item.symbol === 'TRX');
    expect(trx).toMatchObject({ amount: '1', direction: 'out' });
  });
});

describe('TRON estimate and broadcast', () => {
  it('builds an unsigned TRX transfer and a TRC-20 transfer', async () => {
    const sendTrx = vi.fn(() => Promise.resolve({ txID: 'c'.repeat(64), raw_data_hex: '0a01' }));
    const triggerSmartContract = vi.fn(() =>
      Promise.resolve({ transaction: { txID: 'd'.repeat(64), raw_data_hex: '0a02' } }),
    );
    const tw = { transactionBuilder: { sendTrx, triggerSmartContract }, trx: {} };
    const svc = service(vi.fn(), tw);

    const native = await svc.estimate({
      address: ADDRESS,
      to: TO,
      assetId: 'native',
      amountRaw: '1000000',
    });
    expect(native.transaction.txID).toBe('c'.repeat(64));
    expect(native.feeLimitSun).toBe('0');

    const token = await svc.estimate({
      address: ADDRESS,
      to: TO,
      assetId: TRON_USDT_CONTRACT,
      amountRaw: '2500000',
    });
    expect(token.transaction.txID).toBe('d'.repeat(64));
    expect(triggerSmartContract).toHaveBeenCalledWith(
      TRON_USDT_CONTRACT,
      'transfer(address,uint256)',
      expect.objectContaining({ feeLimit: expect.any(Number) as unknown }),
      [
        { type: 'address', value: TO },
        { type: 'uint256', value: '2500000' },
      ],
      ADDRESS,
    );
  });

  it('rejects bad estimates and malformed broadcasts', async () => {
    const svc = service(vi.fn(), {});
    await expect(
      svc.estimate({ address: ADDRESS, to: 'bad', assetId: 'native', amountRaw: '1' }),
    ).rejects.toMatchObject({ code: 'invalid_request' });
    await expect(
      svc.estimate({ address: ADDRESS, to: TO, assetId: 'native', amountRaw: '0' }),
    ).rejects.toMatchObject({ code: 'invalid_request' });

    await expect(svc.broadcast({}, { txID: 'zz', raw_data_hex: '0a' })).rejects.toMatchObject({
      code: 'invalid_transaction',
    });
    await expect(
      svc.broadcast({ signature: [] }, { txID: 'e'.repeat(64), raw_data_hex: '0a' }),
    ).rejects.toMatchObject({ code: 'invalid_transaction' });
    await expect(
      svc.broadcast({ signature: ['ab'.repeat(65)] }, { txID: 'e'.repeat(64), raw_data_hex: '0a' }),
    ).rejects.toMatchObject({ code: 'tron_unavailable' });
  });

  it('broadcasts a signed transaction and returns its txid', async () => {
    const sendRawTransaction = vi.fn(() => Promise.resolve({ result: true, txid: 'f'.repeat(64) }));
    const svc = service(vi.fn(), { trx: { sendRawTransaction } });
    const result = await svc.broadcast(
      { signature: ['ab'.repeat(65)] },
      { txID: 'e'.repeat(64), raw_data_hex: '0a01' },
    );
    expect(result.txId).toBe('f'.repeat(64));
  });
});

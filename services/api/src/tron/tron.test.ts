/**
 * TRON service: config (https-only, key header), portfolio/activity normalization from TronGrid,
 * unsigned-transaction building and strict broadcast validation. Reads are mocked at the fetch
 * boundary; transaction building uses an injected TronWeb stand-in (no network, no keys).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { base58 } from '@scure/base';
import { clearCache } from '../ton/cache.js';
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

// The price lookup is cached process-wide; isolate each case.
beforeEach(() => {
  clearCache();
});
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

  it('prices TRX and USDT so Home shows USD values and a total', async () => {
    const fetchImpl = vi.fn((input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/prices/current/')) {
        return Promise.resolve(
          json({
            coins: {
              'coingecko:tron': { price: 0.3 },
              'coingecko:tether': { price: 1 },
            },
          }),
        );
      }
      return Promise.resolve(
        json({ data: [{ balance: 2_500_000, trc20: [{ [TRON_USDT_CONTRACT]: '7500000' }] }] }),
      );
    });
    const portfolio = await service(fetchImpl).portfolio(ADDRESS);
    // 2.5 TRX * 0.3 = 0.75, 7.5 USDT * 1 = 7.5
    expect(portfolio.assets[0]?.usdValue).toBeCloseTo(0.75, 6);
    expect(portfolio.assets[1]?.usdValue).toBeCloseTo(7.5, 6);
    expect(portfolio.totalUsd).toBeCloseTo(8.25, 6);
  });

  it('returns no activity for an unactivated address (TronGrid answers 404/400)', async () => {
    const unactivated = vi.fn((input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/transactions/trc20')) return Promise.resolve(json({}, 404));
      return Promise.resolve(json({ success: false }, 400));
    });
    const items = await service(unactivated).activity(ADDRESS, 10);
    expect(items).toEqual([]);
    expect(unactivated).toHaveBeenCalledTimes(2);
  });

  it('still maps a genuine upstream failure to tron_unavailable', async () => {
    const failing = vi.fn(() => Promise.resolve(json({}, 503)));
    await expect(service(failing).activity(ADDRESS, 10)).rejects.toMatchObject({
      code: 'tron_unavailable',
    });
  });

  it('treats an empty response body as no activity', async () => {
    const empty = vi.fn(() => Promise.resolve(new Response('', { status: 200 })));
    await expect(service(empty).activity(ADDRESS, 10)).resolves.toEqual([]);
  });

  it('rejects an invalid address before any request', async () => {
    const fetchImpl = vi.fn();
    await expect(service(fetchImpl).portfolio('0xabc')).rejects.toBeInstanceOf(TronError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('maps inbound and outbound TRX plus inbound and outbound TRC-20 rows', async () => {
    // The service decodes the Base58 address; mirror that here instead of guessing the hex.
    const accountHex = Buffer.from(base58.decode(ADDRESS).slice(0, 21)).toString('hex');
    const otherHex = '41' + '12'.repeat(20);
    const transfer = (txID: string, owner: string, to: string, amount: number) => ({
      txID,
      block_timestamp: 1_700_000_000_000,
      raw_data: {
        contract: [
          {
            type: 'TransferContract',
            parameter: { value: { amount, owner_address: owner, to_address: to } },
          },
        ],
      },
    });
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
                {
                  transaction_id: 'c'.repeat(64),
                  from: ADDRESS,
                  to: TO,
                  value: '2000000',
                  block_timestamp: 1_700_000_050_000,
                },
              ],
            })
          : json({
              data: [
                // Inbound TRX (owner is someone else, destination is us).
                transfer('b'.repeat(64), otherHex, accountHex, 1_000_000),
                // Outbound TRX (owner is us).
                transfer('d'.repeat(64), accountHex, otherHex, 3_000_000),
                // Unrelated transaction must be ignored.
                transfer('e'.repeat(64), otherHex, '41' + '34'.repeat(20), 9_000_000),
              ],
            }),
      );
    });
    const svc = new TronService({
      config: (loadTronConfig({}) as { ok: true; config: never }).config,
      fetchImpl,
      tronWeb: {
        address: { toHex: () => accountHex },
      } as unknown as TronWeb,
    });
    const items = await svc.activity(ADDRESS, 10);
    const byId = new Map(items.map((item) => [item.hash, item]));
    expect(byId.get('b'.repeat(64))).toMatchObject({ symbol: 'TRX', direction: 'in', amount: '1' });
    expect(byId.get('d'.repeat(64))).toMatchObject({
      symbol: 'TRX',
      direction: 'out',
      amount: '3',
    });
    expect(byId.has('e'.repeat(64))).toBe(false);
    expect(byId.get('a'.repeat(64))).toMatchObject({ symbol: 'USDT', direction: 'in' });
    expect(byId.get('c'.repeat(64))).toMatchObject({ symbol: 'USDT', direction: 'out' });
    // Newest first.
    expect(items[0]?.hash).toBe('c'.repeat(64));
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

describe('TRON fee estimation', () => {
  function feeService(fetchImpl: typeof fetch): TronService {
    return new TronService({
      config: (loadTronConfig({}) as { ok: true; config: never }).config,
      fetchImpl,
      tronWeb: {
        address: { toHex: () => '41' + '00'.repeat(20) },
        transactionBuilder: {
          sendTrx: () => Promise.resolve({ txID: 'c'.repeat(64), raw_data_hex: '0a01' }),
          triggerSmartContract: () =>
            Promise.resolve({ transaction: { txID: 'd'.repeat(64), raw_data_hex: '0a02' } }),
        },
        trx: {},
      } as unknown as TronWeb,
    });
  }

  it('charges a bandwidth burn for TRX once free bandwidth is exhausted', async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(json({ freeNetLimit: 600, freeNetUsed: 590, NetLimit: 0, NetUsed: 0 })),
    );
    const fee = await feeService(fetchImpl).estimateFeeSun({
      address: ADDRESS,
      to: TO,
      assetId: 'native',
      amountRaw: '1000000',
    });
    expect(fee.feeKind).toBe('bandwidth');
    // 300 bytes * 1,000 sun = 0.3 TRX
    expect(fee.feeEstimateSun).toBe('300000');
    expect(fee.feeLimitSun).toBe('0');
  });

  it('returns zero when free bandwidth covers the transfer', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(json({ freeNetLimit: 600, freeNetUsed: 10 })));
    const fee = await feeService(fetchImpl).estimateFeeSun({
      address: ADDRESS,
      to: TO,
      assetId: 'native',
      amountRaw: '1000000',
    });
    expect(fee.feeEstimateSun).toBe('0');
  });

  it('estimates USDT energy from a constant call and the chain energy price', async () => {
    const fetchImpl = vi.fn((input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/wallet/getchainparameters')) {
        return Promise.resolve(json({ chainParameter: [{ key: 'getEnergyFee', value: 210 }] }));
      }
      if (url.endsWith('/wallet/triggerconstantcontract')) {
        return Promise.resolve(json({ result: { result: true }, energy_used: 64285 }));
      }
      return Promise.resolve(json({}));
    });
    const fee = await feeService(fetchImpl).estimateFeeSun({
      address: ADDRESS,
      to: TO,
      assetId: TRON_USDT_CONTRACT,
      amountRaw: '2500000',
    });
    expect(fee.feeKind).toBe('energy');
    // 64,285 energy * 210 sun + 300 bytes * 1,000 sun
    expect(fee.feeEstimateSun).toBe(String(64_285 * 210 + 300 * 1_000));
    expect(fee.feeLimitSun).toBe('30000000');
  });

  it('never blocks a transfer when the estimator is unavailable', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(json({}, 500)));
    const fee = await feeService(fetchImpl).estimateFeeSun({
      address: ADDRESS,
      to: TO,
      assetId: TRON_USDT_CONTRACT,
      amountRaw: '1000000',
    });
    expect(fee.feeEstimateSun).toBe('0');
    expect(fee.feeLimitSun).toBe('30000000');
  });
});

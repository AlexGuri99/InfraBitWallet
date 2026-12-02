import { beforeEach, describe, expect, it } from 'vitest';
import { base58, base64 } from '@scure/base';
import {
  ATA_RENT_LAMPORTS,
  BASE_FEE_LAMPORTS,
  NATIVE_SOL_PRICE_KEY,
  SOL_TOKENS,
} from '@onezerowallet/chain-sol';
import { clearCache } from '../ton/cache.js';
import type { FetchLike } from '../ton/http.js';
import type { SolServerConfig } from './config.js';
import {
  broadcastSolTransaction,
  estimateSolFee,
  getSolActivity,
  getSolPortfolio,
} from './service.js';

const OWNER = 'Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS';
const OTHER = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const USDC = SOL_TOKENS[0]?.mint ?? '';
const USDC_KEY = SOL_TOKENS[0]?.priceKey ?? '';
const RPC = 'https://sol.rpc.test';
const PRICES = 'https://prices.test';

function config(): SolServerConfig {
  return { rpcUrl: RPC, priceApiBase: PRICES };
}

function response(body: unknown, status = 200): Awaited<ReturnType<FetchLike>> {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

interface RpcRequest {
  method: string;
  params: unknown[];
}

function rpcRequest(init: Parameters<FetchLike>[1]): RpcRequest {
  return JSON.parse(init?.body ?? '{}') as RpcRequest;
}

beforeEach(() => {
  clearCache();
});

describe('getSolPortfolio', () => {
  it('reads native SOL and allowlisted SPL balances and prices them', async () => {
    const fetchImpl: FetchLike = (url, init) => {
      if (url.startsWith(`${PRICES}/`)) {
        return Promise.resolve(
          response({
            coins: {
              [NATIVE_SOL_PRICE_KEY]: { price: 20 },
              [USDC_KEY]: { price: 1 },
              [`solana:${SOL_TOKENS[1]?.mint ?? ''}`]: { price: 1 },
            },
          }),
        );
      }
      const request = rpcRequest(init);
      if (request.method === 'getBalance') {
        return Promise.resolve(
          response({ jsonrpc: '2.0', id: 1, result: { value: 1_500_000_000 } }),
        );
      }
      if (request.method === 'getTokenAccountsByOwner') {
        return Promise.resolve(
          response({
            jsonrpc: '2.0',
            id: 1,
            result: {
              value: [
                {
                  pubkey: 'ata1',
                  account: {
                    data: {
                      parsed: {
                        info: { mint: USDC, tokenAmount: { amount: '2500000', decimals: 6 } },
                      },
                    },
                  },
                },
                {
                  pubkey: 'ata2',
                  account: {
                    data: {
                      parsed: {
                        info: {
                          mint: '11111111111111111111111111111111',
                          tokenAmount: { amount: '999', decimals: 0 },
                        },
                      },
                    },
                  },
                },
              ],
            },
          }),
        );
      }
      throw new Error(`unexpected method ${request.method}`);
    };

    const portfolio = await getSolPortfolio(OWNER, { config: config(), fetchImpl });
    expect(portfolio.address).toBe(OWNER);
    expect(portfolio.assets).toHaveLength(3); // native + USDC + USDT
    const native = portfolio.assets.find((asset) => asset.assetId === 'native');
    expect(native?.balance).toBe('1.5');
    expect(native?.usdValue).toBe(30);
    const usdc = portfolio.assets.find((asset) => asset.assetId === USDC);
    expect(usdc?.balance).toBe('2.5');
    expect(usdc?.usdValue).toBe(2.5);
    expect(portfolio.totalUsd).toBe(32.5);
  });

  it('rejects a malformed address', async () => {
    await expect(getSolPortfolio('0x1234', { config: config() })).rejects.toThrow(
      'INVALID_SOLANA_ADDRESS',
    );
  });
});

describe('getSolActivity', () => {
  it('normalizes native and SPL transfers with fees and direction', async () => {
    const fetchImpl: FetchLike = (url, init) => {
      const request = rpcRequest(init);
      if (request.method === 'getSignaturesForAddress') {
        return Promise.resolve(
          response({
            jsonrpc: '2.0',
            id: 1,
            result: [{ signature: 'sig-native' }, { signature: 'sig-token' }],
          }),
        );
      }
      if (request.method === 'getTransaction') {
        const signature = request.params[0];
        if (signature === 'sig-native') {
          return Promise.resolve(
            response({
              jsonrpc: '2.0',
              id: 1,
              result: {
                blockTime: 1_700_000_000,
                meta: {
                  err: null,
                  fee: 5000,
                  preBalances: [0, 5_000_000_000],
                  postBalances: [1_000_000_000, 6_000_000_000],
                  preTokenBalances: [],
                  postTokenBalances: [],
                },
                transaction: {
                  message: {
                    accountKeys: [{ pubkey: OTHER }, { pubkey: OWNER }],
                    instructions: [
                      {
                        program: 'system',
                        parsed: {
                          type: 'transfer',
                          info: { source: OTHER, destination: OWNER, lamports: 1_000_000_000 },
                        },
                      },
                    ],
                  },
                },
              },
            }),
          );
        }
        return Promise.resolve(
          response({
            jsonrpc: '2.0',
            id: 1,
            result: {
              blockTime: 1_700_000_100,
              meta: {
                err: null,
                fee: 5000,
                preBalances: [1_000_000_000, 1_000_000_000],
                postBalances: [1_000_000_000, 1_000_000_000],
                preTokenBalances: [
                  {
                    accountIndex: 0,
                    mint: USDC,
                    owner: OWNER,
                    uiTokenAmount: { amount: '5000000', decimals: 6 },
                  },
                ],
                postTokenBalances: [
                  {
                    accountIndex: 0,
                    mint: USDC,
                    owner: OWNER,
                    uiTokenAmount: { amount: '2500000', decimals: 6 },
                  },
                ],
              },
              transaction: {
                message: {
                  accountKeys: [{ pubkey: OWNER }, { pubkey: OTHER }],
                  instructions: [
                    {
                      program: 'spl-token',
                      parsed: {
                        type: 'transferChecked',
                        info: {
                          mint: USDC,
                          source: 'ownerAta',
                          destination: 'otherAta',
                          authority: OWNER,
                        },
                      },
                    },
                  ],
                },
              },
            },
          }),
        );
      }
      throw new Error(`unexpected method ${request.method}`);
    };

    const items = await getSolActivity(OWNER, 20, { config: config(), fetchImpl });
    expect(items).toHaveLength(2);
    const [token, native] = items;
    expect(token?.symbol).toBe('USDC');
    expect(token?.direction).toBe('out');
    expect(token?.amount).toBe('2.5');
    expect(token?.fee).toBe('0.000005');
    expect(native?.symbol).toBe('SOL');
    expect(native?.direction).toBe('in');
    expect(native?.amount).toBe('1');
    expect(native?.counterparty).toBe(OTHER);
  });
});

describe('estimateSolFee', () => {
  const blockhash = base58.encode(new Uint8Array(32).fill(1));

  function feeFetch(accountExists: boolean): FetchLike {
    return (url, init) => {
      if (url.startsWith(`${PRICES}/`)) {
        return Promise.resolve(response({ coins: { [NATIVE_SOL_PRICE_KEY]: { price: 20 } } }));
      }
      const request = rpcRequest(init);
      if (request.method === 'getLatestBlockhash') {
        return Promise.resolve(
          response({
            jsonrpc: '2.0',
            id: 1,
            result: { value: { blockhash, lastValidBlockHeight: 1234 } },
          }),
        );
      }
      if (request.method === 'getAccountInfo') {
        return Promise.resolve(
          response({ jsonrpc: '2.0', id: 1, result: { value: accountExists ? {} : null } }),
        );
      }
      throw new Error(`unexpected method ${request.method}`);
    };
  }

  it('adds ATA rent for an SPL transfer to a recipient without an ATA', async () => {
    const estimate = await estimateSolFee(
      { from: OWNER, to: OTHER, assetId: USDC, amountRaw: '1000000' },
      { config: config(), fetchImpl: feeFetch(false) },
    );
    expect(estimate.requiresAtaCreation).toBe(true);
    expect(estimate.baseFeeRaw).toBe(BASE_FEE_LAMPORTS.toString());
    expect(estimate.ataRentRaw).toBe(ATA_RENT_LAMPORTS.toString());
    expect(estimate.feeRaw).toBe((BASE_FEE_LAMPORTS + ATA_RENT_LAMPORTS).toString());
    expect(estimate.recentBlockhash).toBe(blockhash);
    expect(estimate.usdValue).toBeCloseTo((Number(estimate.feeRaw) / 1e9) * 20, 10);
  });

  it('charges only the base fee when the ATA exists', async () => {
    const estimate = await estimateSolFee(
      { from: OWNER, to: OTHER, assetId: USDC, amountRaw: '1000000' },
      { config: config(), fetchImpl: feeFetch(true) },
    );
    expect(estimate.requiresAtaCreation).toBe(false);
    expect(estimate.ataRentRaw).toBe('0');
    expect(estimate.feeRaw).toBe(BASE_FEE_LAMPORTS.toString());
  });

  it('rejects unlisted tokens', async () => {
    await expect(
      estimateSolFee(
        {
          from: OWNER,
          to: OTHER,
          assetId: 'So11111111111111111111111111111111111111112',
          amountRaw: '1',
        },
        { config: config(), fetchImpl: feeFetch(true) },
      ),
    ).rejects.toThrow('TOKEN_NOT_ALLOWLISTED');
  });
});

describe('broadcastSolTransaction', () => {
  it('broadcasts base64 payloads and returns a Solscan URL', async () => {
    const signature = base58.encode(new Uint8Array(64).fill(5));
    const payload = base64.encode(new Uint8Array(200).fill(1));
    const fetchImpl: FetchLike = (url, init) => {
      expect(url).toBe(RPC);
      const request = rpcRequest(init);
      expect(request.method).toBe('sendTransaction');
      expect(request.params[0]).toBe(payload);
      return Promise.resolve(response({ jsonrpc: '2.0', id: 1, result: signature }));
    };
    const result = await broadcastSolTransaction(payload, { config: config(), fetchImpl });
    expect(result.signature).toBe(signature);
    expect(result.explorerUrl).toBe(`https://solscan.io/tx/${signature}`);
  });

  it('rejects malformed payloads before any network call', async () => {
    let called = false;
    const fetchImpl: FetchLike = () => {
      called = true;
      return Promise.resolve(response({}));
    };
    await expect(
      broadcastSolTransaction('not base64', { config: config(), fetchImpl }),
    ).rejects.toThrow('INVALID_TRANSACTION');
    await expect(
      broadcastSolTransaction(base64.encode(new Uint8Array(10)), { config: config(), fetchImpl }),
    ).rejects.toThrow('INVALID_TRANSACTION');
    expect(called).toBe(false);
  });
});

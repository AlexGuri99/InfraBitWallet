import { beforeEach, describe, expect, it } from 'vitest';
import { getEvmNetwork, type EvmNetworkId } from '@onezerowallet/chain-evm';
import { privateKeyToAccount } from 'viem/accounts';
import { clearCache } from '../ton/cache.js';
import type { FetchLike } from '../ton/http.js';
import type { EvmServerConfig } from './config.js';
import {
  broadcastEvmTransaction,
  estimateEvmFee,
  getEvmActivity,
  getEvmPortfolio,
} from './service.js';

const ADDRESS = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const OTHER = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const ETHEREUM = getEvmNetwork('ethereum');
const USDC = ETHEREUM.tokens[0]?.address ?? '';
const WETH = ETHEREUM.tokens[2]?.address ?? '';
const RPC_ETH = 'https://rpc.test/ethereum';
const RPC_BASE = 'https://rpc.test/base';
const PRICE_BASE = 'https://prices.test';
const EXPLORER_BASE = 'https://explorer.test/api';

function response(body: unknown, status = 200): Awaited<ReturnType<FetchLike>> {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  };
}

function config(overrides: Partial<EvmServerConfig> = {}): EvmServerConfig {
  const rpcUrls: Record<EvmNetworkId, string | undefined> = {
    ethereum: RPC_ETH,
    base: RPC_BASE,
    arbitrum: undefined,
    bsc: undefined,
    polygon: undefined,
  };
  return {
    rpcUrls,
    enabledNetworks: ['ethereum'],
    explorerApiBase: EXPLORER_BASE,
    priceApiBase: PRICE_BASE,
    ...overrides,
  };
}

interface RpcRequest {
  id: number;
  method: string;
  params: unknown[];
}

function rpcRequests(init: Parameters<FetchLike>[1]): RpcRequest[] {
  return JSON.parse(init?.body ?? '[]') as RpcRequest[];
}

function word(value: bigint): string {
  return `0x${value.toString(16).padStart(64, '0')}`;
}

function priceBody(): unknown {
  return {
    coins: {
      'coingecko:ethereum': { price: 2000, symbol: 'ETH' },
      [`ethereum:${USDC}`]: { price: 1, symbol: 'USDC' },
      [`ethereum:${WETH}`]: { price: 2000, symbol: 'WETH' },
    },
  };
}

beforeEach(() => {
  clearCache();
});

describe('getEvmPortfolio', () => {
  it('reads native and allowlisted token balances and prices them', async () => {
    const fetchImpl: FetchLike = (url, init) => {
      if (url.startsWith(`${PRICE_BASE}/`)) return Promise.resolve(response(priceBody()));
      if (url === RPC_ETH) {
        const results = rpcRequests(init).map((request) => {
          if (request.method === 'eth_getBalance') {
            return { jsonrpc: '2.0', id: request.id, result: word(1_000_000_000_000_000_000n) };
          }
          if (request.method === 'eth_call') {
            const call = request.params[0] as { to: string };
            const balance = call.to.toLowerCase() === USDC.toLowerCase() ? 2_000_000n : 0n;
            return { jsonrpc: '2.0', id: request.id, result: word(balance) };
          }
          return { jsonrpc: '2.0', id: request.id, error: { code: -32601, message: 'no' } };
        });
        return Promise.resolve(response(results));
      }
      return Promise.reject(new Error(`unexpected url ${url}`));
    };

    const portfolio = await getEvmPortfolio(ADDRESS, { config: config(), fetchImpl });
    expect(portfolio.address).toBe(ADDRESS);
    expect(portfolio.failedNetworks).toEqual([]);
    expect(portfolio.networks).toHaveLength(1);
    const network = portfolio.networks[0];
    expect(network?.network).toBe('ethereum');
    expect(network?.chainId).toBe(1);
    const native = network?.assets.find((asset) => asset.assetId === 'native');
    expect(native?.balance).toBe('1');
    expect(native?.usdValue).toBe(2000);
    expect(native?.pinned).toBe(true);
    const usdc = network?.assets.find((asset) => asset.assetId === USDC.toLowerCase());
    expect(usdc?.balance).toBe('2');
    expect(usdc?.usdValue).toBe(2);
    expect(usdc?.pinned).toBe(true);
    expect(portfolio.totalUsd).toBe(2002);
  });

  it('keeps partial results when one network RPC fails', async () => {
    const fetchImpl: FetchLike = (url, init) => {
      if (url.startsWith(`${PRICE_BASE}/`)) return Promise.resolve(response({ coins: {} }));
      if (url === RPC_ETH) {
        const results = rpcRequests(init).map((request) => ({
          jsonrpc: '2.0',
          id: request.id,
          result: word(0n),
        }));
        return Promise.resolve(response(results));
      }
      return Promise.resolve(response({}, 503));
    };
    const portfolio = await getEvmPortfolio(ADDRESS, {
      config: config({ enabledNetworks: ['ethereum', 'base'] }),
      fetchImpl,
    });
    expect(portfolio.networks.map((entry) => entry.network)).toEqual(['ethereum']);
    expect(portfolio.failedNetworks).toEqual(['base']);
    // No price data → null USD, never 0.
    expect(portfolio.networks[0]?.assets[0]?.usdValue).toBeNull();
  });

  it('fails closed when no network can be read', async () => {
    const fetchImpl: FetchLike = () => Promise.resolve(response({ coins: {} }));
    await expect(
      getEvmPortfolio(ADDRESS, {
        config: config({
          rpcUrls: {
            ethereum: undefined,
            base: undefined,
            arbitrum: undefined,
            bsc: undefined,
            polygon: undefined,
          },
        }),
        fetchImpl,
      }),
    ).rejects.toThrow('UPSTREAM_UNAVAILABLE');
  });

  it('rejects a malformed address', async () => {
    await expect(getEvmPortfolio('0x1234', { config: config() })).rejects.toThrow(
      'INVALID_EVM_ADDRESS',
    );
  });
});

describe('getEvmActivity', () => {
  const nativeTx = {
    hash: `0x${'11'.repeat(32)}`,
    from: OTHER,
    to: ADDRESS,
    value: '1000000000000000000',
    gasUsed: '21000',
    gasPrice: '1000000000',
    timeStamp: '1700000000',
    isError: '0',
  };
  const tokenTx = {
    hash: `0x${'22'.repeat(32)}`,
    from: ADDRESS,
    to: OTHER,
    contractAddress: USDC,
    value: '2500000',
    tokenDecimal: '6',
    gasUsed: '50000',
    gasPrice: '1000000000',
    timeStamp: '1700000100',
  };
  const spamTx = {
    ...tokenTx,
    hash: `0x${'33'.repeat(32)}`,
    contractAddress: '0x1111111111111111111111111111111111111111',
    tokenSymbol: 'USDC',
  };

  it('maps native and allowlisted token transfers and drops unlisted tokens', async () => {
    const fetchImpl: FetchLike = (url) => {
      const parsed = new URL(url);
      const action = parsed.searchParams.get('action');
      if (action === 'txlist')
        return Promise.resolve(response({ status: '1', result: [nativeTx] }));
      if (action === 'tokentx') {
        return Promise.resolve(response({ status: '1', result: [tokenTx, spamTx] }));
      }
      return Promise.reject(new Error(`unexpected url ${url}`));
    };
    const items = await getEvmActivity(ADDRESS, 20, {
      config: config({ explorerApiKey: 'KEY' }),
      fetchImpl,
    });
    expect(items).toHaveLength(2);
    const [newest, oldest] = items;
    expect(newest?.direction).toBe('out');
    expect(newest?.standard).toBe('token');
    expect(newest?.symbol).toBe('USDC');
    expect(newest?.amount).toBe('2.5');
    expect(newest?.counterparty).toBe(OTHER);
    expect(oldest?.direction).toBe('in');
    expect(oldest?.standard).toBe('native');
    expect(oldest?.amount).toBe('1');
    expect(oldest?.fee).toBe('0.000021');
  });

  it('returns an empty list without an explorer key (fail closed, no network call)', async () => {
    let called = false;
    const fetchImpl: FetchLike = () => {
      called = true;
      return Promise.resolve(response({}));
    };
    const items = await getEvmActivity(ADDRESS, 20, { config: config(), fetchImpl });
    expect(items).toEqual([]);
    expect(called).toBe(false);
  });

  it('skips a network whose explorer request fails', async () => {
    const fetchImpl: FetchLike = () => Promise.resolve(response({ status: '0', result: [] }));
    const items = await getEvmActivity(ADDRESS, 20, {
      config: config({ explorerApiKey: 'KEY' }),
      fetchImpl,
    });
    expect(items).toEqual([]);
  });
});

describe('estimateEvmFee', () => {
  function estimateFetch(): FetchLike {
    return (url, init) => {
      if (url === RPC_ETH) {
        const results = rpcRequests(init).map((request) => {
          switch (request.method) {
            case 'eth_estimateGas':
              return { jsonrpc: '2.0', id: request.id, result: '0x5208' };
            case 'eth_maxPriorityFeePerGas':
              return { jsonrpc: '2.0', id: request.id, result: '0x3b9aca00' };
            case 'eth_getBlockByNumber':
              return {
                jsonrpc: '2.0',
                id: request.id,
                result: { baseFeePerGas: '0x3b9aca00' },
              };
            case 'eth_getTransactionCount':
              return { jsonrpc: '2.0', id: request.id, result: '0x5' };
            case 'eth_gasPrice':
              return { jsonrpc: '2.0', id: request.id, result: '0x77359400' };
            default:
              return { jsonrpc: '2.0', id: request.id, error: { code: -32601, message: 'no' } };
          }
        });
        return Promise.resolve(response(results));
      }
      if (url.startsWith(`${PRICE_BASE}/`)) {
        return Promise.resolve(response({ coins: { 'coingecko:ethereum': { price: 2000 } } }));
      }
      return Promise.reject(new Error(`unexpected url ${url}`));
    };
  }

  it('returns an EIP-1559 estimate with a worst-case fee', async () => {
    const estimate = await estimateEvmFee(
      { network: 'ethereum', from: ADDRESS, to: OTHER, assetId: 'native', amountRaw: '1000' },
      { config: config(), fetchImpl: estimateFetch() },
    );
    expect(estimate.nonce).toBe(5);
    expect(estimate.gasLimit).toBe('21000');
    // 2 × 1 gwei base + 1 gwei priority = 3 gwei.
    expect(estimate.maxFeePerGas).toBe('3000000000');
    expect(estimate.maxPriorityFeePerGas).toBe('1000000000');
    expect(estimate.estimatedFeeRaw).toBe('63000000000000');
    expect(estimate.usdValue).toBeCloseTo(0.000063 * 2000, 10);
  });

  it('adds a buffer to an ERC-20 gas estimate', async () => {
    const fetchImpl: FetchLike = (url, init) => {
      if (url === RPC_ETH) {
        const results = rpcRequests(init).map((request) => {
          if (request.method === 'eth_estimateGas') {
            return { jsonrpc: '2.0', id: request.id, result: '0xc350' };
          }
          if (request.method === 'eth_maxPriorityFeePerGas') {
            return { jsonrpc: '2.0', id: request.id, result: '0x3b9aca00' };
          }
          if (request.method === 'eth_getBlockByNumber') {
            return { jsonrpc: '2.0', id: request.id, result: { baseFeePerGas: '0x3b9aca00' } };
          }
          if (request.method === 'eth_getTransactionCount') {
            return { jsonrpc: '2.0', id: request.id, result: '0x0' };
          }
          return { jsonrpc: '2.0', id: request.id, result: '0x77359400' };
        });
        return Promise.resolve(response(results));
      }
      return Promise.resolve(response({ coins: {} }));
    };
    const estimate = await estimateEvmFee(
      {
        network: 'ethereum',
        from: ADDRESS,
        to: OTHER,
        assetId: USDC,
        amountRaw: '1000000',
      },
      { config: config(), fetchImpl },
    );
    // 50,000 × 1.2 = 60,000.
    expect(estimate.gasLimit).toBe('60000');
  });

  it('rejects tokens outside the allowlist', async () => {
    await expect(
      estimateEvmFee(
        {
          network: 'ethereum',
          from: ADDRESS,
          to: OTHER,
          assetId: '0x1111111111111111111111111111111111111111',
          amountRaw: '1',
        },
        { config: config(), fetchImpl: estimateFetch() },
      ),
    ).rejects.toThrow('TOKEN_NOT_ALLOWLISTED');
  });

  it('rejects an unknown network', async () => {
    await expect(
      estimateEvmFee(
        {
          network: 'solana' as never,
          from: ADDRESS,
          to: OTHER,
          assetId: 'native',
          amountRaw: '1',
        },
        { config: config(), fetchImpl: estimateFetch() },
      ),
    ).rejects.toThrow('INVALID_EVM_NETWORK');
  });
});

describe('broadcastEvmTransaction', () => {
  const account = privateKeyToAccount(
    '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  );

  async function signedTransaction(chainId: number): Promise<string> {
    return account.signTransaction({
      type: 'eip1559',
      chainId,
      nonce: 0,
      to: OTHER,
      value: 1n,
      gas: 21_000n,
      maxFeePerGas: 3_000_000_000n,
      maxPriorityFeePerGas: 1_000_000_000n,
    });
  }

  it('broadcasts a signed EIP-1559 transaction and returns an explorer link', async () => {
    const raw = await signedTransaction(1);
    const expectedHash = `0x${'ab'.repeat(32)}`;
    const fetchImpl: FetchLike = (url, init) => {
      expect(url).toBe(RPC_ETH);
      const requests = rpcRequests(init);
      expect(requests[0]?.method).toBe('eth_sendRawTransaction');
      return Promise.resolve(response([{ jsonrpc: '2.0', id: 0, result: expectedHash }]));
    };
    const result = await broadcastEvmTransaction(raw, 'ethereum', { config: config(), fetchImpl });
    expect(result.txHash).toBe(expectedHash);
    expect(result.explorerUrl).toBe(`https://etherscan.io/tx/${expectedHash}`);
  });

  it('rejects a transaction signed for another chain', async () => {
    const raw = await signedTransaction(8453);
    await expect(
      broadcastEvmTransaction(raw, 'ethereum', {
        config: config(),
        fetchImpl: () => Promise.resolve(response([])),
      }),
    ).rejects.toThrow('WRONG_CHAIN_ID');
  });

  it('rejects an unsigned or malformed payload before any network call', async () => {
    let called = false;
    const fetchImpl: FetchLike = () => {
      called = true;
      return Promise.resolve(response([]));
    };
    await expect(
      broadcastEvmTransaction('0xdeadbeef', 'ethereum', { config: config(), fetchImpl }),
    ).rejects.toThrow('INVALID_RAW_TRANSACTION');
    expect(called).toBe(false);
  });
});

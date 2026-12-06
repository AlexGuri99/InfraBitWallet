/**
 * Same-origin client for the TRON proxy (`/api/chain/tron/*`).
 *
 * The Mini App never talks to TronGrid directly: CSP `connect-src` stays 'self' and no provider
 * key or URL is ever shipped to the browser. Amounts are decimal integer strings (sun / TRC-20
 * units); formatting happens at the UI boundary.
 */
import type { ChainActivityItem } from '@onezerowallet/core';
import { getTelegramInitData } from '../telegram/init-data';

export const TRON_USDT_CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
export const TRON_NATIVE_DECIMALS = 6;
export const TRON_USDT_DECIMALS = 6;

export interface TronAssetBalanceApi {
  assetId: string;
  symbol: string;
  name: string;
  decimals: number;
  standard: 'native' | 'trc20';
  balanceRaw: string;
  balance: string;
  usdValue: number | null;
}

export interface TronPortfolioApi {
  address: string;
  network: 'mainnet' | 'nile';
  balanceRaw: string;
  balance: string;
  assets: TronAssetBalanceApi[];
  totalUsd: number | null;
  updatedAt: number;
  source: 'trongrid';
}

export interface TronActivityItemApi {
  id: string;
  direction: 'in' | 'out';
  standard: 'native' | 'jetton' | 'tron';
  symbol: string;
  decimals: number;
  amountRaw: string;
  amount: string;
  counterparty: string;
  timestamp: number;
  hash: string;
  status: 'ok' | 'failed' | 'pending';
  comment: string | null;
}

export interface TronUnsignedTransaction {
  txID: string;
  raw_data_hex: string;
  visible?: boolean;
  [key: string]: unknown;
}

export interface TronEstimateApi {
  transaction: TronUnsignedTransaction;
  feeLimitSun: string;
  /** Estimated burn in sun (bandwidth for TRX, energy + bandwidth for USDT). */
  feeEstimateSun: string;
  feeKind: 'bandwidth' | 'energy';
  network: 'mainnet' | 'nile';
}

export type TronApiErrorCode =
  | 'invalid_address'
  | 'invalid_request'
  | 'invalid_transaction'
  | 'tron_unavailable'
  | 'signing_disabled'
  | 'offline'
  | 'bad_response';

export class TronApiError extends Error {
  readonly code: TronApiErrorCode;
  constructor(code: TronApiErrorCode) {
    super(code);
    this.name = 'TronApiError';
    this.code = code;
  }
}

export interface TronApi {
  getPortfolio(address: string, signal?: AbortSignal): Promise<TronPortfolioApi>;
  getActivity(address: string, limit: number, signal?: AbortSignal): Promise<TronActivityItemApi[]>;
  estimate(
    request: { address: string; to: string; assetId: string; amountRaw: string },
    signal?: AbortSignal,
  ): Promise<TronEstimateApi>;
  broadcast(
    signed: TronUnsignedTransaction & { signature: string[] },
    signal?: AbortSignal,
  ): Promise<{ txId: string }>;
}

type FetchLike = (
  input: string,
  init?: {
    method?: string | undefined;
    headers?: Record<string, string> | undefined;
    body?: string | undefined;
    signal?: AbortSignal | undefined;
  },
) => Promise<Response>;

function telegramInitData(): Record<string, string> {
  const initData = getTelegramInitData();
  return initData !== null ? { 'x-telegram-init-data': initData } : {};
}

function errorCode(value: unknown): TronApiErrorCode {
  if (typeof value !== 'object' || value === null) return 'offline';
  const code = (value as { error?: unknown }).error;
  switch (code) {
    case 'invalid_address':
    case 'invalid_request':
    case 'invalid_transaction':
    case 'tron_unavailable':
    case 'signing_disabled':
      return code;
    default:
      return 'offline';
  }
}

async function readJson(url: string, fetchImpl: FetchLike, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: telegramInitData(),
      ...(signal ? { signal } : {}),
    });
  } catch {
    throw new TronApiError('offline');
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new TronApiError(errorCode(body));
  return body;
}

async function postJson(
  url: string,
  body: unknown,
  fetchImpl: FetchLike,
  signal?: AbortSignal,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...telegramInitData() },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
  } catch {
    throw new TronApiError('offline');
  }
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new TronApiError(errorCode(json));
  return json;
}

export function createTronApi(fetchImpl: FetchLike = fetch as unknown as FetchLike): TronApi {
  return {
    async getPortfolio(address, signal) {
      const query = new URLSearchParams({ address }).toString();
      const json = await readJson(`/api/chain/tron/portfolio?${query}`, fetchImpl, signal);
      if (typeof json !== 'object' || json === null || !('balanceRaw' in json)) {
        throw new TronApiError('bad_response');
      }
      return json as TronPortfolioApi;
    },
    async getActivity(address, limit, signal) {
      const query = new URLSearchParams({ address, limit: String(limit) }).toString();
      const json = await readJson(`/api/chain/tron/activity?${query}`, fetchImpl, signal);
      const items = (json as { items?: unknown }).items;
      return Array.isArray(items) ? (items as TronActivityItemApi[]) : [];
    },
    async estimate(request, signal) {
      const json = await postJson('/api/chain/tron/estimate', request, fetchImpl, signal);
      if (
        typeof json !== 'object' ||
        json === null ||
        typeof (json as { transaction?: { txID?: unknown } }).transaction?.txID !== 'string'
      ) {
        throw new TronApiError('bad_response');
      }
      return json as TronEstimateApi;
    },
    async broadcast(signed, signal) {
      const json = await postJson(
        '/api/chain/tron/broadcast',
        { signed, txID: signed.txID, raw_data_hex: signed.raw_data_hex },
        fetchImpl,
        signal,
      );
      if (
        typeof json !== 'object' ||
        json === null ||
        typeof (json as { txId?: unknown }).txId !== 'string'
      ) {
        throw new TronApiError('bad_response');
      }
      return json as { txId: string };
    },
  };
}

/** TRON activity → the unified activity shape the Home list renders. */
export function toTronChainActivityItem(item: TronActivityItemApi): ChainActivityItem {
  return {
    id: item.id,
    chainId: 'tron',
    direction: item.direction,
    standard: item.standard === 'native' ? 'native' : 'token',
    symbol: item.symbol,
    decimals: item.decimals,
    amountRaw: item.amountRaw,
    amount: item.amount,
    counterparty: item.counterparty,
    timestamp: item.timestamp,
    feeRaw: '0',
    fee: '0',
    status: item.status,
    hash: item.hash,
    comment: item.comment,
    isScam: false,
    isBounce: false,
  };
}

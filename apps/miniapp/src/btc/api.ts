/** Same-origin client for the unified `/api/chain/btc/*` proxy. */
import type {
  BtcActivityItem,
  BtcBroadcastResult,
  BtcFeeEstimate,
  BtcFeeEstimateRequest,
  BtcPortfolio,
} from '@onezerowallet/chain-btc';
import { getTelegramInitData } from '../telegram/init-data';

export type BtcApiErrorCode =
  'invalid_address' | 'offline' | 'bad_response' | 'signing_disabled' | 'invalid_transaction';

export class BtcApiError extends Error {
  readonly code: BtcApiErrorCode;
  constructor(code: BtcApiErrorCode) {
    super(code);
    this.name = 'BtcApiError';
    this.code = code;
  }
}

export interface BtcApi {
  getPortfolio(address: string, signal?: AbortSignal): Promise<BtcPortfolio>;
  getActivity(address: string, limit: number, signal?: AbortSignal): Promise<BtcActivityItem[]>;
  estimateFee(request: BtcFeeEstimateRequest, signal?: AbortSignal): Promise<BtcFeeEstimate>;
  broadcast(rawTransaction: string, signal?: AbortSignal): Promise<BtcBroadcastResult>;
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

async function errorCode(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json();
    if (typeof body !== 'object' || body === null) return null;
    const code = (body as { error?: unknown }).error;
    return typeof code === 'string' ? code : null;
  } catch {
    return null;
  }
}

async function get(url: string, fetchImpl: FetchLike, signal?: AbortSignal): Promise<unknown> {
  const headers = telegramInitData();
  let response: Response;
  try {
    response = await fetchImpl(url, {
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
      ...(signal ? { signal } : {}),
    });
  } catch {
    throw new BtcApiError('offline');
  }
  if (!response.ok) throw new BtcApiError('offline');
  try {
    return await response.json();
  } catch {
    throw new BtcApiError('bad_response');
  }
}

async function post(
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
    throw new BtcApiError('offline');
  }
  if (!response.ok) {
    const code = await errorCode(response);
    if (code === 'signing_disabled') throw new BtcApiError('signing_disabled');
    if (code === 'invalid_transaction') throw new BtcApiError('invalid_transaction');
    if (code === 'invalid_address') throw new BtcApiError('invalid_address');
    throw new BtcApiError('offline');
  }
  try {
    return await response.json();
  } catch {
    throw new BtcApiError('bad_response');
  }
}

export function createBtcApi(fetchImpl: FetchLike = fetch as unknown as FetchLike): BtcApi {
  return {
    async getPortfolio(address, signal) {
      const json = await get(
        `/api/chain/btc/portfolio?${new URLSearchParams({ address }).toString()}`,
        fetchImpl,
        signal,
      );
      if (typeof json !== 'object' || json === null || !('balanceRaw' in json)) {
        throw new BtcApiError('bad_response');
      }
      return json as BtcPortfolio;
    },
    async getActivity(address, limit, signal) {
      const json = await get(
        `/api/chain/btc/activity?${new URLSearchParams({ address, limit: String(limit) }).toString()}`,
        fetchImpl,
        signal,
      );
      const items = (json as { items?: unknown }).items;
      if (!Array.isArray(items)) throw new BtcApiError('bad_response');
      return items as BtcActivityItem[];
    },
    async estimateFee(request, signal) {
      const json = await post('/api/chain/btc/estimate-fee', request, fetchImpl, signal);
      if (typeof json !== 'object' || json === null || !('utxos' in json)) {
        throw new BtcApiError('bad_response');
      }
      return json as BtcFeeEstimate;
    },
    async broadcast(rawTransaction, signal) {
      const json = await post('/api/chain/btc/broadcast', { rawTransaction }, fetchImpl, signal);
      if (typeof json !== 'object' || json === null || !('txid' in json)) {
        throw new BtcApiError('bad_response');
      }
      return json as BtcBroadcastResult;
    },
  };
}

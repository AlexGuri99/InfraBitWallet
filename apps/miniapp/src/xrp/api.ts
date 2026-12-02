/** Same-origin client for the unified `/api/chain/xrp/*` proxy. */
import type {
  XrpActivityItem,
  XrpBroadcastResult,
  XrpFeeEstimate,
  XrpFeeEstimateRequest,
  XrpPortfolio,
} from '@onezerowallet/chain-xrp';
import { getTelegramInitData } from '../telegram/init-data';

export type XrpApiErrorCode =
  'invalid_address' | 'offline' | 'bad_response' | 'signing_disabled' | 'invalid_transaction';

export class XrpApiError extends Error {
  readonly code: XrpApiErrorCode;
  constructor(code: XrpApiErrorCode) {
    super(code);
    this.name = 'XrpApiError';
    this.code = code;
  }
}

export interface XrpApi {
  getPortfolio(address: string, signal?: AbortSignal): Promise<XrpPortfolio>;
  getActivity(address: string, limit: number, signal?: AbortSignal): Promise<XrpActivityItem[]>;
  estimateFee(request: XrpFeeEstimateRequest, signal?: AbortSignal): Promise<XrpFeeEstimate>;
  broadcast(rawTransaction: string, signal?: AbortSignal): Promise<XrpBroadcastResult>;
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
    throw new XrpApiError('offline');
  }
  if (!response.ok) throw new XrpApiError('offline');
  try {
    return await response.json();
  } catch {
    throw new XrpApiError('bad_response');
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
    throw new XrpApiError('offline');
  }
  if (!response.ok) {
    const code = await errorCode(response);
    if (code === 'signing_disabled') throw new XrpApiError('signing_disabled');
    if (code === 'invalid_transaction') throw new XrpApiError('invalid_transaction');
    if (code === 'invalid_address') throw new XrpApiError('invalid_address');
    throw new XrpApiError('offline');
  }
  try {
    return await response.json();
  } catch {
    throw new XrpApiError('bad_response');
  }
}

export function createXrpApi(fetchImpl: FetchLike = fetch as unknown as FetchLike): XrpApi {
  return {
    async getPortfolio(address, signal) {
      const json = await get(
        `/api/chain/xrp/portfolio?${new URLSearchParams({ address }).toString()}`,
        fetchImpl,
        signal,
      );
      if (typeof json !== 'object' || json === null || !('balanceRaw' in json)) {
        throw new XrpApiError('bad_response');
      }
      return json as XrpPortfolio;
    },
    async getActivity(address, limit, signal) {
      const json = await get(
        `/api/chain/xrp/activity?${new URLSearchParams({ address, limit: String(limit) }).toString()}`,
        fetchImpl,
        signal,
      );
      const items = (json as { items?: unknown }).items;
      if (!Array.isArray(items)) throw new XrpApiError('bad_response');
      return items as XrpActivityItem[];
    },
    async estimateFee(request, signal) {
      const json = await post('/api/chain/xrp/estimate-fee', request, fetchImpl, signal);
      if (typeof json !== 'object' || json === null || !('feeDrops' in json)) {
        throw new XrpApiError('bad_response');
      }
      return json as XrpFeeEstimate;
    },
    async broadcast(rawTransaction, signal) {
      const json = await post('/api/chain/xrp/broadcast', { rawTransaction }, fetchImpl, signal);
      if (typeof json !== 'object' || json === null || !('txHash' in json)) {
        throw new XrpApiError('bad_response');
      }
      return json as XrpBroadcastResult;
    },
  };
}

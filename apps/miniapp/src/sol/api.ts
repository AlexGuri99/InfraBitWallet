/**
 * Same-origin client for the Solana proxy. The Mini App never talks to an RPC provider directly:
 * it calls `/api/chain/sol/*` only, so CSP `connect-src` stays 'self'.
 */
import type {
  SolActivityItem,
  SolBroadcastResult,
  SolFeeEstimate,
  SolFeeEstimateRequest,
  SolPortfolio,
} from '@onezerowallet/chain-sol';
import { getTelegramInitData } from '../telegram/init-data';

export type SolApiErrorCode =
  'invalid_address' | 'offline' | 'bad_response' | 'signing_disabled' | 'invalid_transaction';

export class SolApiError extends Error {
  readonly code: SolApiErrorCode;

  constructor(code: SolApiErrorCode) {
    super(code);
    this.name = 'SolApiError';
    this.code = code;
  }
}

export interface SolApi {
  getPortfolio(address: string, signal?: AbortSignal): Promise<SolPortfolio>;
  getActivity(address: string, limit: number, signal?: AbortSignal): Promise<SolActivityItem[]>;
  estimateFee(request: SolFeeEstimateRequest, signal?: AbortSignal): Promise<SolFeeEstimate>;
  broadcast(rawTransaction: string, signal?: AbortSignal): Promise<SolBroadcastResult>;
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

async function responseErrorCode(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json();
    if (typeof body !== 'object' || body === null) return null;
    const code = (body as { error?: unknown }).error;
    return typeof code === 'string' ? code : null;
  } catch {
    return null;
  }
}

async function readJson(url: string, fetchImpl: FetchLike, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  const headers = telegramInitData();
  try {
    response = await fetchImpl(url, {
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
      ...(signal ? { signal } : {}),
    });
  } catch {
    throw new SolApiError('offline');
  }
  if (!response.ok) throw new SolApiError('offline');
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new SolApiError('bad_response');
  }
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
    throw new SolApiError('offline');
  }
  if (!response.ok) {
    const code = await responseErrorCode(response);
    if (code === 'signing_disabled') throw new SolApiError('signing_disabled');
    if (code === 'invalid_transaction') throw new SolApiError('invalid_transaction');
    if (code === 'invalid_address') throw new SolApiError('invalid_address');
    throw new SolApiError('offline');
  }
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new SolApiError('bad_response');
  }
}

export function createSolApi(fetchImpl: FetchLike = fetch as unknown as FetchLike): SolApi {
  return {
    async getPortfolio(address, signal) {
      const params = new URLSearchParams({ address });
      const json = await readJson(
        `/api/chain/sol/portfolio?${params.toString()}`,
        fetchImpl,
        signal,
      );
      if (
        typeof json !== 'object' ||
        json === null ||
        !Array.isArray((json as SolPortfolio).assets)
      ) {
        throw new SolApiError('bad_response');
      }
      return json as SolPortfolio;
    },
    async getActivity(address, limit, signal) {
      const params = new URLSearchParams({ address, limit: String(limit) });
      const json = await readJson(
        `/api/chain/sol/activity?${params.toString()}`,
        fetchImpl,
        signal,
      );
      const items = (json as { items?: unknown }).items;
      if (!Array.isArray(items)) throw new SolApiError('bad_response');
      return items as SolActivityItem[];
    },
    async estimateFee(request, signal) {
      const json = await postJson('/api/chain/sol/estimate-fee', request, fetchImpl, signal);
      if (typeof json !== 'object' || json === null || !('feeRaw' in json)) {
        throw new SolApiError('bad_response');
      }
      return json as SolFeeEstimate;
    },
    async broadcast(rawTransaction, signal) {
      const json = await postJson(
        '/api/chain/sol/broadcast',
        { rawTransaction },
        fetchImpl,
        signal,
      );
      if (typeof json !== 'object' || json === null || !('signature' in json)) {
        throw new SolApiError('bad_response');
      }
      return json as SolBroadcastResult;
    },
  };
}

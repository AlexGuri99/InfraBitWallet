/**
 * Same-origin client for the EVM proxy. The Mini App never talks to an RPC provider directly:
 * it calls `/api/chain/evm/*` only, so CSP `connect-src` stays 'self' and no provider key or URL is
 * ever shipped to the browser.
 */
import type {
  EvmActivityItem,
  EvmBroadcastResult,
  EvmFeeEstimate,
  EvmFeeEstimateRequest,
  EvmNetworkId,
  EvmPortfolio,
} from '@onezerowallet/chain-evm';
import { getTelegramInitData } from '../telegram/init-data';

export type EvmApiErrorCode =
  'invalid_address' | 'offline' | 'bad_response' | 'signing_disabled' | 'invalid_transaction';

export class EvmApiError extends Error {
  readonly code: EvmApiErrorCode;

  constructor(code: EvmApiErrorCode) {
    super(code);
    this.name = 'EvmApiError';
    this.code = code;
  }
}

export interface EvmApi {
  getPortfolio(
    address: string,
    options?: { networks?: readonly EvmNetworkId[] | undefined; signal?: AbortSignal | undefined },
  ): Promise<EvmPortfolio>;
  getActivity(address: string, limit: number, signal?: AbortSignal): Promise<EvmActivityItem[]>;
  estimateFee(request: EvmFeeEstimateRequest, signal?: AbortSignal): Promise<EvmFeeEstimate>;
  broadcast(
    network: EvmNetworkId,
    rawTransaction: string,
    signal?: AbortSignal,
  ): Promise<EvmBroadcastResult>;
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
    throw new EvmApiError('offline');
  }
  if (!response.ok) throw new EvmApiError('offline');
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new EvmApiError('bad_response');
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
    throw new EvmApiError('offline');
  }
  if (!response.ok) {
    const code = await responseErrorCode(response);
    if (code === 'signing_disabled') throw new EvmApiError('signing_disabled');
    if (code === 'invalid_transaction') throw new EvmApiError('invalid_transaction');
    if (code === 'invalid_address') throw new EvmApiError('invalid_address');
    throw new EvmApiError('offline');
  }
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new EvmApiError('bad_response');
  }
}

export function createEvmApi(fetchImpl: FetchLike = fetch as unknown as FetchLike): EvmApi {
  return {
    async getPortfolio(address, options = {}) {
      const params = new URLSearchParams({ address });
      if (options.networks && options.networks.length > 0) {
        params.set('networks', options.networks.join(','));
      }
      const json = await readJson(
        `/api/chain/evm/portfolio?${params.toString()}`,
        fetchImpl,
        options.signal,
      );
      if (
        typeof json !== 'object' ||
        json === null ||
        !Array.isArray((json as EvmPortfolio).networks)
      ) {
        throw new EvmApiError('bad_response');
      }
      return json as EvmPortfolio;
    },
    async getActivity(address, limit, signal) {
      const params = new URLSearchParams({ address, limit: String(limit) });
      const json = await readJson(
        `/api/chain/evm/activity?${params.toString()}`,
        fetchImpl,
        signal,
      );
      const items = (json as { items?: unknown }).items;
      if (!Array.isArray(items)) throw new EvmApiError('bad_response');
      return items as EvmActivityItem[];
    },
    async estimateFee(request, signal) {
      const json = await postJson('/api/chain/evm/estimate-fee', request, fetchImpl, signal);
      if (typeof json !== 'object' || json === null || !('estimatedFeeRaw' in json)) {
        throw new EvmApiError('bad_response');
      }
      return json as EvmFeeEstimate;
    },
    async broadcast(network, rawTransaction, signal) {
      const json = await postJson(
        '/api/chain/evm/broadcast',
        { network, rawTransaction },
        fetchImpl,
        signal,
      );
      if (typeof json !== 'object' || json === null || !('txHash' in json)) {
        throw new EvmApiError('bad_response');
      }
      return json as EvmBroadcastResult;
    },
  };
}

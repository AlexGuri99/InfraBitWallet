/** Same-origin client for the cross-chain swap proxy (`/api/chain/swap/*`). */
import { getTelegramInitData } from '../telegram/init-data';

export interface CrossSwapQuoteApi {
  provider: 'changenow';
  fromAsset: { id: string; symbol: string; decimals: number };
  toAsset: { id: string; symbol: string; decimals: number };
  fromAmountRaw: string;
  toAmountRaw: string;
  toAmount: string;
  minAmountRaw: string | null;
  rate: number;
  estimatedTimeSeconds: number | null;
  networkFeeRaw: string | null;
  updatedAt: number;
}

export interface CrossSwapOrderApi {
  provider: 'changenow';
  id: string;
  fromAsset: { id: string; symbol: string; decimals: number };
  toAsset: { id: string; symbol: string; decimals: number };
  fromAmountRaw: string;
  payinAddress: string;
  payinExtraId: string | null;
  payoutAddress: string;
  status: string;
  createdAt: number;
}

export type CrossSwapApiErrorCode =
  'invalid_request' | 'swap_unavailable' | 'signing_disabled' | 'offline' | 'bad_response';

export class CrossSwapApiError extends Error {
  readonly code: CrossSwapApiErrorCode;
  readonly reason: string | null;

  constructor(code: CrossSwapApiErrorCode, reason: string | null = null) {
    super(code);
    this.name = 'CrossSwapApiError';
    this.code = code;
    this.reason = reason;
  }
}

export interface CrossSwapApi {
  quote(
    request: { fromAsset: string; toAsset: string; fromAmountRaw: string },
    signal?: AbortSignal,
  ): Promise<CrossSwapQuoteApi>;
  create(
    request: {
      fromAsset: string;
      toAsset: string;
      fromAmountRaw: string;
      payoutAddress: string;
    },
    signal?: AbortSignal,
  ): Promise<CrossSwapOrderApi>;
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

async function post(
  path: string,
  body: unknown,
  fetchImpl: FetchLike,
  signal?: AbortSignal,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...telegramInitData() },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
  } catch {
    throw new CrossSwapApiError('offline');
  }
  let json: unknown = null;
  try {
    json = await response.json();
  } catch {
    if (response.ok) throw new CrossSwapApiError('bad_response');
  }
  if (!response.ok) {
    const record =
      typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : {};
    const code = typeof record['error'] === 'string' ? record['error'] : 'offline';
    const reason = typeof record['reason'] === 'string' ? record['reason'] : null;
    if (code === 'signing_disabled') throw new CrossSwapApiError('signing_disabled', reason);
    if (code === 'invalid_request') throw new CrossSwapApiError('invalid_request', reason);
    if (code === 'swap_unavailable') throw new CrossSwapApiError('swap_unavailable', reason);
    throw new CrossSwapApiError('offline', reason);
  }
  return json;
}

export function createCrossSwapApi(
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): CrossSwapApi {
  return {
    async quote(request, signal) {
      const json = await post('/api/chain/swap/quote', request, fetchImpl, signal);
      if (typeof json !== 'object' || json === null || !('toAmountRaw' in json)) {
        throw new CrossSwapApiError('bad_response');
      }
      return json as CrossSwapQuoteApi;
    },
    async create(request, signal) {
      const json = await post('/api/chain/swap/create', request, fetchImpl, signal);
      if (typeof json !== 'object' || json === null || !('payinAddress' in json)) {
        throw new CrossSwapApiError('bad_response');
      }
      return json as CrossSwapOrderApi;
    },
  };
}

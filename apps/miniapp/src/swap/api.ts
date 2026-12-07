/** Same-origin client for the cross-chain swap proxy (`/api/chain/swap/*`). */
import { getTelegramInitData } from '../telegram/init-data';

export type CrossSwapProviderId = 'changenow' | 'simpleswap' | 'changelly';

export interface CrossSwapQuoteApi {
  provider: CrossSwapProviderId;
  /** `direct` = one provider hop; `two_leg` = A -> USDT -> B. */
  routeType?: 'direct' | 'two_leg' | undefined;
  bridgeAsset?: 'USDT' | undefined;
  /** Both legs for a 2-leg route. */
  legs?:
    | {
        provider: CrossSwapProviderId;
        fromAsset: { id: string; symbol: string; decimals: number };
        toAsset: { id: string; symbol: string; decimals: number };
        fromAmountRaw: string;
        toAmountRaw: string;
        toAmount: string;
        minAmountRaw: string | null;
      }[]
    | undefined;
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
  provider: CrossSwapProviderId;
  routeType?: 'direct' | 'two_leg' | undefined;
  bridgeAsset?: 'USDT' | undefined;
  id: string;
  fromAsset: { id: string; symbol: string; decimals: number };
  toAsset: { id: string; symbol: string; decimals: number };
  fromAmountRaw: string;
  payinAddress: string;
  payinExtraId: string | null;
  payoutAddress: string;
  status: string;
  createdAt: number;
  /** Both provider orders for a 2-leg route. */
  legs?:
    | {
        provider: CrossSwapProviderId;
        id: string;
        fromAsset: { id: string; symbol: string; decimals: number };
        toAsset: { id: string; symbol: string; decimals: number };
        fromAmountRaw: string;
        payinAddress: string;
        payinExtraId: string | null;
        status: string;
      }[]
    | undefined;
}

export type CrossSwapApiErrorCode =
  | 'invalid_request'
  | 'swap_unavailable'
  | 'amount_too_small'
  | 'amount_too_large'
  | 'pair_unavailable'
  | 'signing_disabled'
  | 'offline'
  | 'bad_response';

export interface CrossSwapApiErrorDetails {
  /** Provider minimum, in source major units, when the rejection reported one. */
  minAmount?: string | null | undefined;
  /** Provider maximum, in source major units, when the rejection reported one. */
  maxAmount?: string | null | undefined;
  /** Short provider explanation (never contains addresses, keys or order data). */
  message?: string | null | undefined;
}

export class CrossSwapApiError extends Error {
  readonly code: CrossSwapApiErrorCode;
  readonly reason: string | null;
  readonly minAmount: string | null;
  readonly maxAmount: string | null;
  readonly detail: string | null;

  constructor(
    code: CrossSwapApiErrorCode,
    reason: string | null = null,
    details: CrossSwapApiErrorDetails = {},
  ) {
    super(code);
    this.name = 'CrossSwapApiError';
    this.code = code;
    this.reason = reason;
    this.minAmount = details.minAmount ?? null;
    this.maxAmount = details.maxAmount ?? null;
    this.detail = details.message ?? null;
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
      provider?: CrossSwapProviderId | undefined;
      routeType?: 'direct' | 'two_leg' | undefined;
      bridgeAddress?: string | undefined;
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
    const details: CrossSwapApiErrorDetails = {
      minAmount: typeof record['minAmount'] === 'string' ? record['minAmount'] : null,
      maxAmount: typeof record['maxAmount'] === 'string' ? record['maxAmount'] : null,
      message: typeof record['message'] === 'string' ? record['message'] : null,
    };
    if (code === 'signing_disabled')
      throw new CrossSwapApiError('signing_disabled', reason, details);
    if (code === 'invalid_request') throw new CrossSwapApiError('invalid_request', reason, details);
    if (code === 'swap_unavailable')
      throw new CrossSwapApiError('swap_unavailable', reason, details);
    if (code === 'amount_too_small')
      throw new CrossSwapApiError('amount_too_small', reason, details);
    if (code === 'amount_too_large')
      throw new CrossSwapApiError('amount_too_large', reason, details);
    if (code === 'pair_unavailable')
      throw new CrossSwapApiError('pair_unavailable', reason, details);
    throw new CrossSwapApiError('offline', reason, details);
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

/**
 * Non-custodial cross-chain swap adapter (ChangeNOW v2 / LetsExchange-compatible REST).
 *
 * The wallet never holds user funds: the provider returns a deposit address (`payinAddress`) and
 * optional memo/tag (`payinExtraId`); the client signs and broadcasts the source-chain transfer
 * through its own ChainAdapter. Quotes and orders are created server-side so the provider key and
 * RPC traffic never reach the browser.
 */
import { z } from 'zod';
import { formatUnits, parseUnits } from '@onezerowallet/chain-evm';
import { cached, TTL } from '../ton/cache.js';
import { ProviderError, fetchJson, type FetchLike } from '../ton/http.js';
import { findSwapAsset, type SwapAssetConfig } from './assets.js';
import { isValidAddressForChain } from './address.js';

export type CrossSwapErrorCode =
  | 'invalid_request'
  | 'swap_unavailable'
  | 'amount_too_small'
  | 'amount_too_large'
  | 'pair_unavailable';

/** Actionable, non-sensitive details for a rejected quote/order (major units as the provider sent). */
export interface CrossSwapErrorDetails {
  minAmount?: string;
  maxAmount?: string;
  message?: string;
}

export class CrossSwapError extends Error {
  readonly code: CrossSwapErrorCode;
  readonly reason: string;
  readonly details: CrossSwapErrorDetails;

  constructor(
    code: CrossSwapErrorCode,
    reason: string = code,
    details: CrossSwapErrorDetails = {},
  ) {
    super(code);
    this.name = 'CrossSwapError';
    this.code = code;
    this.reason = reason;
    this.details = details;
  }
}

/** Codes that describe a user-fixable request rather than an outage (HTTP 400, never 503). */
export function isCrossSwapClientError(code: CrossSwapErrorCode): boolean {
  return (
    code === 'invalid_request' ||
    code === 'amount_too_small' ||
    code === 'amount_too_large' ||
    code === 'pair_unavailable'
  );
}

export interface CrossSwapConfig {
  /** Provider API base, e.g. https://api.changenow.io */
  apiBase: string;
  /** Optional integrator key. Unset means cross-chain swaps are unavailable (fail closed). */
  apiKey?: string | undefined;
  priceApiBase?: string | undefined;
}

export const DEFAULT_CROSS_SWAP_API_BASE = 'https://api.changenow.io';

function optionalUrl(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  return z.url().safeParse(value).success ? value : undefined;
}

function optionalSecret(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  return value ? value : undefined;
}

export function loadCrossSwapConfig(
  env: Record<string, string | undefined> = process.env,
): CrossSwapConfig {
  const config: CrossSwapConfig = {
    apiBase: (optionalUrl(env['SWAP_API_BASE']) ?? DEFAULT_CROSS_SWAP_API_BASE).replace(/\/+$/, ''),
  };
  const apiKey = optionalSecret(env['SWAP_API_KEY']);
  if (apiKey) config.apiKey = apiKey;
  return config;
}

export interface CrossSwapQuoteRequest {
  fromAsset: string;
  toAsset: string;
  /** Source amount in smallest units (decimal string). */
  fromAmountRaw: string;
}

export interface CrossSwapQuote {
  provider: 'changenow';
  fromAsset: SwapAssetConfig;
  toAsset: SwapAssetConfig;
  fromAmountRaw: string;
  toAmountRaw: string;
  /** Human-readable output amount. */
  toAmount: string;
  /** Provider minimum, in source smallest units. */
  minAmountRaw: string | null;
  /** Output per input unit (major units). */
  rate: number;
  estimatedTimeSeconds: number | null;
  /** Provider-reported network fee in source smallest units, when supplied. */
  networkFeeRaw: string | null;
  updatedAt: number;
}

export interface CrossSwapCreateRequest extends CrossSwapQuoteRequest {
  payoutAddress: string;
  refundAddress?: string | undefined;
}

export interface CrossSwapOrder {
  provider: 'changenow';
  id: string;
  fromAsset: SwapAssetConfig;
  toAsset: SwapAssetConfig;
  fromAmountRaw: string;
  payinAddress: string;
  payinExtraId: string | null;
  payoutAddress: string;
  status: string;
  createdAt: number;
}

export interface CrossSwapOptions {
  config: CrossSwapConfig;
  fetchImpl?: FetchLike | undefined;
  now?: (() => number) | undefined;
  signal?: AbortSignal | undefined;
}

const PROVIDER_PREFIX = '/v2/exchange';

function requireAsset(id: string, role: 'from' | 'to'): SwapAssetConfig {
  const asset = findSwapAsset(id);
  if (!asset) throw new CrossSwapError('invalid_request', `unknown_${role}_asset`);
  return asset;
}

function majorAmount(raw: string, asset: SwapAssetConfig): string {
  if (!/^\d+$/.test(raw) || BigInt(raw) <= 0n) {
    throw new CrossSwapError('invalid_request', 'invalid_amount');
  }
  return formatUnits(BigInt(raw), asset.decimals);
}

function query(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) search.set(key, value);
  }
  return search.toString();
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function numberField(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function stringField(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function ensureConfigured(options: CrossSwapOptions): string {
  const key = options.config.apiKey;
  if (!key) throw new CrossSwapError('swap_unavailable', 'not_configured');
  return key;
}

/**
 * Classify an upstream 4xx rejection into an actionable error.
 *
 * ChangeNOW (and LetsExchange-shaped providers) answer a bad quote with a JSON body such as
 * `{ "error": "deposit_too_small", "minAmount": "0.001" }`, `{ "error": "out_of_range" }` or
 * `{ "error": "currency_is_not_available" }`. Only the fields below are read — never headers,
 * keys or arbitrary upstream text — and the raw message is dropped unless it is a short string.
 */
export function classifySwapRejection(payload: unknown): CrossSwapError | null {
  const body = record(payload);
  if (!body) return null;
  const codeText = (stringField(body['error']) ?? '').toLowerCase();
  const messageText = stringField(body['message']) ?? stringField(body['error_description']);
  const minAmount = stringField(body['minAmount']) ?? stringField(body['min']);
  const maxAmount = stringField(body['maxAmount']) ?? stringField(body['max']);
  const message = messageText !== null && messageText.length <= 200 ? messageText : undefined;

  if (maxAmount !== null) {
    return new CrossSwapError('amount_too_large', 'amount_too_large', {
      maxAmount,
      ...(message !== undefined ? { message } : {}),
    });
  }
  if (minAmount !== null) {
    return new CrossSwapError('amount_too_small', 'amount_too_small', {
      minAmount,
      ...(message !== undefined ? { message } : {}),
    });
  }
  if (/too_small|toosmall|out_of_range|outofrange|below|minimum|min_amount/.test(codeText)) {
    return new CrossSwapError('amount_too_small', 'amount_too_small', {
      ...(message !== undefined ? { message } : {}),
    });
  }
  if (/too_large|toolarge|exceed|maximum|max_amount/.test(codeText)) {
    return new CrossSwapError('amount_too_large', 'amount_too_large', {
      ...(message !== undefined ? { message } : {}),
    });
  }
  if (
    /pair|currency|unsupported|not_available|notavailable|unavailable|maintenance|disabled|not_supported/.test(
      codeText,
    )
  ) {
    return new CrossSwapError('pair_unavailable', 'pair_unavailable', {
      ...(message !== undefined ? { message } : {}),
    });
  }
  return null;
}

/** Short, best-effort lookup used to populate `minAmount` when a rejection omitted it. */
/** Timeout for the provider-minimum fallbacks (min-amount is sometimes slow, not down). */
export const MIN_AMOUNT_TIMEOUT_MS = 5_000;

/**
 * Read a provider minimum from any of the shapes ChangeNOW uses: a numeric field, a numeric
 * string, or a nested object. Returns null when no usable positive number is present.
 */
export function readProviderMinAmount(payload: unknown): string | null {
  const body = record(payload);
  if (!body) return null;
  // `/v2/exchange/range` nests the bounds: { from: { minAmount, maxAmount } }.
  const fromRange = record(body['from']);
  for (const candidate of [
    body['minAmount'],
    body['min'],
    body['minimum'],
    fromRange?.['minAmount'],
    fromRange?.['min'],
  ]) {
    const text = stringField(candidate);
    if (text !== null && /^\d+(?:\.\d+)?$/.test(text) && Number(text) > 0) return text;
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
      return String(candidate);
    }
  }
  return null;
}

/** Provider query shared by estimated-amount, min-amount and range so they never diverge. */
function pairParams(from: SwapAssetConfig, to: SwapAssetConfig): Record<string, string> {
  return {
    fromCurrency: from.providerCurrency,
    toCurrency: to.providerCurrency,
    fromNetwork: from.providerNetwork,
    toNetwork: to.providerNetwork,
  };
}

/**
 * Best-effort provider minimum for a pair.
 *
 * `/v2/exchange/min-amount` is tried first with a 5s budget; if it fails or returns an
 * unparseable body, `/v2/exchange/range` is tried with the same budget. Both use the exact
 * `(fromCurrency, toCurrency, fromNetwork, toNetwork)` identifiers as the quote request, so a
 * mapping bug in one call is a mapping bug in all of them (covered by a test).
 */
export async function fetchProviderMinAmount(
  from: SwapAssetConfig,
  to: SwapAssetConfig,
  options: CrossSwapOptions,
): Promise<string | null> {
  const apiKey = options.config.apiKey;
  if (!apiKey) return null;
  const params = query({ ...pairParams(from, to), flow: 'standard', api_key: apiKey });
  for (const path of ['/min-amount', '/range']) {
    try {
      const json = await fetchJson<unknown>(
        'swap',
        `${options.config.apiBase}${PROVIDER_PREFIX}${path}?${params}`,
        {
          fetchImpl: options.fetchImpl,
          signal: options.signal,
          timeoutMs: MIN_AMOUNT_TIMEOUT_MS,
        },
      );
      const minAmount = readProviderMinAmount(json);
      if (minAmount !== null) return minAmount;
    } catch {
      // Try the next endpoint; both failing falls back to the generic copy.
    }
  }
  return null;
}

function quoteParams(
  from: SwapAssetConfig,
  to: SwapAssetConfig,
  amount: string,
  apiKey: string,
): string {
  return query({
    ...pairParams(from, to),
    fromAmount: amount,
    flow: 'standard',
    type: 'direct',
    api_key: apiKey,
  });
}

export async function getCrossSwapQuote(
  request: CrossSwapQuoteRequest,
  options: CrossSwapOptions,
): Promise<CrossSwapQuote> {
  const apiKey = ensureConfigured(options);
  const from = requireAsset(request.fromAsset, 'from');
  const to = requireAsset(request.toAsset, 'to');
  if (from.id === to.id) throw new CrossSwapError('invalid_request', 'same_asset');
  const amount = majorAmount(request.fromAmountRaw, from);
  const now = options.now ?? Date.now;

  try {
    return await cached(
      `swap:quote:${from.id}:${to.id}:${request.fromAmountRaw}`,
      TTL.priceMs,
      async () => {
        const json = await fetchJson<unknown>(
          'swap',
          `${options.config.apiBase}${PROVIDER_PREFIX}/estimated-amount?${quoteParams(from, to, amount, apiKey)}`,
          { fetchImpl: options.fetchImpl, signal: options.signal, readErrorBody: true },
        );
        const body = record(json);
        const toAmountText =
          (body && stringField(body['toAmount'])) ??
          (body && stringField(body['estimatedAmount'])) ??
          null;
        const toAmountRaw = toAmountText !== null ? parseUnits(toAmountText, to.decimals) : null;
        if (toAmountRaw === null || toAmountRaw <= 0n) {
          throw new CrossSwapError('swap_unavailable', 'no_quote');
        }
        const minText =
          (body && stringField(body['minAmount'])) ??
          (body && stringField(body['minimum'])) ??
          null;
        const minRaw = minText !== null ? parseUnits(minText, from.decimals) : null;
        const feeText = body ? stringField(body['networkFee']) : null;
        const feeRaw = feeText !== null ? parseUnits(feeText, from.decimals) : null;
        const fromMajor = Number(formatUnits(BigInt(request.fromAmountRaw), from.decimals));
        const toMajor = Number(formatUnits(toAmountRaw, to.decimals));
        const rate = fromMajor > 0 ? toMajor / fromMajor : 0;
        if (!Number.isFinite(rate) || rate <= 0) {
          throw new CrossSwapError('swap_unavailable', 'no_quote');
        }
        return {
          provider: 'changenow' as const,
          fromAsset: from,
          toAsset: to,
          fromAmountRaw: request.fromAmountRaw,
          toAmountRaw: toAmountRaw.toString(),
          toAmount: formatUnits(toAmountRaw, to.decimals),
          minAmountRaw: minRaw === null ? null : minRaw.toString(),
          rate,
          estimatedTimeSeconds:
            numberField(body?.['estimatedTime']) ??
            numberField(body?.['transactionSpeedForecast']) ??
            null,
          networkFeeRaw: feeRaw === null ? null : feeRaw.toString(),
          updatedAt: now(),
        };
      },
      now,
    );
  } catch (error) {
    if (error instanceof CrossSwapError) throw error;
    if (error instanceof ProviderError) {
      const classified = await classifyProviderFailure(error, from, to, options, amount);
      if (classified) throw classified;
      throw new CrossSwapError('swap_unavailable', 'provider_unavailable');
    }
    throw error;
  }
}

/**
 * Turn an upstream failure into a structured swap error.
 *
 * ChangeNOW answers a dust amount with a generic 400 (`pair_is_inactive`, `not_valid_params`)
 * that carries no `minAmount`, so ANY 4xx (other than an explicit too-large) is cross-checked
 * against `/v2/exchange/min-amount` for this pair:
 *
 * - minimum resolved and the requested amount is below it → `amount_too_small` + `minAmount`
 *   (the UI shows "Minimum swap amount is ~X" with the "Use min" chip).
 * - minimum resolved and the amount is not below it, or the lookup failed → the classified
 *   `amount_too_small`, or `pair_unavailable` when the provider refused the request.
 * - 5xx, timeouts and network errors → `null`, i.e. a genuine `swap_unavailable` outage (HTTP 503).
 */
async function classifyProviderFailure(
  error: ProviderError,
  from: SwapAssetConfig,
  to: SwapAssetConfig,
  options: CrossSwapOptions,
  fromAmountMajor: string,
): Promise<CrossSwapError | null> {
  const status = error.status;
  if (status === null || status < 400 || status >= 500) return null;
  const classified = classifySwapRejection(error.body);
  if (classified?.code === 'amount_too_large') return classified;

  const minAmount = await fetchProviderMinAmount(from, to, options);
  const requested = Number(fromAmountMajor);
  const minimum = minAmount === null ? Number.NaN : Number(minAmount);
  if (
    minAmount !== null &&
    Number.isFinite(minimum) &&
    minimum > 0 &&
    (!Number.isFinite(requested) || requested < minimum)
  ) {
    return new CrossSwapError('amount_too_small', 'amount_too_small', {
      minAmount,
      ...(classified?.details.message !== undefined ? { message: classified.details.message } : {}),
    });
  }
  return classified ?? new CrossSwapError('pair_unavailable', 'pair_unavailable');
}

export async function createCrossSwapOrder(
  request: CrossSwapCreateRequest,
  options: CrossSwapOptions,
): Promise<CrossSwapOrder> {
  const apiKey = ensureConfigured(options);
  const from = requireAsset(request.fromAsset, 'from');
  const to = requireAsset(request.toAsset, 'to');
  if (from.id === to.id) throw new CrossSwapError('invalid_request', 'same_asset');
  const amount = majorAmount(request.fromAmountRaw, from);
  const payoutAddress = request.payoutAddress.trim();
  if (
    payoutAddress.length < 8 ||
    payoutAddress.length > 200 ||
    /[\s<>]/.test(payoutAddress) ||
    // Format must match the DESTINATION chain (an EVM address can never be an XRP payout).
    !isValidAddressForChain(to.chain, payoutAddress)
  ) {
    throw new CrossSwapError('invalid_request', 'invalid_payout_address');
  }

  try {
    const json = await fetchJson<unknown>('swap', `${options.config.apiBase}${PROVIDER_PREFIX}`, {
      method: 'POST',
      readErrorBody: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        fromCurrency: from.providerCurrency,
        toCurrency: to.providerCurrency,
        fromNetwork: from.providerNetwork,
        toNetwork: to.providerNetwork,
        fromAmount: amount,
        address: payoutAddress,
        ...(request.refundAddress !== undefined && request.refundAddress.trim() !== ''
          ? { refundAddress: request.refundAddress.trim() }
          : {}),
        flow: 'standard',
        type: 'direct',
        api_key: apiKey,
      }),
      fetchImpl: options.fetchImpl,
      signal: options.signal,
    });
    const body = record(json);
    const id = body ? (stringField(body['id']) ?? stringField(body['orderId'])) : null;
    const payinAddress = body
      ? (stringField(body['payinAddress']) ?? stringField(body['depositAddress']))
      : null;
    if (!id || !payinAddress) throw new CrossSwapError('swap_unavailable', 'no_order');
    const payinExtraId =
      (body && stringField(body['payinExtraId'])) ??
      (body && stringField(body['depositExtraId'])) ??
      null;
    // The provider hands us the deposit address the user's funds go to: a malformed one for the
    // SOURCE chain is a provider fault, so fail closed instead of showing it for payment.
    if (!isValidAddressForChain(from.chain, payinAddress)) {
      throw new CrossSwapError('swap_unavailable', 'invalid_payin_address');
    }
    return {
      provider: 'changenow',
      id,
      fromAsset: from,
      toAsset: to,
      fromAmountRaw: request.fromAmountRaw,
      payinAddress,
      payinExtraId,
      payoutAddress,
      status: (body && stringField(body['status'])) ?? 'new',
      createdAt: (options.now ?? Date.now)(),
    };
  } catch (error) {
    if (error instanceof CrossSwapError) throw error;
    if (error instanceof ProviderError) {
      const classified = await classifyProviderFailure(error, from, to, options, amount);
      if (classified) throw classified;
      throw new CrossSwapError('swap_unavailable', 'provider_unavailable');
    }
    throw error;
  }
}

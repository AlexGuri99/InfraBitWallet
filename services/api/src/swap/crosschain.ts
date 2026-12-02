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

export type CrossSwapErrorCode = 'invalid_request' | 'swap_unavailable';

export class CrossSwapError extends Error {
  readonly code: CrossSwapErrorCode;
  readonly reason: string;

  constructor(code: CrossSwapErrorCode, reason: string = code) {
    super(code);
    this.name = 'CrossSwapError';
    this.code = code;
    this.reason = reason;
  }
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

function quoteParams(
  from: SwapAssetConfig,
  to: SwapAssetConfig,
  amount: string,
  apiKey: string,
): string {
  return query({
    fromCurrency: from.providerCurrency,
    toCurrency: to.providerCurrency,
    fromNetwork: from.providerNetwork,
    toNetwork: to.providerNetwork,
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
          { fetchImpl: options.fetchImpl, signal: options.signal },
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
    if (error instanceof ProviderError)
      throw new CrossSwapError('swap_unavailable', 'provider_unavailable');
    throw error;
  }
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
  if (payoutAddress.length < 8 || payoutAddress.length > 200 || /[\s<>]/.test(payoutAddress)) {
    throw new CrossSwapError('invalid_request', 'invalid_payout_address');
  }

  try {
    const json = await fetchJson<unknown>('swap', `${options.config.apiBase}${PROVIDER_PREFIX}`, {
      method: 'POST',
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
    if (error instanceof ProviderError)
      throw new CrossSwapError('swap_unavailable', 'provider_unavailable');
    throw error;
  }
}

/**
 * ChangeNOW v2 adapter (the primary cross-chain provider).
 *
 * The wallet never holds user funds: the provider returns a deposit address (`payinAddress`) and
 * optional memo/tag (`payinExtraId`); the client signs and broadcasts the source-chain transfer
 * through its own ChainAdapter. Quotes and orders are created server-side so the provider key and
 * RPC traffic never reach the browser.
 *
 * Docs: https://changenow.io/api/docs (v2 `estimated-amount`, `min-amount`, `range`, exchange).
 */
import { formatUnits, parseUnits } from '@onezerowallet/chain-evm';
import { fetchJson, ProviderError } from '../ton/http.js';
import type { SwapAssetConfig } from './assets.js';
import {
  classifySwapRejection,
  CrossSwapError,
  firstString,
  numberField,
  readProviderMinAmount,
  record,
  stringField,
} from './swap-error.js';
import type {
  ProviderCallOptions,
  ProviderCreateInput,
  ProviderOrder,
  ProviderQuote,
  ProviderQuoteInput,
} from './provider-types.js';

export const DEFAULT_CHANGENOW_API_BASE = 'https://api.changenow.io';

const PREFIX = '/v2/exchange';

/** Timeout for the provider-minimum fallbacks (min-amount is sometimes slow, not down). */
export const MIN_AMOUNT_TIMEOUT_MS = 5_000;

export interface ChangeNowConfig {
  base: string;
  apiKey: string;
}

function query(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) search.set(key, value);
  }
  return search.toString();
}

function majorAmount(raw: string, asset: SwapAssetConfig): string {
  if (!/^\d+$/.test(raw) || BigInt(raw) <= 0n) {
    throw new CrossSwapError('invalid_request', 'invalid_amount');
  }
  return formatUnits(BigInt(raw), asset.decimals);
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

/**
 * Best-effort provider minimum for a pair.
 *
 * `/v2/exchange/min-amount` is tried first with a 5s budget; if it fails or returns an
 * unparseable body, `/v2/exchange/range` is tried with the same budget.
 */
async function fetchProviderMinAmount(
  from: SwapAssetConfig,
  to: SwapAssetConfig,
  config: ChangeNowConfig,
  options: ProviderCallOptions,
): Promise<string | null> {
  const params = query({ ...pairParams(from, to), flow: 'standard', api_key: config.apiKey });
  for (const path of ['/min-amount', '/range']) {
    try {
      const json = await fetchJson<unknown>('swap', `${config.base}${PREFIX}${path}?${params}`, {
        fetchImpl: options.fetchImpl,
        signal: options.signal,
        timeoutMs: MIN_AMOUNT_TIMEOUT_MS,
      });
      const minAmount = readProviderMinAmount(json);
      if (minAmount !== null) return minAmount;
    } catch {
      // Try the next endpoint; both failing falls back to the generic copy.
    }
  }
  return null;
}

/**
 * Turn an upstream failure into a structured swap error.
 *
 * ChangeNOW answers a dust amount with a generic 400 (`pair_is_inactive`, `not_valid_params`) that
 * carries no `minAmount`, so ANY 4xx (other than an explicit too-large) is cross-checked against
 * `/v2/exchange/min-amount` for this pair.
 *
 * - minimum resolved and the requested amount is below it → `amount_too_small` + `minAmount`.
 * - minimum resolved and the amount is not below it → the classified error, or `pair_unavailable`.
 * - 5xx, timeouts and network errors → `null`, i.e. a genuine `swap_unavailable` outage.
 */
async function classifyProviderFailure(
  error: ProviderError,
  from: SwapAssetConfig,
  to: SwapAssetConfig,
  config: ChangeNowConfig,
  options: ProviderCallOptions,
  fromAmountMajor: string,
): Promise<CrossSwapError | null> {
  const status = error.status;
  if (status === null || status < 400 || status >= 500) return null;
  const classified = classifySwapRejection(error.body);
  if (classified?.code === 'amount_too_large') return classified;

  const minAmount = await fetchProviderMinAmount(from, to, config, options);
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

export async function changeNowQuote(
  input: ProviderQuoteInput,
  config: ChangeNowConfig,
  options: ProviderCallOptions = {},
): Promise<ProviderQuote> {
  const { from, to } = input;
  const amount = majorAmount(input.fromAmountRaw, from);

  try {
    const json = await fetchJson<unknown>(
      'swap',
      `${config.base}${PREFIX}/estimated-amount?${quoteParams(from, to, amount, config.apiKey)}`,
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
      (body && stringField(body['minAmount'])) ?? (body && stringField(body['minimum'])) ?? null;
    const minRaw = minText !== null ? parseUnits(minText, from.decimals) : null;
    const feeText = body ? stringField(body['networkFee']) : null;
    const feeRaw = feeText !== null ? parseUnits(feeText, from.decimals) : null;
    const fromMajor = Number(formatUnits(BigInt(input.fromAmountRaw), from.decimals));
    const toMajor = Number(formatUnits(toAmountRaw, to.decimals));
    const rate = fromMajor > 0 ? toMajor / fromMajor : 0;
    if (!Number.isFinite(rate) || rate <= 0) {
      throw new CrossSwapError('swap_unavailable', 'no_quote');
    }
    return {
      provider: 'changenow',
      toAmountRaw: toAmountRaw.toString(),
      toAmount: formatUnits(toAmountRaw, to.decimals),
      minAmountRaw: minRaw === null ? null : minRaw.toString(),
      networkFeeRaw: feeRaw === null ? null : feeRaw.toString(),
      estimatedTimeSeconds:
        numberField(body?.['estimatedTime']) ??
        numberField(body?.['transactionSpeedForecast']) ??
        null,
    };
  } catch (error) {
    if (error instanceof CrossSwapError) throw error;
    if (error instanceof ProviderError) {
      const classified = await classifyProviderFailure(error, from, to, config, options, amount);
      if (classified) throw classified;
      throw new CrossSwapError('swap_unavailable', 'provider_unavailable');
    }
    throw error;
  }
}

export async function changeNowCreate(
  input: ProviderCreateInput,
  config: ChangeNowConfig,
  options: ProviderCallOptions = {},
): Promise<ProviderOrder> {
  const { from, to } = input;
  const amount = majorAmount(input.fromAmountRaw, from);

  try {
    const json = await fetchJson<unknown>('swap', `${config.base}${PREFIX}`, {
      method: 'POST',
      readErrorBody: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        fromCurrency: from.providerCurrency,
        toCurrency: to.providerCurrency,
        fromNetwork: from.providerNetwork,
        toNetwork: to.providerNetwork,
        fromAmount: amount,
        address: input.payoutAddress,
        ...(input.refundAddress !== undefined && input.refundAddress.trim() !== ''
          ? { refundAddress: input.refundAddress.trim() }
          : {}),
        flow: 'standard',
        type: 'direct',
        api_key: config.apiKey,
      }),
      fetchImpl: options.fetchImpl,
      signal: options.signal,
    });
    const body = record(json);
    const id = body ? firstString(body, ['id', 'orderId', 'order_id']) : null;
    const payinAddress = body
      ? firstString(body, ['payinAddress', 'depositAddress', 'deposit_address'])
      : null;
    if (!id || !payinAddress) throw new CrossSwapError('swap_unavailable', 'no_order');
    const payinExtraId = body
      ? firstString(body, ['payinExtraId', 'depositExtraId', 'deposit_extra_id'])
      : null;
    return {
      provider: 'changenow',
      id,
      payinAddress,
      payinExtraId,
      status: (body && stringField(body['status'])) ?? 'new',
    };
  } catch (error) {
    if (error instanceof CrossSwapError) throw error;
    if (error instanceof ProviderError) {
      const classified = await classifyProviderFailure(error, from, to, config, options, amount);
      if (classified) throw classified;
      throw new CrossSwapError('swap_unavailable', 'provider_unavailable');
    }
    throw error;
  }
}

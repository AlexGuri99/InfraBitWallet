/**
 * SimpleSwap v3 adapter — fallback #1 in the cross-chain provider cascade.
 *
 * Endpoints (per the SimpleSwap v3 API): `GET /v3/estimates` for a rate and
 * `POST /v3/exchanges` for an order. Authentication is the `x-api-key` header. The adapter is only
 * attempted when `SIMPLESWAP_API_KEY` is configured; otherwise it is skipped gracefully.
 *
 * Docs: https://simpleswap.io/api/v3 (parameter/response names are read tolerantly below because
 * v3 returns snake_case on some deployments and camelCase on others).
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

export const DEFAULT_SIMPLESWAP_API_BASE = 'https://api.simpleswap.io';

/** Budget for the best-effort minimum lookup (slow is not the same as down). */
const MIN_AMOUNT_TIMEOUT_MS = 5_000;

export interface SimpleSwapConfig {
  base: string;
  apiKey: string;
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

function assetTicker(asset: SwapAssetConfig): string {
  // Native coins use their bare ticker. Tokens keep the network-qualified form; these mappings
  // must be reviewed against the live SimpleSwap catalogue before keys are enabled (see
  // docs/DECISIONS.md — the adapter is skipped when SIMPLESWAP_API_KEY is unset).
  return asset.providerCurrency === asset.providerNetwork
    ? asset.providerCurrency
    : `${asset.providerCurrency}-${asset.providerNetwork}`;
}

function mapError(error: unknown): never {
  if (error instanceof CrossSwapError) throw error;
  if (error instanceof ProviderError) {
    const classified = classifySwapRejection(error.body);
    if (classified) throw classified;
    throw new CrossSwapError('swap_unavailable', 'provider_unavailable');
  }
  throw error;
}

/**
 * Best-effort SimpleSwap minimum for the source currency, in major units.
 *
 * SimpleSwap v3 has no dedicated pair-minimum call, so the per-currency limits endpoint is queried
 * and any `min`-shaped field is accepted (`readProviderMinAmount` understands the documented
 * spellings). Any failure returns null and the caller keeps its generic copy — the lookup is an
 * improvement, never a dependency.
 */
export async function simpleSwapMinAmount(
  from: SwapAssetConfig,
  config: SimpleSwapConfig,
  options: ProviderCallOptions,
): Promise<string | null> {
  try {
    const json = await fetchJson<unknown>(
      'swap',
      `${config.base}/v3/currencies/${encodeURIComponent(assetTicker(from))}?fixed=false`,
      {
        headers: { 'x-api-key': config.apiKey },
        fetchImpl: options.fetchImpl,
        signal: options.signal,
        timeoutMs: MIN_AMOUNT_TIMEOUT_MS,
      },
    );
    return readProviderMinAmount(json);
  } catch {
    return null;
  }
}

export async function simpleSwapQuote(
  input: ProviderQuoteInput,
  config: SimpleSwapConfig,
  options: ProviderCallOptions = {},
): Promise<ProviderQuote> {
  const { from, to } = input;
  const amount = majorAmount(input.fromAmountRaw, from);
  const params = query({
    currency_from: assetTicker(from),
    currency_to: assetTicker(to),
    amount,
    fixed: 'false',
  });
  try {
    const json = await fetchJson<unknown>('swap', `${config.base}/v3/estimates?${params}`, {
      headers: { 'x-api-key': config.apiKey },
      fetchImpl: options.fetchImpl,
      signal: options.signal,
      readErrorBody: true,
    });
    const body = record(json);
    const toAmountText = firstString(body, [
      'estimatedAmount',
      'estimated_amount',
      'amountTo',
      'amount_to',
      'toAmount',
    ]);
    const toAmountRaw = toAmountText !== null ? parseUnits(toAmountText, to.decimals) : null;
    if (toAmountRaw === null || toAmountRaw <= 0n) {
      throw new CrossSwapError('swap_unavailable', 'no_quote');
    }
    const minRaw =
      readProviderMinAmount(body) !== null
        ? parseUnits(readProviderMinAmount(body) ?? '0', from.decimals)
        : null;
    const fromMajor = Number(formatUnits(BigInt(input.fromAmountRaw), from.decimals));
    const toMajor = Number(formatUnits(toAmountRaw, to.decimals));
    const rate = fromMajor > 0 ? toMajor / fromMajor : 0;
    if (!Number.isFinite(rate) || rate <= 0) {
      throw new CrossSwapError('swap_unavailable', 'no_quote');
    }
    const timeText = body ? firstString(body, ['estimatedTime', 'estimated_time']) : null;
    return {
      provider: 'simpleswap',
      toAmountRaw: toAmountRaw.toString(),
      toAmount: formatUnits(toAmountRaw, to.decimals),
      minAmountRaw: minRaw === null ? null : minRaw.toString(),
      networkFeeRaw: null,
      estimatedTimeSeconds:
        numberField(timeText) ?? (body ? numberField(body['duration']) : null) ?? null,
    };
  } catch (error) {
    mapError(error);
  }
}

export async function simpleSwapCreate(
  input: ProviderCreateInput,
  config: SimpleSwapConfig,
  options: ProviderCallOptions = {},
): Promise<ProviderOrder> {
  const { from, to } = input;
  const amount = majorAmount(input.fromAmountRaw, from);
  try {
    const json = await fetchJson<unknown>('swap', `${config.base}/v3/exchanges`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': config.apiKey },
      body: JSON.stringify({
        currency_from: assetTicker(from),
        currency_to: assetTicker(to),
        amount,
        address: input.payoutAddress,
        ...(input.refundAddress !== undefined && input.refundAddress.trim() !== ''
          ? { refund_address: input.refundAddress.trim() }
          : {}),
      }),
      fetchImpl: options.fetchImpl,
      signal: options.signal,
      readErrorBody: true,
    });
    const body = record(json);
    const id = body ? firstString(body, ['exchange_id', 'exchangeId', 'id']) : null;
    const payinAddress = body
      ? firstString(body, ['address_from', 'addressFrom', 'deposit_address', 'depositAddress'])
      : null;
    if (!id || !payinAddress) throw new CrossSwapError('swap_unavailable', 'no_order');
    return {
      provider: 'simpleswap',
      id,
      payinAddress,
      payinExtraId: body ? firstString(body, ['extra_id_from', 'extraIdFrom']) : null,
      status: (body && stringField(body['status'])) ?? 'new',
    };
  } catch (error) {
    mapError(error);
  }
}

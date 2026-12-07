/**
 * Changelly v2 adapter — fallback #2 in the cross-chain provider cascade.
 *
 * Endpoints (Changelly Exchange API v2): `POST /float/get-exchange-amount` for a rate and
 * `POST /float/create-transaction` for an order. Authentication is the `X-Api-Key` header (the
 * Base64 SHA-256 of the DER public key, supplied as `CHANGELLY_API_KEY`) plus `X-Api-Signature`,
 * an **RSA-SHA256** signature of the serialized request body made with the PEM
 * `CHANGELLY_PRIVATE_KEY` (`crypto.sign('sha256', body, privateKey)` → Base64). Only attempted when
 * both keys are configured.
 *
 * Docs: https://docs.changelly.com/api/ (v2). Response field names are read tolerantly because
 * deployments differ between `result`/`amount` and `id`/`transactionId`.
 *
 * NOTE: the signing digest is covered by a unit test with a generated RSA keypair; a live-key
 * exchange is still untested. The adapter is disabled by default (no keys); see docs/DECISIONS.md.
 */
import { sign as signRsa } from 'node:crypto';
import { formatUnits, parseUnits } from '@onezerowallet/chain-evm';
import { fetchJson, ProviderError } from '../ton/http.js';
import type { SwapAssetConfig } from './assets.js';
import {
  classifySwapRejection,
  CrossSwapError,
  firstString,
  numberField,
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

export const DEFAULT_CHANGELLY_API_BASE = 'https://api.changelly.com/v2';

export interface ChangellyConfig {
  base: string;
  apiKey: string;
  privateKey: string;
}

function majorAmount(raw: string, asset: SwapAssetConfig): string {
  if (!/^\d+$/.test(raw) || BigInt(raw) <= 0n) {
    throw new CrossSwapError('invalid_request', 'invalid_amount');
  }
  return formatUnits(BigInt(raw), asset.decimals);
}

function ticker(asset: SwapAssetConfig): string {
  // Native coins use their bare ticker. Token tickers must be reviewed against the live Changelly
  // catalogue before keys are enabled; this adapter is skipped when either key is unset.
  return asset.providerCurrency === asset.providerNetwork
    ? asset.providerCurrency
    : `${asset.providerCurrency}${asset.providerNetwork}`;
}

/**
 * Vercel environment variables commonly store the PEM with literal `\n` sequences instead of real
 * newlines. `crypto.sign` requires a real PEM, so restore them. A PEM that already has newlines is
 * returned unchanged.
 */
export function normalizePem(pem: string): string {
  return pem.includes('\\n') ? pem.replace(/\\n/g, '\n') : pem;
}

function signedHeaders(config: ChangellyConfig, body: string): Record<string, string> {
  let signature: string;
  try {
    signature = signRsa(
      'sha256',
      Buffer.from(body, 'utf8'),
      normalizePem(config.privateKey),
    ).toString('base64');
  } catch {
    throw new CrossSwapError('swap_unavailable', 'invalid_private_key');
  }
  return {
    'content-type': 'application/json',
    'x-api-key': config.apiKey,
    'x-api-signature': signature,
  };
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

export async function changellyQuote(
  input: ProviderQuoteInput,
  config: ChangellyConfig,
  options: ProviderCallOptions = {},
): Promise<ProviderQuote> {
  const { from, to } = input;
  const amount = majorAmount(input.fromAmountRaw, from);
  const payload = JSON.stringify({ from: ticker(from), to: ticker(to), amount });
  try {
    const json = await fetchJson<unknown>('swap', `${config.base}/float/get-exchange-amount`, {
      method: 'POST',
      headers: signedHeaders(config, payload),
      body: payload,
      fetchImpl: options.fetchImpl,
      signal: options.signal,
      readErrorBody: true,
    });
    const body = record(json);
    const result = body?.['result'];
    const toAmountText =
      firstString(body, ['amount', 'estimatedAmount', 'estimated_amount']) ??
      (typeof result === 'string' ? result : null);
    const toAmountRaw = toAmountText !== null ? parseUnits(toAmountText, to.decimals) : null;
    if (toAmountRaw === null || toAmountRaw <= 0n) {
      throw new CrossSwapError('swap_unavailable', 'no_quote');
    }
    const fromMajor = Number(formatUnits(BigInt(input.fromAmountRaw), from.decimals));
    const toMajor = Number(formatUnits(toAmountRaw, to.decimals));
    const rate = fromMajor > 0 ? toMajor / fromMajor : 0;
    if (!Number.isFinite(rate) || rate <= 0) {
      throw new CrossSwapError('swap_unavailable', 'no_quote');
    }
    return {
      provider: 'changelly',
      toAmountRaw: toAmountRaw.toString(),
      toAmount: formatUnits(toAmountRaw, to.decimals),
      minAmountRaw: null,
      networkFeeRaw: null,
      estimatedTimeSeconds: body ? numberField(body['estimatedTime']) : null,
    };
  } catch (error) {
    mapError(error);
  }
}

export async function changellyCreate(
  input: ProviderCreateInput,
  config: ChangellyConfig,
  options: ProviderCallOptions = {},
): Promise<ProviderOrder> {
  const { from, to } = input;
  const amount = majorAmount(input.fromAmountRaw, from);
  const payload = JSON.stringify({
    from: ticker(from),
    to: ticker(to),
    amount,
    address: input.payoutAddress,
    ...(input.refundAddress !== undefined && input.refundAddress.trim() !== ''
      ? { refundAddress: input.refundAddress.trim() }
      : {}),
  });
  try {
    const json = await fetchJson<unknown>('swap', `${config.base}/float/create-transaction`, {
      method: 'POST',
      headers: signedHeaders(config, payload),
      body: payload,
      fetchImpl: options.fetchImpl,
      signal: options.signal,
      readErrorBody: true,
    });
    const body = record(json);
    const result = record(body?.['result']);
    const id =
      firstString(body, ['id', 'transactionId', 'transaction_id']) ??
      (result ? firstString(result, ['id', 'transactionId', 'transaction_id']) : null);
    const payinAddress =
      firstString(body, ['payinAddress', 'depositAddress', 'deposit_address', 'address']) ??
      (result
        ? firstString(result, ['payinAddress', 'depositAddress', 'deposit_address', 'address'])
        : null);
    if (!id || !payinAddress) throw new CrossSwapError('swap_unavailable', 'no_order');
    return {
      provider: 'changelly',
      id,
      payinAddress,
      payinExtraId:
        firstString(body, ['payinExtraId', 'depositExtraId']) ??
        (result ? firstString(result, ['payinExtraId', 'depositExtraId']) : null),
      status:
        (body && stringField(body['status'])) ?? (result && stringField(result['status'])) ?? 'new',
    };
  } catch (error) {
    mapError(error);
  }
}

/**
 * Shared cross-chain swap error model.
 *
 * Providers (ChangeNOW, SimpleSwap, Changelly) all answer a rejected quote with a 4xx body, so the
 * classification below is provider-agnostic. Nothing here reads headers, keys or arbitrary upstream
 * text: only the documented fields are used and long messages are dropped.
 */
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

export function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

export function numberField(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

export function stringField(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** Read the first non-empty string among several provider field spellings. */
export function firstString(
  body: Record<string, unknown> | null,
  keys: readonly string[],
): string | null {
  if (!body) return null;
  for (const key of keys) {
    const value = stringField(body[key]);
    if (value !== null) return value;
  }
  return null;
}

/**
 * Classify an upstream 4xx rejection into an actionable error.
 *
 * The providers expose the same failure vocabulary in slightly different casing (`pair_is_inactive`,
 * `pairNotAvailable`, `currency_is_not_available`, ...), so the code text is matched below.
 */
export function classifySwapRejection(payload: unknown): CrossSwapError | null {
  const body = record(payload);
  if (!body) return null;
  const codeText = (stringField(body['error']) ?? stringField(body['code']) ?? '').toLowerCase();
  // Only the human message is surfaced; the machine code (e.g. `pair_is_inactive`) stays in `code`.
  const messageText = stringField(body['message']) ?? stringField(body['error_description']);
  const minAmount =
    stringField(body['minAmount']) ??
    stringField(body['min']) ??
    stringField(body['min_amount']) ??
    stringField(body['minFrom']);
  const maxAmount =
    stringField(body['maxAmount']) ??
    stringField(body['max']) ??
    stringField(body['max_amount']) ??
    stringField(body['maxFrom']);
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
  if (
    /too_small|toosmall|out_of_range|outofrange|below|minimum|min_amount|minamount/.test(codeText)
  ) {
    return new CrossSwapError('amount_too_small', 'amount_too_small', {
      ...(message !== undefined ? { message } : {}),
    });
  }
  if (/too_large|toolarge|exceed|maximum|max_amount|maxamount/.test(codeText)) {
    return new CrossSwapError('amount_too_large', 'amount_too_large', {
      ...(message !== undefined ? { message } : {}),
    });
  }
  if (
    /pair|currency|unsupported|not_available|notavailable|unavailable|maintenance|disabled|not_supported|notsupported/.test(
      codeText,
    )
  ) {
    return new CrossSwapError('pair_unavailable', 'pair_unavailable', {
      ...(message !== undefined ? { message } : {}),
    });
  }
  return null;
}

/**
 * Read a provider minimum from any of the shapes the providers use: a numeric field, a numeric
 * string, or a nested object. Returns null when no usable positive number is present.
 */
export function readProviderMinAmount(payload: unknown): string | null {
  const body = record(payload);
  if (!body) return null;
  const fromRange = record(body['from']);
  for (const candidate of [
    body['minAmount'],
    body['min'],
    body['minimum'],
    body['min_amount'],
    body['minFrom'],
    fromRange?.['minAmount'],
    fromRange?.['min'],
  ]) {
    const text = typeof candidate === 'string' ? candidate.trim() : null;
    if (text !== null && /^\d+(?:\.\d+)?$/.test(text) && Number(text) > 0) return text;
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
      return String(candidate);
    }
  }
  return null;
}

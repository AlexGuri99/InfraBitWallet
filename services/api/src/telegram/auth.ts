/**
 * Telegram WebApp `initData` verification (official Mini Apps spec).
 *
 * - `secret_key = HMAC_SHA256(key="WebAppData", message=bot_token)` — a RAW 32-byte digest
 * - `data_check_string` = every `key=value` pair except `hash` (so `signature`, `user`, `chat_*`
 *   and every other field are included), decoded once, sorted by key, joined with `\n`
 * - `hash` = hex HMAC_SHA256(key=secret_key BYTES, message=data_check_string), compared
 *   constant-time
 * - `auth_date` (Unix seconds) must be younger than 24 h and not more than 5 min in the future
 *
 * The secret key must be used as bytes, not as its hex text: `createHmac('sha256', secretKeyHex)`
 * keys with the 64 ASCII characters of the hex digest and produces a completely different MAC
 * (that mismatch was the production 401).
 *
 * Sources: https://core.telegram.org/bots/webapps ("Validating data received via the Mini App"),
 * Node `crypto` (HMAC-SHA-256, `timingSafeEqual`).
 *
 * The bot token and the raw header are never logged, returned or included in an error message.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export const MAX_AUTH_AGE_SECONDS = 24 * 60 * 60;
export const MAX_FUTURE_SKEW_SECONDS = 5 * 60;
/** Telegram initData is a short query string; anything larger is not a real payload. */
export const MAX_INIT_DATA_LENGTH = 8192;

export type InitDataFailure =
  | 'missing'
  | 'missing_hash'
  | 'malformed'
  | 'bad_auth_date'
  | 'expired'
  | 'future_skew'
  | 'hash_mismatch';

export type InitDataResult =
  { ok: true; userId: number | null; authDate: number } | { ok: false; error: InitDataFailure };

/** Constant-time comparison of two hex digests; length mismatch fails without leaking timing. */
function safeEqualHex(left: string, right: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(left) || !/^[0-9a-f]{64}$/i.test(right)) return false;
  const a = Buffer.from(left, 'hex');
  const b = Buffer.from(right, 'hex');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Parse the `user` JSON blob, returning a numeric id or null (never throws). */
function readUserId(raw: string | null): number | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed !== null && typeof parsed === 'object') {
      const id = (parsed as { id?: unknown }).id;
      if (typeof id === 'number' && Number.isSafeInteger(id) && id > 0) return id;
    }
  } catch {
    // Malformed user JSON is not fatal: the hash already proved authenticity.
  }
  return null;
}

/**
 * Telegram's `data_check_string`: every pair except `hash`, decoded values, sorted by key.
 * Returns null when there is nothing to check (only a hash was sent).
 */
function dataCheckString(params: URLSearchParams): string | null {
  const pairs: string[] = [];
  for (const [key, value] of params.entries()) {
    if (key === 'hash') continue;
    pairs.push(`${key}=${value}`);
  }
  if (pairs.length === 0) return null;
  pairs.sort();
  return pairs.join('\n');
}

export function verifyTelegramInitData(
  initData: string | null | undefined,
  botToken: string,
  nowMs: number = Date.now(),
): InitDataResult {
  if (typeof initData !== 'string' || initData.trim() === '') {
    return { ok: false, error: 'missing' };
  }
  if (initData.length > MAX_INIT_DATA_LENGTH) return { ok: false, error: 'malformed' };

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(initData);
  } catch {
    return { ok: false, error: 'malformed' };
  }
  const hash = params.get('hash');
  if (!hash) return { ok: false, error: 'missing_hash' };

  const checkString = dataCheckString(params);
  if (checkString === null) return { ok: false, error: 'malformed' };

  // Raw digest bytes — never the hex text (see the module comment).
  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secretKey).update(checkString).digest('hex');
  if (!safeEqualHex(expected, hash)) return { ok: false, error: 'hash_mismatch' };

  const authDateRaw = params.get('auth_date');
  if (authDateRaw === null || !/^\d{1,12}$/.test(authDateRaw)) {
    return { ok: false, error: 'bad_auth_date' };
  }
  const authDate = Number.parseInt(authDateRaw, 10);

  // Unix SECONDS, not milliseconds.
  const nowSeconds = Math.floor(nowMs / 1000);
  if (authDate > nowSeconds + MAX_FUTURE_SKEW_SECONDS) return { ok: false, error: 'future_skew' };
  if (nowSeconds - authDate > MAX_AUTH_AGE_SECONDS) return { ok: false, error: 'expired' };

  return { ok: true, userId: readUserId(params.get('user')), authDate };
}

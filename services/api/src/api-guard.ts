/**
 * Shared request guard for the `/api/ton/*` handlers: Telegram `initData` authentication
 * (when `REQUIRE_TELEGRAM_AUTH=true`) and per-caller rate limiting.
 *
 * Auth is optional so testnet/preview/E2E keep working; the switch lives in server env and the
 * client always sends the header when it has one. Rate limits are per caller: the verified
 * Telegram user id when authenticated, otherwise the client IP (`x-forwarded-for`).
 */
import type { ServerConfig } from './config.js';
import { defaultRateLimiter, RATE_LIMITS, type RateLimitStore } from './rate-limit.js';
import { type InitDataFailure, verifyTelegramInitData } from './telegram/auth.js';

export type GuardKind = 'read' | 'heavy';

export interface GuardRequest {
  headers?: Record<string, string | string[] | undefined> | undefined;
  /** Vercel/Node request URL; only its path is ever used, and only in diagnostics. */
  url?: string | undefined;
}

export interface GuardResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

export type GuardResult = { ok: true; caller: string } | { ok: false };

export const INIT_DATA_HEADER = 'x-telegram-init-data';

/**
 * Case-insensitive header lookup: Node/Vercel lowercase header names, but other runtimes and
 * tests can pass the original casing, and a miss here would reject a header that IS on the wire.
 */
function headerValue(req: GuardRequest, name: string): string | undefined {
  const headers = req.headers;
  if (!headers) return undefined;
  const wanted = name.toLowerCase();
  let raw: string | string[] | undefined;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === wanted) {
      raw = value;
      break;
    }
  }
  if (Array.isArray(raw)) return raw[0];
  return typeof raw === 'string' ? raw : undefined;
}

/**
 * Headers a platform edge sets to the *observed* peer address. A client can send any of these
 * itself, so they are trusted only because the edge overwrites them on the way in.
 */
const PLATFORM_IP_HEADERS = ['x-vercel-forwarded-for', 'x-real-ip', 'cf-connecting-ip'] as const;

function firstValidIp(raw: string | undefined): string | null {
  const value = raw?.split(',')[0]?.trim();
  return value !== undefined && value !== '' ? value : null;
}

/**
 * Caller IP for rate-limit bucketing.
 *
 * The FIRST hop of a client-supplied `x-forwarded-for` is attacker-controlled (a client may send
 * its own header and the edge appends the real address), so a leading entry is never trusted.
 * Preference order: platform-set single-IP headers, then the RIGHTMOST `x-forwarded-for` hop
 * (the one the edge itself appended), then an anonymous shared bucket.
 */
export function clientIp(req: GuardRequest): string {
  for (const name of PLATFORM_IP_HEADERS) {
    const value = firstValidIp(headerValue(req, name));
    if (value !== null) return value;
  }
  const forwarded = headerValue(req, 'x-forwarded-for');
  if (forwarded !== undefined) {
    const hops = forwarded
      .split(',')
      .map((hop) => hop.trim())
      .filter((hop) => hop !== '');
    const last = hops[hops.length - 1];
    if (last !== undefined) return last;
  }
  return 'unknown';
}

/** Public, non-secret reason codes surfaced in Vercel Function Logs on a 401. */
const AUTH_DIAGNOSTIC: Record<InitDataFailure, string> = {
  missing: 'missing_header',
  missing_hash: 'missing_hash',
  malformed: 'malformed_init_data',
  bad_auth_date: 'bad_auth_date',
  expired: 'expired',
  future_skew: 'future_skew',
  hash_mismatch: 'hash_mismatch',
};

/** Pathname only (no query string), restricted to a safe shape so nothing can leak or inject. */
function routePath(req: GuardRequest): string {
  const raw = typeof req.url === 'string' ? req.url : '';
  const path = raw.split('?')[0] ?? '';
  return /^\/[A-Za-z0-9\-._/]{1,120}$/.test(path) ? path : 'unknown';
}

/**
 * One line per rejected request: route + reason only. Never the initData header, the user
 * payload or the bot token — those must not reach logs.
 */
function logAuthFailure(req: GuardRequest, code: string): void {
  console.warn(`[api] telegram auth rejected path=${routePath(req)} code=${code}`);
}

function sendError(
  res: GuardResponse,
  status: number,
  error: string,
  headers: Record<string, string> = {},
): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  res.end(JSON.stringify({ error }));
}

export interface GuardOptions {
  /** `/api/ton/config` must stay readable outside Telegram. */
  skipAuth?: boolean | undefined;
  /** Injectable store for tests. */
  limiter?: RateLimitStore | undefined;
  nowMs?: number | undefined;
}

/**
 * Applies authentication and rate limiting. Returns `{ ok: false }` after writing the response,
 * so handlers can `return` immediately.
 */
export function guardTonRequest(
  req: GuardRequest,
  res: GuardResponse,
  config: ServerConfig,
  kind: GuardKind,
  options: GuardOptions = {},
): GuardResult {
  let caller = `ip:${clientIp(req)}`;

  if (config.requireTelegramAuth && options.skipAuth !== true) {
    const token = config.telegramBotToken;
    if (!token) {
      // loadServerConfig already fails closed; defence in depth.
      sendError(res, 500, 'server_misconfigured');
      return { ok: false };
    }
    const verified = verifyTelegramInitData(
      headerValue(req, INIT_DATA_HEADER) ?? null,
      token,
      options.nowMs,
    );
    if (!verified.ok) {
      logAuthFailure(req, AUTH_DIAGNOSTIC[verified.error]);
      sendError(res, 401, 'unauthorized');
      return { ok: false };
    }
    caller = verified.userId === null ? caller : `user:${String(verified.userId)}`;
  }

  const limiter = options.limiter ?? defaultRateLimiter;
  const limit = RATE_LIMITS[kind];
  const result = limiter.hit(`${caller}:${kind}`, limit.limit, limit.windowMs, options.nowMs);
  if (!result.allowed) {
    sendError(res, 429, 'rate_limited', {
      'retry-after': String(result.retryAfterSeconds),
    });
    return { ok: false };
  }
  return { ok: true, caller };
}

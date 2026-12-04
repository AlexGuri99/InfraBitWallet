/**
 * Request guard: env-gated initData auth + fixed-window rate limits (401 / 429 semantics).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { clientIp, guardTonRequest } from './api-guard.js';
import { createInMemoryRateLimiter } from './rate-limit.js';
import type { ServerConfig } from './config.js';

const TOKEN = '123456:TEST-BOT-TOKEN-not-a-real-secret';
const NOW = 1_800_000_000_000;

function config(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    provider: 'toncenter',
    network: 'mainnet',
    requireTelegramAuth: true,
    signingDisabled: false,
    telegramBotToken: TOKEN,
    ...overrides,
  };
}

/** Independent spec signer: secret key is the raw digest bytes, never its hex text. */
function signedInitData(userId = 424242, token = TOKEN): string {
  const params: Record<string, string> = {
    auth_date: String(Math.floor(NOW / 1000) - 60),
    chat_instance: '-5166012529921999999',
    chat_type: 'private',
    query_id: 'AAH-test',
    signature: 'wXY7l0eN3p2h7b0n5m2V9p0k8Zq3sQ1w4J6c8m0x2y4a6b8d0f2h4j6l8n0p2r4t6v8x0z',
    user: JSON.stringify({
      id: userId,
      first_name: 'Zoë',
      photo_url: 'https://t.me/i/userpic/320/abc.jpg',
    }),
  };
  const pairs = Object.entries(params)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`);
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(pairs.join('\n')).digest('hex');
  const query = new URLSearchParams(params);
  query.set('hash', hash);
  return query.toString();
}

afterEach(() => {
  vi.restoreAllMocks();
});

function response() {
  const state = { statusCode: 0, headers: {} as Record<string, string>, body: '' };
  return {
    state,
    res: {
      set statusCode(value: number) {
        state.statusCode = value;
      },
      get statusCode() {
        return state.statusCode;
      },
      setHeader(name: string, value: string) {
        state.headers[name.toLowerCase()] = value;
      },
      end(body = '') {
        state.body = body;
      },
    },
  };
}

describe('guardTonRequest', () => {
  it('rejects a missing or invalid initData with 401 when auth is required', () => {
    for (const header of [undefined, '', 'auth_date=1&hash=deadbeef']) {
      const { res, state } = response();
      const result = guardTonRequest(
        { headers: header === undefined ? {} : { 'x-telegram-init-data': header } },
        res,
        config(),
        'read',
        { limiter: createInMemoryRateLimiter(), nowMs: NOW },
      );
      expect(result.ok).toBe(false);
      expect(state.statusCode).toBe(401);
      expect(JSON.parse(state.body)).toEqual({ error: 'unauthorized' });
    }
  });

  it('accepts a valid initData and keys the rate limit by Telegram user id', () => {
    const limiter = createInMemoryRateLimiter();
    const good = signedInitData(424242);
    const first = guardTonRequest(
      { headers: { 'x-telegram-init-data': good } },
      response().res,
      config(),
      'read',
      { limiter, nowMs: NOW },
    );
    expect(first).toEqual({ ok: true, caller: 'user:424242' });

    // A different user id has its own bucket.
    const other = guardTonRequest(
      { headers: { 'x-telegram-init-data': signedInitData(777) } },
      response().res,
      config(),
      'read',
      { limiter, nowMs: NOW },
    );
    expect(other).toEqual({ ok: true, caller: 'user:777' });
  });

  it('bypasses auth when REQUIRE_TELEGRAM_AUTH is false and keys by client IP', () => {
    const result = guardTonRequest(
      { headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' } },
      response().res,
      config({ requireTelegramAuth: false }),
      'read',
      { limiter: createInMemoryRateLimiter(), nowMs: NOW },
    );
    // The rightmost hop is the one the platform appended; a leading entry is client-supplied.
    expect(result).toEqual({ ok: true, caller: 'ip:10.0.0.1' });
  });

  it('ignores a client-supplied leading x-forwarded-for address', () => {
    // An attacker sends its own header; the edge appends the real peer address last.
    const spoofed = clientIp({ headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.9' } });
    expect(spoofed).toBe('203.0.113.9');
    const single = clientIp({ headers: { 'x-forwarded-for': '1.2.3.4' } });
    expect(single).toBe('1.2.3.4');
    const noHeader = clientIp({ headers: {} });
    expect(noHeader).toBe('unknown');
  });

  it('prefers platform-set single-IP headers over x-forwarded-for', () => {
    expect(
      clientIp({
        headers: {
          'x-vercel-forwarded-for': '198.51.100.20',
          'x-real-ip': '198.51.100.21',
          'x-forwarded-for': '1.2.3.4, 198.51.100.22',
        },
      }),
    ).toBe('198.51.100.20');
    expect(
      clientIp({ headers: { 'x-real-ip': '198.51.100.21', 'x-forwarded-for': '1.2.3.4' } }),
    ).toBe('198.51.100.21');
    expect(
      clientIp({ headers: { 'cf-connecting-ip': '198.51.100.23', 'x-forwarded-for': '1.2.3.4' } }),
    ).toBe('198.51.100.23');
  });

  it('allows 60 reads/min per caller, then returns 429 with Retry-After', () => {
    const limiter = createInMemoryRateLimiter();
    const req = { headers: { 'x-forwarded-for': '198.51.100.7' } };
    const cfg = config({ requireTelegramAuth: false });
    for (let i = 0; i < 60; i += 1) {
      expect(guardTonRequest(req, response().res, cfg, 'read', { limiter, nowMs: NOW }).ok).toBe(
        true,
      );
    }
    const { res, state } = response();
    expect(guardTonRequest(req, res, cfg, 'read', { limiter, nowMs: NOW }).ok).toBe(false);
    expect(state.statusCode).toBe(429);
    expect(JSON.parse(state.body)).toEqual({ error: 'rate_limited' });
    expect(Number(state.headers['retry-after'])).toBeGreaterThan(0);

    // A new window (after 60 s) allows again.
    expect(
      guardTonRequest(req, response().res, cfg, 'read', { limiter, nowMs: NOW + 61_000 }).ok,
    ).toBe(true);
  });

  it('applies the stricter heavy-route budget (20/min) independently of reads', () => {
    const limiter = createInMemoryRateLimiter();
    const req = { headers: { 'x-forwarded-for': '198.51.100.8' } };
    const cfg = config({ requireTelegramAuth: false });
    for (let i = 0; i < 20; i += 1) {
      expect(guardTonRequest(req, response().res, cfg, 'heavy', { limiter, nowMs: NOW }).ok).toBe(
        true,
      );
    }
    const { res, state } = response();
    expect(guardTonRequest(req, res, cfg, 'heavy', { limiter, nowMs: NOW }).ok).toBe(false);
    expect(state.statusCode).toBe(429);
    // Reads are unaffected by the heavy bucket.
    expect(guardTonRequest(req, response().res, cfg, 'read', { limiter, nowMs: NOW }).ok).toBe(
      true,
    );
  });

  it('keeps /api/ton/config reachable without auth (skipAuth)', () => {
    const result = guardTonRequest(
      { headers: { 'x-forwarded-for': '198.51.100.9' } },
      response().res,
      config(),
      'read',
      { skipAuth: true, limiter: createInMemoryRateLimiter(), nowMs: NOW },
    );
    expect(result.ok).toBe(true);
  });

  it('finds the initData header regardless of casing and accepts array values', () => {
    const good = signedInitData();
    for (const headers of [
      { 'x-telegram-init-data': good },
      { 'X-Telegram-Init-Data': good },
      { 'X-TELEGRAM-INIT-DATA': [good] },
    ]) {
      expect(
        guardTonRequest({ headers }, response().res, config(), 'read', {
          limiter: createInMemoryRateLimiter(),
          nowMs: NOW,
        }),
      ).toEqual({ ok: true, caller: 'user:424242' });
    }
  });

  it('logs only the route path and a non-secret reason code on rejection', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { res } = response();
    const initData = signedInitData();
    const tampered = initData.replace('424242', '999999');

    guardTonRequest(
      {
        url: '/api/ton/portfolio?address=0QDev&network=testnet',
        headers: { 'x-telegram-init-data': tampered },
      },
      res,
      config(),
      'read',
      { limiter: createInMemoryRateLimiter(), nowMs: NOW },
    );

    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0]?.[0]);
    expect(message).toContain('path=/api/ton/portfolio');
    expect(message).toContain('code=hash_mismatch');
    // Never the header payload, the user data or the bot token.
    expect(message).not.toContain(tampered);
    expect(message).not.toContain('999999');
    expect(message).not.toContain(TOKEN);
    expect(message).not.toContain('address=');
  });

  it('reports a missing header as missing_header without logging secrets', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    guardTonRequest({ url: '/api/ton/activity', headers: {} }, response().res, config(), 'read', {
      limiter: createInMemoryRateLimiter(),
      nowMs: NOW,
    });
    expect(String(warn.mock.calls[0]?.[0])).toContain('code=missing_header');
    expect(String(warn.mock.calls[0]?.[0])).toContain('path=/api/ton/activity');
  });

  it('fails closed when auth is required but no token is configured', () => {
    const { res, state } = response();
    const result = guardTonRequest(
      { headers: { 'x-telegram-init-data': signedInitData() } },
      res,
      config({ telegramBotToken: undefined }),
      'read',
      { limiter: createInMemoryRateLimiter(), nowMs: NOW },
    );
    expect(result.ok).toBe(false);
    expect(state.statusCode).toBe(500);
    expect(JSON.parse(state.body)).toEqual({ error: 'server_misconfigured' });
  });
});

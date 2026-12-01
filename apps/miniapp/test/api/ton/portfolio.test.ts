/**
 * Full Vercel route path: `api/ton/portfolio` adapter → `guardTonRequest` → `verifyTelegramInitData`.
 *
 * Payloads are signed by an independent implementation of the published Telegram spec (secret key
 * = raw 32-byte digest), and the request object mirrors the Node/Vercel handler contract
 * (lowercased `req.headers`, `req.url`, `req.query`). A valid initData must clear the guard, so
 * the handler then fails on the deliberately invalid address with `400 invalid_address`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import handler from '../../../api/ton/portfolio.js';

const TOKEN = '123456:TEST-BOT-TOKEN-not-a-real-secret';
const URL_PATH = '/api/ton/portfolio?address=not-an-address&network=testnet';

interface RequestLike {
  method: string;
  url: string;
  headers: Record<string, string | string[]>;
  query: Record<string, string>;
}

function signedInitData(): string {
  const params: Record<string, string> = {
    auth_date: String(Math.floor(Date.now() / 1000) - 240),
    chat_instance: '-5166012529921999999',
    chat_type: 'private',
    query_id: 'AAH-vercel',
    signature: 'wXY7l0eN3p2h7b0n5m2V9p0k8Zq3sQ1w4J6c8m0x2y4a6b8d0f2h4j6l8n0p2r4t6v8x0z',
    user: JSON.stringify({
      id: 424242,
      first_name: 'Zoë',
      username: 'zo_e',
      photo_url: 'https://t.me/i/userpic/320/abc.jpg',
    }),
  };
  const pairs = Object.entries(params)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`);
  const secretKey = createHmac('sha256', 'WebAppData').update(TOKEN).digest();
  const hash = createHmac('sha256', secretKey).update(pairs.join('\n')).digest('hex');
  const query = new URLSearchParams(params);
  query.set('hash', hash);
  return query.toString();
}

/** The production bug: keying the HMAC with the hex TEXT of secret_key. */
function legacySignedInitData(): string {
  const params: Record<string, string> = {
    auth_date: String(Math.floor(Date.now() / 1000) - 240),
    user: JSON.stringify({ id: 424242 }),
  };
  const pairs = Object.entries(params)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`);
  const hexKey = createHmac('sha256', 'WebAppData').update(TOKEN).digest('hex');
  const hash = createHmac('sha256', hexKey).update(pairs.join('\n')).digest('hex');
  const query = new URLSearchParams(params);
  query.set('hash', hash);
  return query.toString();
}

function request(headers: Record<string, string | string[]>): RequestLike {
  return {
    method: 'GET',
    url: URL_PATH,
    headers,
    query: { address: 'not-an-address', network: 'testnet' },
  };
}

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

beforeEach(() => {
  vi.stubEnv('REQUIRE_TELEGRAM_AUTH', 'true');
  vi.stubEnv('TELEGRAM_BOT_TOKEN', TOKEN);
  vi.stubEnv('TON_NETWORK', 'testnet');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('POST /api/ton/portfolio auth path', () => {
  it('accepts a spec-signed payload from a lowercase Node header', async () => {
    const { res, state } = response();
    await handler(request({ 'x-telegram-init-data': signedInitData() }), res);

    // Auth passed; the handler stopped at the deliberately invalid address.
    expect(state.statusCode).toBe(400);
    expect(JSON.parse(state.body)).toEqual({ error: 'invalid_address' });
    expect(console.warn).toHaveBeenCalledTimes(0);
  });

  it('accepts the header with original casing and with an array value', async () => {
    for (const headers of [
      { 'X-Telegram-Init-Data': signedInitData() },
      { 'x-telegram-init-data': [signedInitData()] },
    ]) {
      const { res, state } = response();
      await handler(request(headers), res);
      expect(state.statusCode).toBe(400);
    }
  });

  it('rejects the legacy hex-key signature with 401 hash_mismatch', async () => {
    const { res, state } = response();
    await handler(request({ 'x-telegram-init-data': legacySignedInitData() }), res);

    expect(state.statusCode).toBe(401);
    expect(JSON.parse(state.body)).toEqual({ error: 'unauthorized' });
    expect(String(vi.mocked(console.warn).mock.calls[0]?.[0])).toContain('code=hash_mismatch');
  });

  it('rejects a missing header with 401 missing_header', async () => {
    const { res, state } = response();
    await handler(request({}), res);

    expect(state.statusCode).toBe(401);
    expect(JSON.parse(state.body)).toEqual({ error: 'unauthorized' });
    const logged = String(vi.mocked(console.warn).mock.calls[0]?.[0]);
    expect(logged).toContain('code=missing_header');
    expect(logged).toContain('path=/api/ton/portfolio');
  });
});

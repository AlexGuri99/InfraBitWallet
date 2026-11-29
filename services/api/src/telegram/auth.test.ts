/**
 * Telegram initData HMAC verification: valid, tampered, expired, future-skewed and malformed.
 *
 * The signer below is an INDEPENDENT implementation of the published Telegram spec (raw 32-byte
 * secret key), not a mirror of the verifier. A verifier that keyed with the hex text instead of
 * the digest would fail these tests — that mismatch caused the production 401.
 */
import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { verifyTelegramInitData } from './auth.js';

const TOKEN = '123456:TEST-BOT-TOKEN-not-a-real-secret';
const NOW = 1_800_000_000_000; // fixed clock (seconds = 1_800_000_000)

/** HMAC key must be the raw digest bytes: HMAC_SHA256(key=secret_key, message=check_string). */
function sign(params: Record<string, string>, token = TOKEN): string {
  const pairs = Object.entries(params)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`);
  const secretKey = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secretKey).update(pairs.join('\n')).digest('hex');
  const query = new URLSearchParams(params);
  query.set('hash', hash);
  return query.toString();
}

function baseParams(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    auth_date: String(Math.floor(NOW / 1000) - 60),
    query_id: 'AAH-test',
    user: JSON.stringify({ id: 424242, first_name: 'Test' }),
    ...overrides,
  };
}

describe('verifyTelegramInitData', () => {
  it('accepts a correctly signed payload and extracts the user id', () => {
    const result = verifyTelegramInitData(sign(baseParams()), TOKEN, NOW);
    expect(result).toEqual({
      ok: true,
      userId: 424242,
      authDate: Math.floor(NOW / 1000) - 60,
    });
  });

  it('accepts a real-shaped payload with signature, chat fields and escaped URLs', () => {
    const params = baseParams({
      user: JSON.stringify({
        id: 424242,
        first_name: 'Zoë',
        username: 'zo_e',
        photo_url: 'https://t.me/i/userpic/320/abc.jpg',
      }),
      chat_instance: '-5166012529921999999',
      chat_type: 'private',
      signature: 'wXY7l0eN3p2h7b0n5m2V9p0k8Zq3sQ1w4J6c8m0x2y4a6b8d0f2h4j6l8n0p2r4t6v8x0z',
    });
    const initData = sign(params);

    expect(verifyTelegramInitData(initData, TOKEN, NOW)).toEqual({
      ok: true,
      userId: 424242,
      authDate: Math.floor(NOW / 1000) - 60,
    });
    // `signature` is part of the signed string, not a substitute for `hash`.
    expect(initData).toContain('signature=');
  });

  it('rejects the legacy hex-key derivation (regression: production 401)', () => {
    const params = baseParams();
    const checkString = Object.entries(params)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, value]) => `${key}=${value}`)
      .join('\n');
    // The bug: keying with the hex TEXT of secret_key instead of its bytes.
    const hexKey = createHmac('sha256', 'WebAppData').update(TOKEN).digest('hex');
    const legacyHash = createHmac('sha256', hexKey).update(checkString).digest('hex');
    const legacy = new URLSearchParams(params);
    legacy.set('hash', legacyHash);

    expect(verifyTelegramInitData(legacy.toString(), TOKEN, NOW)).toEqual({
      ok: false,
      error: 'hash_mismatch',
    });
  });

  it('rejects a tampered field, a different token and a bad hash', () => {
    const valid = sign(baseParams());
    const tampered = valid.replace('424242', '999999');
    expect(verifyTelegramInitData(tampered, TOKEN, NOW)).toEqual({
      ok: false,
      error: 'hash_mismatch',
    });
    expect(verifyTelegramInitData(valid, 'another-token', NOW)).toEqual({
      ok: false,
      error: 'hash_mismatch',
    });
    const badHash = `${valid.split('hash=')[0] ?? ''}hash=${'0'.repeat(64)}`;
    expect(verifyTelegramInitData(badHash, TOKEN, NOW)).toEqual({
      ok: false,
      error: 'hash_mismatch',
    });
  });

  it('rejects payloads older than 24h and more than 5 minutes in the future', () => {
    const stale = sign(baseParams({ auth_date: String(Math.floor(NOW / 1000) - 86_401) }));
    expect(verifyTelegramInitData(stale, TOKEN, NOW)).toEqual({ ok: false, error: 'expired' });

    const future = sign(baseParams({ auth_date: String(Math.floor(NOW / 1000) + 301) }));
    expect(verifyTelegramInitData(future, TOKEN, NOW)).toEqual({ ok: false, error: 'future_skew' });

    const slightFuture = sign(baseParams({ auth_date: String(Math.floor(NOW / 1000) + 120) }));
    expect(verifyTelegramInitData(slightFuture, TOKEN, NOW)).toMatchObject({ ok: true });
  });

  it('rejects missing, empty and malformed payloads without throwing', () => {
    for (const value of [undefined, null, '', 'not-a-query', 'auth_date=1']) {
      const result = verifyTelegramInitData(value, TOKEN, NOW);
      expect(result.ok).toBe(false);
    }
    // Only a hash: nothing to check.
    expect(verifyTelegramInitData(`hash=${'a'.repeat(64)}`, TOKEN, NOW)).toEqual({
      ok: false,
      error: 'malformed',
    });
  });

  it('reports a missing hash and a bad auth_date distinctly', () => {
    const params = baseParams();
    const noHash = new URLSearchParams(params).toString();
    expect(verifyTelegramInitData(noHash, TOKEN, NOW)).toEqual({
      ok: false,
      error: 'missing_hash',
    });

    const signed = sign({ ...baseParams(), auth_date: 'yesterday' });
    expect(verifyTelegramInitData(signed, TOKEN, NOW)).toEqual({
      ok: false,
      error: 'bad_auth_date',
    });
  });
});

/**
 * Telegram `initData` capture from the launch URL (`#tgWebAppData=...`).
 *
 * The signed payload is generated with the same algorithm the API service verifies
 * (`verifyTelegramInitData`), so the hash round-trip is proven end-to-end: a double decode of the
 * outer hash layer (the historical bug) would change `%7B`/`%25`/`%26` and fail the HMAC check.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import { verifyTelegramInitData } from '@onezerowallet/api';
import {
  captureTelegramInitData,
  getTelegramInitData,
  readTelegramInitDataFromLocation,
  resetTelegramInitDataCache,
  TELEGRAM_INIT_DATA_STORAGE_KEY,
} from './init-data';

const TOKEN = '123456:TEST-BOT-TOKEN-not-a-real-secret';
const NOW = 1_800_000_000_000; // fixed clock (seconds = 1_800_000_000)

/** Signs like Telegram: HMAC over sorted decoded `key=value` pairs, transported percent-encoded. */
function signInitData(user: Record<string, unknown>): string {
  const params = new URLSearchParams();
  params.set('query_id', 'AAH-init-data');
  params.set('user', JSON.stringify(user));
  params.set('auth_date', String(Math.floor(NOW / 1000) - 60));
  const pairs = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`);
  // Telegram spec: the HMAC key is the RAW digest bytes of secret_key, never its hex text.
  const secretKey = createHmac('sha256', 'WebAppData').update(TOKEN).digest();
  const hash = createHmac('sha256', secretKey).update(pairs.join('\n')).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

const USER = {
  id: 424242,
  first_name: 'Zoë 100% & <Zoe>',
  username: 'zo+e_user',
  language_code: 'en',
};

function setUrl(url: string): void {
  window.history.replaceState(null, '', url);
}

function clearTelegramGlobal(): void {
  delete (window as { Telegram?: unknown }).Telegram;
}

beforeEach(() => {
  window.sessionStorage.clear();
  setUrl('/');
  clearTelegramGlobal();
  resetTelegramInitDataCache();
  vi.restoreAllMocks();
});

describe('Telegram initData capture from the launch hash', () => {
  it('extracts tgWebAppData exactly once and the result passes the real HMAC check', () => {
    const initData = signInitData(USER);
    setUrl(
      `/?tgWebAppVersion=8.0#tgWebAppData=${encodeURIComponent(initData)}&tgWebAppVersion=8.0`,
    );

    expect(readTelegramInitDataFromLocation()).toBe(initData);
    expect(captureTelegramInitData()).toBe(initData);
    expect(getTelegramInitData()).toBe(initData);

    expect(verifyTelegramInitData(initData, TOKEN, NOW)).toEqual({
      ok: true,
      userId: 424242,
      authDate: Math.floor(NOW / 1000) - 60,
    });

    // Proof the test guards the double-decode bug: decoding again corrupts `%7B`/`%25`/`%26`
    // and the server rejects the payload.
    expect(verifyTelegramInitData(decodeURIComponent(initData), TOKEN, NOW)).toEqual({
      ok: false,
      error: 'hash_mismatch',
    });
  });

  it('falls back to the query string when the hash carries no tgWebAppData', () => {
    const initData = signInitData(USER);
    setUrl(
      `/?tgWebAppData=${encodeURIComponent(initData)}&tgWebAppPlatform=web#tgWebAppVersion=8.0`,
    );

    expect(captureTelegramInitData()).toBe(initData);
    expect(verifyTelegramInitData(getTelegramInitData(), TOKEN, NOW)).toMatchObject({ ok: true });
  });

  it('live-reads the hash even when capture never ran', () => {
    const initData = signInitData(USER);
    setUrl(`/#tgWebAppData=${encodeURIComponent(initData)}`);

    expect(getTelegramInitData()).toBe(initData);
    // The live read is remembered for the next request.
    expect(window.sessionStorage.getItem(TELEGRAM_INIT_DATA_STORAGE_KEY)).toBe(initData);
  });

  it('returns null outside Telegram and without a launch payload', () => {
    expect(captureTelegramInitData()).toBeNull();
    expect(getTelegramInitData()).toBeNull();
  });
});

describe('Telegram initData persistence', () => {
  it('survives the hash being cleared via sessionStorage', () => {
    const initData = signInitData(USER);
    setUrl(`/#tgWebAppData=${encodeURIComponent(initData)}`);
    expect(captureTelegramInitData()).toBe(initData);
    expect(window.sessionStorage.getItem(TELEGRAM_INIT_DATA_STORAGE_KEY)).toBe(initData);

    // Client-side navigation/reload inside the Telegram session: the hash is gone and so is the
    // in-memory cache, but sessionStorage still authenticates the wallet.
    setUrl('/');
    resetTelegramInitDataCache();
    expect(getTelegramInitData()).toBe(initData);
  });

  it('still captures in memory when sessionStorage throws (restricted WebView)', () => {
    const initData = signInitData(USER);
    setUrl(`/#tgWebAppData=${encodeURIComponent(initData)}`);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });

    expect(captureTelegramInitData()).toBe(initData);
    expect(getTelegramInitData()).toBe(initData);
  });
});

describe('window.Telegram.WebApp.initData precedence', () => {
  it('uses the injected initData when present, even if the hash differs', () => {
    const fromHash = signInitData(USER);
    setUrl(`/#tgWebAppData=${encodeURIComponent(fromHash)}`);
    captureTelegramInitData();

    (window as { Telegram?: unknown }).Telegram = {
      WebApp: { initData: 'injected-init-data' },
    };
    expect(getTelegramInitData()).toBe('injected-init-data');
  });

  it('falls back to the captured hash value when the injected initData is empty', () => {
    const fromHash = signInitData(USER);
    setUrl(`/#tgWebAppData=${encodeURIComponent(fromHash)}`);
    captureTelegramInitData();

    (window as { Telegram?: unknown }).Telegram = { WebApp: { initData: '' } };
    expect(getTelegramInitData()).toBe(fromHash);
  });
});

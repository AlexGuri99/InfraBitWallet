/**
 * Telegram `initData` capture for clients that never load `telegram-web-app.js`.
 *
 * We do not ship Telegram's external script (strict CSP: `script-src 'self'`, no third-party
 * scripts), so `window.Telegram.WebApp.initData` is `undefined` in every real client (Web, iOS,
 * Android, Desktop). Telegram still delivers the signed payload at launch through the URL:
 *
 *   #tgWebAppData=<percent-encoded initData>&tgWebAppVersion=...&tgWebAppPlatform=...
 *
 * The value must be handed to the API exactly as Telegram encoded it: `URLSearchParams.get()`
 * decodes the OUTER hash encoding once and yields the raw percent-encoded ASCII query string
 * (`query_id=...&user=%7B...%7D&auth_date=...&hash=...`) that the server's HMAC check expects.
 * Calling `decodeURIComponent()` on top of that would corrupt `%7B`/`%26` and break the signature.
 *
 * Captured once at boot (`main.tsx`) and kept in memory plus `sessionStorage`, so client-side
 * navigation or a reload that clears the hash within the same Telegram session still authenticates.
 */
export const TELEGRAM_INIT_DATA_STORAGE_KEY = 'infrabit_tg_init_data';

let cached: string | null = null;

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function readStored(): string | null {
  try {
    const value = window.sessionStorage.getItem(TELEGRAM_INIT_DATA_STORAGE_KEY);
    return nonEmpty(value) ? value : null;
  } catch {
    // Restricted WebViews can throw on storage access; memory capture still works.
    return null;
  }
}

function store(value: string): void {
  try {
    window.sessionStorage.setItem(TELEGRAM_INIT_DATA_STORAGE_KEY, value);
  } catch {
    // Quota/security errors are not fatal: the in-memory cache remains authoritative.
  }
}

/** Parses one URL component (`#...` or `?...`) for `tgWebAppData`, decoding the outer layer once. */
function readFromUrlPart(part: string): string | null {
  if (part.length <= 1) return null;
  try {
    const value = new URLSearchParams(part.slice(1)).get('tgWebAppData');
    return nonEmpty(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Raw `tgWebAppData` currently in the launch URL (hash first, then query), or null.
 * Exported for diagnostics/tests; application code should use `getTelegramInitData()`.
 */
export function readTelegramInitDataFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  return readFromUrlPart(window.location.hash) ?? readFromUrlPart(window.location.search) ?? null;
}

function remember(value: string): string {
  cached = value;
  store(value);
  return value;
}

/**
 * Boot-time capture. Call as the first statement of `main.tsx`, before React renders, so every
 * request issued from the first paint carries the header.
 */
export function captureTelegramInitData(): string | null {
  if (typeof window === 'undefined') return null;
  const fromLocation = readTelegramInitDataFromLocation();
  if (fromLocation) return remember(fromLocation);
  const stored = readStored();
  if (stored) cached = stored;
  return cached;
}

/**
 * Resolution order:
 * 1. `window.Telegram.WebApp.initData` when a client did inject it (non-empty);
 * 2. the value captured at boot (memory, then `sessionStorage`);
 * 3. a live read of the current URL, cached for later requests.
 */
export function getTelegramInitData(): string | null {
  if (typeof window === 'undefined') return null;
  const injected = (window.Telegram as { WebApp?: { initData?: string } } | undefined)?.WebApp
    ?.initData;
  if (nonEmpty(injected)) return injected;
  if (cached) return cached;
  const stored = readStored();
  if (stored) {
    cached = stored;
    return stored;
  }
  const fromLocation = readTelegramInitDataFromLocation();
  return fromLocation ? remember(fromLocation) : null;
}

/** Test helper: drops the in-memory cache (sessionStorage is cleared by the test itself). */
export function resetTelegramInitDataCache(): void {
  cached = null;
}

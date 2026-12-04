/**
 * E2E: the real Telegram launch shape without `telegram-web-app.js`.
 *
 * `window.Telegram.WebApp` exists (mobile clients inject the object) but has NO `initData`; the
 * signed payload arrives only as `#tgWebAppData=...` in the launch URL. Every `/api/ton/*`
 * request must still carry `X-Telegram-Init-Data` with the raw (single-decoded) initData string.
 */
import { test, expect, type Page } from '@playwright/test';
import { createHmac } from 'node:crypto';

const TOKEN = '123456:TEST-BOT-TOKEN-not-a-real-secret';

/** Signs like Telegram: HMAC over sorted decoded `key=value` pairs, transported percent-encoded. */
function signInitData(): string {
  const params = new URLSearchParams();
  params.set('query_id', 'AAH-e2e');
  params.set(
    'user',
    JSON.stringify({ id: 424242, first_name: 'Zoë 100% & <Zoe>', username: 'zo+e_user' }),
  );
  params.set('auth_date', String(Math.floor(Date.now() / 1000)));
  const pairs = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`);
  // Telegram spec: the HMAC key is the RAW digest bytes of secret_key, never its hex text.
  const secretKey = createHmac('sha256', 'WebAppData').update(TOKEN).digest();
  const hash = createHmac('sha256', secretKey).update(pairs.join('\n')).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

/**
 * Mobile/Web client shape: `window.Telegram.WebApp` is injected, but `initData` is absent because
 * we never load Telegram's external script.
 */
async function installTelegramWithoutInitData(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const webApp = {
      initDataUnsafe: {},
      version: '8.0',
      platform: 'ios',
      colorScheme: 'light',
      themeParams: {},
      isExpanded: true,
      viewportHeight: 812,
      viewportStableHeight: 812,
      isVersionAtLeast: () => false,
      ready: () => undefined,
      expand: () => undefined,
      close: () => undefined,
      setHeaderColor: () => undefined,
      setBackgroundColor: () => undefined,
      enableClosingConfirmation: () => undefined,
      disableClosingConfirmation: () => undefined,
      onEvent: () => undefined,
      offEvent: () => undefined,
      sendData: () => undefined,
      switchInlineQuery: () => undefined,
      openLink: () => undefined,
      openTelegramLink: () => undefined,
      openInvoice: () => false,
      showPopup: () => undefined,
      showAlert: () => undefined,
      showConfirm: () => undefined,
    };
    Object.defineProperty(window, 'Telegram', { value: { WebApp: webApp }, configurable: true });
  });
}

const PORTFOLIO = {
  address: '0:debd442a01d7562dfa3f37c44d9d420e39aa2ef4f9f7a402ed1e3b9c0e389287',
  network: 'testnet',
  status: 'active',
  balanceRaw: '1500000000',
  balance: '1.5',
  priceUsd: 1.5,
  change24h: 2,
  totalUsd: 2.25,
  assets: [
    {
      id: 'ton',
      symbol: 'TON',
      name: 'Toncoin',
      decimals: 9,
      standard: 'native',
      balanceRaw: '1500000000',
      balance: '1.5',
      usdValue: 2.25,
    },
  ],
  updatedAt: 0,
  source: 'toncenter',
};

interface SeenRequest {
  path: string;
  initData: string | undefined;
}

async function mockTonApi(page: Page, seen: SeenRequest[]): Promise<void> {
  await page.route('**/api/ton/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    seen.push({ path, initData: request.headers()['x-telegram-init-data'] });
    if (path === '/api/ton/config') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          network: 'testnet',
          swapEnabled: false,
          stakingEnabled: false,
          swapFeeBps: 0,
          referralConfigured: false,
          maintenanceBanner: null,
          signingDisabled: false,
        }),
      });
      return;
    }
    if (path.endsWith('/portfolio')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(PORTFOLIO),
      });
      return;
    }
    if (path.endsWith('/activity')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [] }),
      });
      return;
    }
    await route.fulfill({ status: 404, body: '{}' });
  });
}

async function createWallet(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Create a wallet' }).click();
  await page.getByRole('button', { name: 'Show recovery phrase' }).click();
  const quizWords = await page.locator('[data-role="word"]').allTextContents();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Check your backup' })).toBeVisible();
  for (let i = 0; i < 3; i += 1) {
    const input = page.locator('input[id^="word-"]').nth(i);
    const id = await input.getAttribute('id');
    const position = Number.parseInt(id?.replace('word-', '') ?? '0', 10);
    await input.fill(quizWords[position] ?? '');
  }
  await page.getByRole('button', { name: 'Verify' }).click();

  await page.getByLabel('PIN', { exact: true }).fill('2580');
  await page.getByLabel('Confirm PIN').fill('2580');
  await page.getByRole('button', { name: 'Continue' }).click();
  // Argon2id sealing runs on the main thread in WebKit; allow for a loaded machine.
  await expect(page.getByTestId('hero-balance')).toBeVisible({ timeout: 30_000 });
}

test.describe('initData from the launch hash', () => {
  test('sends X-Telegram-Init-Data on /api/ton/portfolio without WebApp.initData', async ({
    page,
  }) => {
    const initData = signInitData();
    const seen: SeenRequest[] = [];
    await installTelegramWithoutInitData(page);
    await mockTonApi(page, seen);

    await page.goto(
      `/#tgWebAppData=${encodeURIComponent(initData)}&tgWebAppVersion=8.0&tgWebAppPlatform=ios`,
    );
    await createWallet(page);

    // The first portfolio read can land just after the shell renders (slower on WebKit under
    // parallel load), so wait for it instead of sampling once.
    await expect
      .poll(() => seen.filter((entry) => entry.path.endsWith('/portfolio')).length, {
        timeout: 15_000,
      })
      .toBeGreaterThan(0);

    const portfolioRequests = seen.filter((entry) => entry.path.endsWith('/portfolio'));
    for (const entry of portfolioRequests) {
      // Exact raw string: decoded from the hash exactly once, ready for the server HMAC check.
      expect(entry.initData).toBe(initData);
    }

    // Every authenticated route gets the header, not just the portfolio read.
    for (const entry of seen.filter((item) => item.path !== '/api/ton/config')) {
      expect(entry.initData).toBe(initData);
    }
  });
});

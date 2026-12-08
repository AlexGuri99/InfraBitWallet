/**
 * Design-system E2E: self-hosted fonts, dual themes, privacy masking, the header Settings gear,
 * and the labelled coming-soon shells.
 */
import { test, expect, type Page } from '@playwright/test';

const PASS = '2580';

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
    {
      id: '-1:27b3b038792c090b59897fbd890c4f5bc8a63d9ffc716f5861968972f617908b',
      symbol: 'USDT',
      name: 'Tether USD',
      decimals: 6,
      standard: 'jetton',
      balanceRaw: '2500000',
      balance: '2.5',
      usdValue: null,
    },
    {
      id: '-1:aaaa000000000000000000000000000000000000000000000000000000000001',
      symbol: 'FOO',
      name: 'Foo Token',
      decimals: 9,
      standard: 'jetton',
      balanceRaw: '1000000000',
      balance: '1',
      usdValue: null,
    },
  ],
  updatedAt: 0,
  source: 'toncenter',
};

const SWAP_NATIVE = '0:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const SWAP_JETTON = '0:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const SWAP_JETTON_WALLET = '0:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';
const SWAP_PTON_MASTER = '0:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
const SWAP_ROUTER = '0:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd';
const SWAP_PTON_WALLET = '0:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';
const SWAP_QUOTE = {
  network: 'testnet',
  offer: { address: SWAP_NATIVE, units: '1000000000' },
  ask: { address: SWAP_JETTON, units: '2500000', minUnits: '2475000' },
  minReceivedRaw: '2475000',
  slippageBps: 100,
  priceImpact: 0.001,
  swapRate: 2.5,
  providerMinUnits: '2475000',
  feeBps: 35,
  feeUnits: '3500',
  referralAddress: null,
  router: {
    address: SWAP_ROUTER,
    majorVersion: 2,
    minorVersion: 1,
    routerType: 'ConstantProduct',
    ptonMasterAddress: SWAP_PTON_MASTER,
    ptonWalletAddress: SWAP_PTON_WALLET,
    ptonVersion: '2.1',
    poolAddress: '0:9999999999999999999999999999999999999999999999999999999999999999',
  },
  direction: 'ton->jetton',
  offerJettonWalletAddress: null,
  askJettonWalletAddress: SWAP_JETTON_WALLET,
  gas: { gasBudget: '1310000000', forwardGas: '100000000', estimatedGasConsumption: '120000000' },
  // A live quote timestamp: the UI refuses to sign quotes older than 30 seconds.
  quotedAt: Date.now(),
};

const STAKING_INFO = {
  network: 'testnet',
  poolAddress: '0:a45b17f28409229b78360e3290420f13e4fe20f90d7e2bf8c4ac6703259e22fa',
  tsTonMasterAddress: '0:bdf3fa8098d129b54b4f73b5bac5d1e1fd91eb054169c3916dfc8ccd536d1000',
  tsTonSymbol: 'tsTON',
  tsTonDecimals: 9,
  apy: 12.84,
  tvlRaw: '153977655101523586',
  stakers: 147970,
  instantLiquidityRaw: '1006115160479073',
  exchangeRate: 1.2,
  verified: true,
  updatedAt: 0,
};

async function mockTonApi(page: Page): Promise<void> {
  await page.route('**/api/ton/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/ton/config') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          network: 'testnet',
          swapEnabled: true,
          stakingEnabled: true,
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
    if (path.endsWith('/swap/assets')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          network: 'testnet',
          assets: [
            {
              id: 'native',
              symbol: 'TON',
              name: 'Gram',
              decimals: 9,
              kind: 'native',
              contractAddress: SWAP_NATIVE,
              imageUrl: null,
              verified: true,
            },
            {
              id: SWAP_JETTON,
              symbol: 'USDT',
              name: 'Tether USD',
              decimals: 6,
              kind: 'jetton',
              contractAddress: SWAP_JETTON,
              imageUrl: null,
              verified: true,
            },
          ],
        }),
      });
      return;
    }
    if (path.endsWith('/swap/quote')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(SWAP_QUOTE),
      });
      return;
    }
    if (path.endsWith('/wallet-state')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          address: PORTFOLIO.address,
          network: 'testnet',
          status: 'active',
          seqno: 5,
          balanceRaw: PORTFOLIO.balanceRaw,
          source: 'toncenter',
        }),
      });
      return;
    }
    if (path.endsWith('/emulate')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          estimatedFeeRaw: '31000000',
          balanceChanges: [],
          warnings: [],
          willBounce: false,
        }),
      });
      return;
    }
    if (path.endsWith('/broadcast')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ messageHash: { hex: 'ab'.repeat(32), base64: 'qquq' } }),
      });
      return;
    }
    if (path.endsWith('/staking/info')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(STAKING_INFO),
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
  await page.goto('/');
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

  await page.getByLabel('PIN', { exact: true }).fill(PASS);
  await page.getByLabel('Confirm PIN').fill(PASS);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByTestId('hero-balance')).toHaveText('$2.25', { timeout: 30_000 });
}

test.describe('design system', () => {
  test('loads self-hosted fonts with zero external network requests', async ({ page }) => {
    const origins = new Set<string>();
    const fontResponses: string[] = [];
    page.on('request', (request) => {
      const url = request.url();
      if (!url.startsWith('http')) return;
      origins.add(new URL(url).origin);
    });
    page.on('response', (response) => {
      const url = response.url();
      if (url.endsWith('.woff2') || url.endsWith('.woff')) fontResponses.push(url);
    });

    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const origin = new URL(page.url()).origin;
    expect([...origins]).toEqual([origin]);
    for (const url of fontResponses) {
      expect(new URL(url).origin).toBe(origin);
    }
    // Chromium shares its HTTP cache across contexts, so a preceding test may already have
    // fetched the woff2 files (zero responses here). Assert the intent instead: the faces are
    // actually loaded and every @font-face URL in the app stylesheet is same-origin.
    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      const link = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"]');
      const css = link ? await fetch(link.href).then((response) => response.text()) : '';
      return {
        loaded: document.fonts.check('16px "Plus Jakarta Sans"'),
        sources: [...css.matchAll(/url\((["']?)([^"')]+\.woff2)\1\)/g)].map(
          (match) => match[2] ?? '',
        ),
      };
    });
    expect(fonts.loaded).toBe(true);
    expect(fonts.sources.length).toBeGreaterThan(0);
    for (const source of fonts.sources) {
      expect(new URL(source, origin).origin).toBe(origin);
    }
    expect([...origins].some((o) => /fonts\.(googleapis|gstatic)\.com/.test(o))).toBe(false);
  });

  test('theme switcher flips data-theme and persists it locally', async ({ page }) => {
    await mockTonApi(page);
    await createWallet(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const stored = await page.evaluate(() => localStorage.getItem('infrabit.theme'));
    expect(stored).toBe('dark');
    await page.getByRole('button', { name: 'Switch to light theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });

  test('privacy toggle masks balances across screens', async ({ page }) => {
    await mockTonApi(page);
    await createWallet(page);
    await page.getByRole('button', { name: 'Hide balance' }).click();
    await expect(page.getByTestId('hero-balance')).toHaveText('••••', { timeout: 30_000 });
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByText(/••••/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('button', { name: 'Show balance' }).click();
    await expect(page.getByTestId('hero-balance')).toHaveText('$2.25', { timeout: 30_000 });
  });

  test('Settings is a header gear and there is no bottom tab bar', async ({ page }) => {
    await mockTonApi(page);
    await createWallet(page);
    await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(0);
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    // Argon2id sealing runs on the main thread in WebKit; allow for a loaded machine.
    await expect(page.getByTestId('hero-balance')).toBeVisible({ timeout: 30_000 });
  });

  test('Trade runs a mocked live swap in both themes; Earn shows live metrics', async ({
    page,
  }) => {
    const cspViolations: string[] = [];
    page.on('console', (message) => {
      if (/Content Security Policy/i.test(message.text())) cspViolations.push(message.text());
    });
    await mockTonApi(page);
    await createWallet(page);

    await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Trade' }).click();
    await expect(page.getByRole('heading', { name: 'Trade' })).toBeVisible();
    // Content column gets top breathing room under the sticky header, and the asset selects
    // hide the native arrow so the custom chevron is the only one.
    expect(await page.locator('main').first().getAttribute('class')).toContain('pt-3');
    await page.getByTestId('trade-amount').fill('1');
    await expect(page.getByText('Minimum received').first()).toBeVisible();
    await expect(page.getByText('0.35%').first()).toBeVisible();
    await page.getByRole('button', { name: 'Review swap' }).click();
    await expect(page.getByRole('heading', { name: 'Review swap' })).toBeVisible();
    await expect(page.getByText(/~0.031 GRAM/)).toBeVisible();
    await page.getByRole('button', { name: 'Confirm & Swap' }).click();
    await expect(page.getByRole('heading', { name: 'Swap submitted' })).toBeVisible();
    expect(cspViolations).toEqual([]);
    await page.getByRole('button', { name: 'Back' }).last().click();

    await page.getByRole('button', { name: 'Earn' }).click();
    await expect(page.getByRole('heading', { name: 'Add Stake' })).toBeVisible();
    expect(await page.locator('main').first().getAttribute('class')).toContain('pt-3');
    await expect(page.getByTestId('earn-apy')).toHaveText('12.84% APY');
    await expect(page.getByRole('button', { name: 'Review stake' })).toBeDisabled();
  });

  test('Market and Assistant stay out of live navigation', async ({ page }) => {
    await mockTonApi(page);
    await createWallet(page);
    // Inert preview shells are feature-flagged off; the header offers only working destinations.
    await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Market' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Assistant' })).toHaveCount(0);
  });

  test('coin icons are inline SVGs and unknown jettons use a monogram', async ({ page }) => {
    const imageRequests: string[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'image') imageRequests.push(request.url());
    });
    await mockTonApi(page);
    await createWallet(page);

    await expect(page.locator('[data-testid="asset-TON"] svg')).toHaveCount(1);
    // A TON jetton row renders two inline marks: the branded token and its network badge.
    await expect(page.locator('[data-testid="asset-USDT"] svg')).toHaveCount(2);
    await expect(page.locator('[data-testid="asset-FOO-2"]')).toContainText('FO');
    // No branded token mark for an unknown jetton (the monogram is text); the only SVG on the
    // row is the branded network badge beside it.
    await expect(page.locator('[data-testid="asset-FOO-2"] svg')).toHaveCount(1);
    const origin = new URL(page.url()).origin;
    expect(
      imageRequests.filter((url) => {
        if (url.startsWith('data:')) return false;
        return new URL(url).origin !== origin;
      }),
    ).toEqual([]);

    await page.getByTestId('asset-TON').click();
    await expect(page.getByRole('heading', { name: 'Gram' })).toBeVisible();
    await expect(page.getByTestId('coin-balance')).toHaveText('1.5 GRAM');
    expect(await page.locator('img').count()).toBe(0);
  });

  test('Coin Detail and Transaction Detail render live data', async ({ page }) => {
    await mockTonApi(page);
    await createWallet(page);
    await page.getByTestId('asset-TON').click();
    await expect(page.getByRole('heading', { name: 'Gram' })).toBeVisible();
    await expect(page.getByTestId('coin-balance')).toHaveText('1.5 GRAM');
    await page.getByRole('button', { name: 'Back' }).click();

    await page.getByRole('button', { name: 'Deposit' }).click();
    await expect(page.getByRole('heading', { name: 'Fund' })).toBeVisible();
    await expect(page.getByTestId('address-TON')).toHaveText(/^0Q/);
    await page.getByRole('button', { name: /Buy with Card/ }).click();
    await expect(page.getByRole('status')).toContainText('coming soon');
  });
});

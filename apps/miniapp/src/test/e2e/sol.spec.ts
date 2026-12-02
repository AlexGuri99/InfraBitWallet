/**
 * E2E: Solana Mainnet (native SOL + curated SPL tokens), mocked at the same-origin `/api/sol/*`
 * boundary. TON remains the primary network; no external Solana RPC is contacted by the browser.
 */
import { test, expect, type Page } from '@playwright/test';
import { base58 } from '@scure/base';

const PASS = '258036';
const SOL_RECIPIENT = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
const BLOCKHASH = base58.encode(new Uint8Array(32).fill(9));
const SIGNATURE = base58.encode(new Uint8Array(64).fill(4));

const TON_PORTFOLIO = {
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
  updatedAt: 1_700_000_000_000,
  source: 'toncenter',
};

function solPortfolio(address: string): Record<string, unknown> {
  return {
    address,
    assets: [
      {
        assetId: 'native',
        symbol: 'SOL',
        name: 'Solana',
        decimals: 9,
        standard: 'native',
        balanceRaw: '1500000000',
        balance: '1.5',
        priceUsd: 20,
        usdValue: 30,
        pinned: true,
      },
      {
        assetId: USDC,
        symbol: 'USDC',
        name: 'USD Coin',
        decimals: 6,
        standard: 'token',
        balanceRaw: '2500000',
        balance: '2.5',
        priceUsd: 1,
        usdValue: 2.5,
        pinned: true,
      },
      {
        assetId: USDT,
        symbol: 'USDT',
        name: 'Tether USD',
        decimals: 6,
        standard: 'token',
        balanceRaw: '0',
        balance: '0',
        priceUsd: 1,
        usdValue: 0,
        pinned: true,
      },
    ],
    totalUsd: 32.5,
    updatedAt: 1_700_000_000_000,
  };
}

async function mockApis(page: Page): Promise<{ solRequests: string[] }> {
  const solRequests: string[] = [];
  await page.route('**/api/ton/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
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
        body: JSON.stringify(TON_PORTFOLIO),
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

  await page.route('**/api/evm/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/portfolio')) {
      const address = url.searchParams.get('address') ?? '';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          address,
          networks: [],
          failedNetworks: [],
          totalUsd: 0,
          updatedAt: 1_700_000_000_000,
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    });
  });

  await page.route('**/api/chain/sol/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    solRequests.push(`${request.method()} ${url.pathname}`);
    if (url.pathname.endsWith('/portfolio')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(solPortfolio(url.searchParams.get('address') ?? '')),
      });
      return;
    }
    if (url.pathname.endsWith('/activity')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [] }),
      });
      return;
    }
    if (url.pathname.endsWith('/estimate-fee')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          recentBlockhash: BLOCKHASH,
          lastValidBlockHeight: 500,
          baseFeeRaw: '5000',
          ataRentRaw: '2039280',
          feeRaw: '2044280',
          requiresAtaCreation: true,
          nativeSymbol: 'SOL',
          usdValue: 0.0000409,
        }),
      });
      return;
    }
    if (url.pathname.endsWith('/broadcast')) {
      const body = request.postDataJSON() as { rawTransaction?: string };
      expect(typeof body.rawTransaction).toBe('string');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          signature: SIGNATURE,
          explorerUrl: `https://solscan.io/tx/${SIGNATURE}`,
        }),
      });
      return;
    }
    await route.fulfill({ status: 404, body: '{}' });
  });
  return { solRequests };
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
  await expect(page.getByTestId('hero-balance')).toBeVisible();
}

async function importTonNative(page: Page): Promise<void> {
  const phrase = [
    'hospital',
    'stove',
    'relief',
    'fringe',
    'tongue',
    'always',
    'charge',
    'angry',
    'urge',
    'sentence',
    'again',
    'match',
    'nerve',
    'inquiry',
    'senior',
    'coconut',
    'label',
    'tumble',
    'carry',
    'category',
    'beauty',
    'bean',
    'road',
    'solution',
  ].join(' ');
  await page.goto('/');
  await page.getByRole('button', { name: 'Import a wallet' }).click();
  await page.getByRole('button', { name: /Secret Words/ }).click();
  await page.getByLabel('Word 1', { exact: true }).evaluate((element, text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, phrase);
  await page.getByRole('button', { name: 'Continue' }).click();
  if (
    await page
      .getByRole('heading', { name: 'Which wallet is this phrase from?' })
      .isVisible()
      .catch(() => false)
  ) {
    await page.getByRole('button', { name: 'TON-only wallet' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Set a passcode' })).toBeVisible();
  await page.getByLabel('PIN', { exact: true }).fill(PASS);
  await page.getByLabel('Confirm PIN').fill(PASS);
  await page.getByRole('button', { name: 'Import' }).click();
  await expect(page.getByTestId('hero-balance')).toBeVisible();
}

test.describe('Solana networks', () => {
  test('Home shows TON first, then SOL/USDC/USDT with a SOL badge and combined total', async ({
    page,
  }) => {
    await mockApis(page);
    await createWallet(page);

    await expect(page.getByTestId('hero-balance')).toHaveText('$34.75');
    await expect(page.getByTestId('asset-SOL-SOL')).toHaveText(/1\.500 SOL/);
    await expect(page.getByTestId('asset-SOL-SOL')).toHaveText(/\$30\.00/);
    await expect(page.getByTestId('asset-USDC-SOL')).toHaveText(/2\.500 USDC/);
    // Zero-balance assets are excluded from Available Funds.
    await expect(page.getByTestId('asset-USDT-SOL')).toHaveCount(0);

    const order = await page
      .locator('[data-testid^="asset-"]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')));
    expect(order[0]).toBe('asset-TON');
    expect(order.indexOf('asset-SOL-SOL')).toBeGreaterThan(0);
  });

  test('Receive offers the Base58 Solana address', async ({ page }) => {
    await mockApis(page);
    await createWallet(page);
    await expect(page.getByTestId('hero-balance')).toHaveText('$34.75');

    await page.getByRole('button', { name: 'Deposit' }).click();
    await page.getByTestId('receive-tab-sol').click();
    await expect(page.getByTestId('address-SOL')).toHaveText(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
    await expect(page.getByText(/Send only SOL or SPL tokens on Solana/)).toBeVisible();
  });

  test('Solana Send: ATA rent preview, local signing, broadcast and Solscan receipt', async ({
    page,
  }) => {
    await mockApis(page);
    await createWallet(page);
    await expect(page.getByTestId('asset-SOL-SOL')).toBeVisible();

    await page.getByTestId('asset-SOL-SOL').click();
    await expect(page.getByRole('heading', { name: 'Solana' })).toBeVisible();
    await page.getByRole('button', { name: 'Send' }).click();

    await page.getByTestId('sol-send-asset').selectOption(USDC);
    await page.getByLabel('Recipient').fill(SOL_RECIPIENT);
    await page.getByTestId('sol-send-amount').fill('1.5');
    await page.getByRole('button', { name: 'Review' }).click();

    await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible();
    await expect(page.getByText(/0\.00203928 SOL one-time rent/)).toBeVisible();
    await expect(page.getByText(/0\.00204428 SOL/)).toBeVisible();

    await page.getByRole('button', { name: 'Confirm & Send' }).click();
    await expect(page.getByRole('heading', { name: 'Submitted' })).toBeVisible();
    await expect(page.getByText(/solscan\.io\//)).toBeVisible();
  });

  test('ton-native-only wallet hides Solana and makes no Solana requests', async ({ page }) => {
    const { solRequests } = await mockApis(page);
    await importTonNative(page);

    await expect(page.getByTestId('asset-TON')).toBeVisible();
    await expect(page.getByTestId('asset-SOL-SOL')).toHaveCount(0);
    expect(solRequests).toHaveLength(0);
  });
});

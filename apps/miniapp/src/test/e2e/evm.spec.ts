/**
 * E2E: EVM networks (Ethereum, Base, Arbitrum, BNB Smart Chain, Polygon).
 *
 * TON remains the primary network. All EVM traffic goes through the same-origin `/api/evm/*`
 * proxy, which is mocked here; the app never talks to an RPC provider directly.
 */
import { test, expect, type Page } from '@playwright/test';

const PASS = '2580';
const EVM_RECIPIENT = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const USDC_ETH = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const USDT_ETH = '0xdac17f958d2ee523a2206206994597c13d831ec7';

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

function evmPortfolio(address: string): Record<string, unknown> {
  return {
    address,
    networks: [
      {
        network: 'ethereum',
        chainId: 1,
        address,
        assets: [
          {
            network: 'ethereum',
            assetId: 'native',
            symbol: 'ETH',
            name: 'Ether',
            decimals: 18,
            standard: 'native',
            balanceRaw: '1000000000000000000',
            balance: '1',
            priceUsd: 2000,
            usdValue: 2000,
            pinned: true,
          },
          {
            network: 'ethereum',
            assetId: USDC_ETH,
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
            network: 'ethereum',
            assetId: USDT_ETH,
            symbol: 'USDT',
            name: 'Tether USD',
            decimals: 6,
            standard: 'token',
            balanceRaw: '0',
            balance: '0',
            priceUsd: 1,
            usdValue: 0,
            pinned: false,
          },
        ],
        totalUsd: 2002.5,
        updatedAt: 1_700_000_000_000,
      },
      {
        network: 'base',
        chainId: 8453,
        address,
        assets: [
          {
            network: 'base',
            assetId: 'native',
            symbol: 'ETH',
            name: 'Ether',
            decimals: 18,
            standard: 'native',
            balanceRaw: '500000000000000000',
            balance: '0.5',
            priceUsd: 2000,
            usdValue: 1000,
            pinned: true,
          },
        ],
        totalUsd: 1000,
        updatedAt: 1_700_000_000_000,
      },
    ],
    failedNetworks: [],
    totalUsd: 3002.5,
    updatedAt: 1_700_000_000_000,
  };
}

async function mockApis(page: Page): Promise<{ evmRequests: string[] }> {
  const evmRequests: string[] = [];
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

  await page.route('**/api/sol/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/portfolio')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          address: url.searchParams.get('address') ?? '',
          assets: [],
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

  await page.route('**/api/chain/evm/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    evmRequests.push(`${request.method()} ${url.pathname}`);
    if (url.pathname.endsWith('/portfolio')) {
      const address = url.searchParams.get('address') ?? '';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(evmPortfolio(address)),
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
          network: 'ethereum',
          chainId: 1,
          nonce: 3,
          gasLimit: '21000',
          maxFeePerGas: '3000000000',
          maxPriorityFeePerGas: '1000000000',
          estimatedFeeRaw: '63000000000000',
          nativeSymbol: 'ETH',
          usdValue: 0.126,
        }),
      });
      return;
    }
    if (url.pathname.endsWith('/broadcast')) {
      const body = request.postDataJSON() as { rawTransaction?: string };
      expect(body.rawTransaction?.startsWith('0x02')).toBe(true);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          txHash: `0x${'ab'.repeat(32)}`,
          explorerUrl: `https://etherscan.io/tx/0x${'ab'.repeat(32)}`,
        }),
      });
      return;
    }
    await route.fulfill({ status: 404, body: '{}' });
  });
  return { evmRequests };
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
  // Argon2id sealing runs on the main thread in WebKit; allow for a loaded machine.
  await expect(page.getByTestId('hero-balance')).toBeVisible({ timeout: 30_000 });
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
  await page.getByLabel('Enter your Secret Recovery Phrase').fill(phrase);
  await expect(page.getByTestId('import-word-count')).toHaveText('24 / 12 or 24 words');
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
  // Argon2id sealing is CPU-bound; allow extra time when the suite runs in parallel.
  await expect(page.getByTestId('hero-balance')).toBeVisible({ timeout: 20_000 });
}

test.describe('EVM networks', () => {
  test('Home shows TON first, then EVM assets with network badges and a combined total', async ({
    page,
  }) => {
    await mockApis(page);
    await createWallet(page);

    await expect(page.getByTestId('hero-balance')).toHaveText('$3,004.75', { timeout: 30_000 });
    await expect(page.getByTestId('asset-TON')).toHaveText(/1\.500 GRAM/);
    await expect(page.getByTestId('asset-ETH-ETH')).toHaveText(/1\.000 ETH/);
    await expect(page.getByTestId('asset-ETH-ETH')).toHaveText(/Ethereum/);
    await expect(page.getByTestId('asset-ETH-BASE')).toHaveText(/Base/);
    await expect(page.getByTestId('asset-ETH-ETH')).toHaveText(/\$2,000\.00/);
    await expect(page.getByTestId('asset-USDC-ETH')).toHaveText(/2\.500 USDC/);
    await expect(page.getByTestId('asset-ETH-BASE')).toHaveText(/0\.500 ETH/);
    // A zero-balance token that is not pinned stays out of the list.
    await expect(page.getByTestId('asset-USDT-ETH')).toHaveCount(0);

    const order = await page
      .locator('[data-testid^="asset-"]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')));
    expect(order[0]).toBe('asset-TON');
    expect(order.indexOf('asset-ETH-ETH')).toBeLessThan(order.indexOf('asset-ETH-BASE'));
  });

  test('Receive offers the shared 0x… address for every EVM network', async ({ page }) => {
    await mockApis(page);
    await createWallet(page);
    await expect(page.getByTestId('hero-balance')).toHaveText('$3,004.75', { timeout: 30_000 });

    await page.getByRole('button', { name: 'Deposit' }).click();
    await expect(page.getByTestId('address-TON')).toHaveText(/^0Q/);
    await page.getByTestId('receive-tab-evm').click();
    await expect(page.getByTestId('address-EVM')).toHaveText(/^0x[0-9a-fA-F]{40}$/);
    await expect(
      page.getByText(/same 0x… address works on Ethereum, Base, Arbitrum/),
    ).toBeVisible();
  });

  test('EVM Send: fee preview, local signing, broadcast and explorer receipt', async ({ page }) => {
    await mockApis(page);
    await createWallet(page);
    await expect(page.getByTestId('asset-ETH-ETH')).toBeVisible();

    await page.getByTestId('asset-ETH-ETH').click();
    await expect(page.getByRole('heading', { name: 'Ether' })).toBeVisible();
    await page.getByRole('button', { name: 'Send' }).click();

    await page.getByLabel('Recipient').fill(EVM_RECIPIENT);
    await page.getByTestId('evm-send-amount').fill('0.25');
    await page.getByRole('button', { name: 'Review' }).click();

    await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible();
    await expect(page.getByText(/0\.25 ETH/)).toBeVisible();
    await expect(page.getByText('Ethereum')).toBeVisible();
    await expect(page.getByText(/0\.000063 ETH/)).toBeVisible();

    await page.getByRole('button', { name: 'Confirm & Send' }).click();
    await expect(page.getByRole('heading', { name: 'Submitted' })).toBeVisible();
    await expect(page.getByText(/etherscan\.io\/0xabab/)).toBeVisible();
  });

  test('ton-native-only wallet hides EVM and explains the limitation in Settings', async ({
    page,
  }) => {
    const { evmRequests } = await mockApis(page);
    await importTonNative(page);

    await expect(page.getByTestId('asset-TON')).toBeVisible();
    await expect(page.locator('[data-testid^="asset-ETH"]')).toHaveCount(0);
    expect(evmRequests).toHaveLength(0);

    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByTestId('multichain-note')).toContainText(
      'EVM networks (Ethereum, Base, Arbitrum, BNB Smart Chain, Polygon) require a standard BIP-39 wallet.',
    );
  });
});

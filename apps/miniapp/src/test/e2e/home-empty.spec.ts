/** E2E: Available Funds shows only positive balances and a clean empty state at zero. */
import { test, expect, type Page } from '@playwright/test';

const PASS = '2580';

const ZERO_TON = {
  address: '0:debd442a01d7562dfa3f37c44d9d420e39aa2ef4f9f7a402ed1e3b9c0e389287',
  network: 'testnet',
  status: 'active',
  balanceRaw: '0',
  balance: '0',
  priceUsd: null,
  change24h: null,
  totalUsd: 0,
  assets: [
    {
      id: 'ton',
      symbol: 'TON',
      name: 'Toncoin',
      decimals: 9,
      standard: 'native',
      balanceRaw: '0',
      balance: '0',
      usdValue: null,
    },
  ],
  updatedAt: 1_700_000_000_000,
  source: 'toncenter',
};

async function mockApis(page: Page): Promise<void> {
  await page.route('**/api/ton/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/ton/config') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          network: 'testnet',
          swapEnabled: true,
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
        body: JSON.stringify(ZERO_TON),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [], assets: [] }),
    });
  });

  for (const chain of ['evm', 'sol', 'btc', 'xrp']) {
    await page.route(`**/api/chain/${chain}/**`, async (route) => {
      const url = new URL(route.request().url());
      const address = url.searchParams.get('address') ?? '';
      if (url.pathname.endsWith('/portfolio')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(
            chain === 'evm'
              ? { address, networks: [], failedNetworks: [], totalUsd: 0, updatedAt: 1 }
              : chain === 'sol'
                ? { address, assets: [], totalUsd: 0, updatedAt: 1 }
                : chain === 'btc'
                  ? {
                      address,
                      balanceRaw: '0',
                      balance: '0',
                      priceUsd: null,
                      usdValue: null,
                      totalUsd: 0,
                      updatedAt: 1,
                    }
                  : {
                      address,
                      balanceRaw: '0',
                      balance: '0',
                      priceUsd: null,
                      usdValue: null,
                      totalUsd: 0,
                      activated: false,
                      updatedAt: 1,
                    },
          ),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [] }),
      });
    });
  }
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

test('Home hides zero balances and offers Deposit from the empty state', async ({ page }) => {
  await mockApis(page);
  await createWallet(page);

  await expect(page.getByText('No available funds yet')).toBeVisible();
  await expect(page.getByTestId('asset-TON')).toHaveCount(0);
  await expect(page.getByTestId('asset-BTC-BTC')).toHaveCount(0);

  await page.getByTestId('empty-deposit').click();
  await expect(page.getByRole('heading', { name: 'Fund' })).toBeVisible();
  await expect(page.getByTestId('address-TON')).toHaveText(/^0Q/);
});

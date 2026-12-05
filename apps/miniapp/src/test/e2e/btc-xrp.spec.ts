/**
 * E2E: Bitcoin and XRP (Send incl. Destination Tag), the unified `/api/chain/*` proxy, and the
 * cutout TokenAvatar chain badges across chains. All providers are mocked same-origin.
 */
import { test, expect, type Page } from '@playwright/test';

const PASS = '2580';
const BTC_RECIPIENT = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
const XRP_RECIPIENT = 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe';
const USDC_ETH = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const BTC_TXID = 'cd'.repeat(32);
const XRP_HASH = 'EF'.repeat(32);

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
  const native = (network: 'ethereum' | 'base', balance: string, usd: number) => ({
    network,
    assetId: 'native',
    symbol: 'ETH',
    name: 'Ether',
    decimals: 18,
    standard: 'native',
    balanceRaw: balance,
    balance: network === 'ethereum' ? '1' : '0.5',
    priceUsd: 2000,
    usdValue: usd,
    pinned: network === 'ethereum',
  });
  return {
    address,
    networks: [
      {
        network: 'ethereum',
        chainId: 1,
        address,
        assets: [
          native('ethereum', '1000000000000000000', 2000),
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
        ],
        totalUsd: 2002.5,
        updatedAt: 1_700_000_000_000,
      },
      {
        network: 'base',
        chainId: 8453,
        address,
        assets: [native('base', '500000000000000000', 1000)],
        totalUsd: 1000,
        updatedAt: 1_700_000_000_000,
      },
    ],
    failedNetworks: [],
    totalUsd: 3002.5,
    updatedAt: 1_700_000_000_000,
  };
}

async function mockApis(page: Page): Promise<void> {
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
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [] }),
    });
  });

  await page.route('**/api/chain/evm/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/portfolio')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(evmPortfolio(url.searchParams.get('address') ?? '')),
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

  await page.route('**/api/chain/btc/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/portfolio')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          address: url.searchParams.get('address') ?? '',
          balanceRaw: '1000000',
          balance: '0.01',
          priceUsd: 50000,
          usdValue: 500,
          totalUsd: 500,
          updatedAt: 1_700_000_000_000,
        }),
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
          utxos: [{ txid: 'ab'.repeat(32), vout: 0, value: '100000000' }],
          feeRate: 2,
          feeRaw: '282',
          changeRaw: '49718',
          changeAddress: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
          inputCount: 1,
          vbytes: 141,
          nativeSymbol: 'BTC',
          usdValue: 0.14,
        }),
      });
      return;
    }
    if (url.pathname.endsWith('/broadcast')) {
      expect(JSON.parse(request.postData() ?? '{}').rawTransaction).toMatch(/^[0-9a-f]+$/);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          txid: BTC_TXID,
          explorerUrl: `https://mempool.space/tx/${BTC_TXID}`,
        }),
      });
      return;
    }
    await route.fulfill({ status: 404, body: '{}' });
  });

  await page.route('**/api/chain/xrp/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/portfolio')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          address: url.searchParams.get('address') ?? '',
          balanceRaw: '10000000',
          balance: '10',
          priceUsd: 2,
          usdValue: 20,
          totalUsd: 20,
          activated: true,
          updatedAt: 1_700_000_000_000,
        }),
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
          sequence: 7,
          feeDrops: '10',
          lastLedgerSequence: 920,
          recipientActivated: true,
          reserveDrops: '1000000',
          balanceDrops: '10000000',
          usdValue: 0.00002,
        }),
      });
      return;
    }
    if (url.pathname.endsWith('/broadcast')) {
      expect(JSON.parse(request.postData() ?? '{}').rawTransaction).toMatch(/^[0-9a-f]+$/);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          txHash: XRP_HASH,
          explorerUrl: `https://xrpscan.com/tx/${XRP_HASH}`,
        }),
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
  // Argon2id sealing runs on the main thread in WebKit; allow for a loaded machine.
  await expect(page.getByTestId('hero-balance')).toBeVisible({ timeout: 30_000 });
}

test.describe('Bitcoin and XRP', () => {
  test('Home shows TON → EVM → BTC → XRP with cutout chain badges and a combined total', async ({
    page,
  }) => {
    await mockApis(page);
    await createWallet(page);

    await expect(page.getByTestId('hero-balance')).toHaveText('$3,524.75', { timeout: 30_000 });
    await expect(page.getByTestId('asset-BTC-BTC')).toHaveText(/0\.010 BTC/);
    await expect(page.getByTestId('asset-XRP-XRP')).toHaveText(/10\.000 XRP/);

    // Tokens and L2 native ETH carry the 16px chain badge; L1 natives do not.
    await expect(page.getByTestId('asset-USDC-ETH').getByTestId('chain-badge-ETH')).toBeVisible();
    await expect(page.getByTestId('asset-ETH-BASE').getByTestId('chain-badge-BASE')).toBeVisible();
    expect(await page.getByTestId('asset-TON').getByTestId('chain-badge-TON').count()).toBe(0);
    expect(await page.getByTestId('asset-BTC-BTC').getByTestId('chain-badge-BTC').count()).toBe(0);

    const order = await page
      .locator('[data-testid^="asset-"]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')));
    expect(order[0]).toBe('asset-TON');
    expect(order.indexOf('asset-BTC-BTC')).toBeGreaterThan(order.indexOf('asset-TON'));
    expect(order.indexOf('asset-XRP-XRP')).toBeGreaterThan(order.indexOf('asset-BTC-BTC'));
  });

  test('Receive offers Bitcoin and XRP addresses (with the destination-tag note)', async ({
    page,
  }) => {
    await mockApis(page);
    await createWallet(page);
    await expect(page.getByTestId('asset-XRP-XRP')).toBeVisible();

    await page.getByRole('button', { name: 'Deposit' }).click();
    await page.getByTestId('receive-tab-btc').click();
    await expect(page.getByTestId('address-BTC')).toHaveText(/^bc1q[0-9a-z]{25,}$/);

    await page.getByTestId('receive-tab-xrp').click();
    await expect(page.getByTestId('address-XRP')).toHaveText(/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/);
    await expect(page.getByText(/Destination Tag/)).toBeVisible();
  });

  test('XRP Send includes a Destination Tag and reaches the receipt', async ({ page }) => {
    await mockApis(page);
    await createWallet(page);
    await page.getByTestId('asset-XRP-XRP').click();
    await expect(page.getByRole('heading', { name: 'XRP' })).toBeVisible();
    await page.getByRole('button', { name: 'Send' }).click();

    await page.getByLabel('Recipient').fill(XRP_RECIPIENT);
    await page.getByLabel('Destination Tag (optional)').fill('12345');
    await page.getByTestId('xrp-send-amount').fill('1');
    await page.getByRole('button', { name: 'Review' }).click();

    await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible();
    await expect(page.getByText('12345')).toBeVisible();
    await expect(page.getByText(/0\.00001 XRP/)).toBeVisible();

    await page.getByRole('button', { name: 'Confirm & Send' }).click();
    await expect(page.getByRole('heading', { name: 'Submitted' })).toBeVisible();
    await expect(page.getByText(/xrpscan\.com\//)).toBeVisible();
  });

  test('Bitcoin Send shows the fee and reaches the mempool receipt', async ({ page }) => {
    await mockApis(page);
    await createWallet(page);
    await page.getByTestId('asset-BTC-BTC').click();
    await expect(page.getByRole('heading', { name: 'Bitcoin' })).toBeVisible();
    await page.getByRole('button', { name: 'Send' }).click();

    await page.getByLabel('Recipient').fill(BTC_RECIPIENT);
    await page.getByTestId('btc-send-amount').fill('0.001');
    await page.getByRole('button', { name: 'Review' }).click();

    await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible();
    await expect(page.getByText(/0\.00000282 BTC/)).toBeVisible();
    await expect(page.getByText(/141/)).toBeVisible();

    await page.getByRole('button', { name: 'Confirm & Send' }).click();
    await expect(page.getByRole('heading', { name: 'Submitted' })).toBeVisible();
    await expect(page.getByText(/mempool\.space\//)).toBeVisible();
  });
});

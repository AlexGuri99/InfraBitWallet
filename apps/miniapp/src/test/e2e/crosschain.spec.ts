/**
 * E2E: cross-chain Trade. The pair picker lists assets from every enabled chain with cutout chain
 * badges; a Base ETH → XRP pair quotes through the mocked provider, creates an order, and sends
 * the source transfer through the EVM adapter.
 */
import { test, expect, type Page } from '@playwright/test';

const PASS = '2580';
const PAYIN = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const TX_HASH = `0x${'ab'.repeat(32)}`;

const TON_PORTFOLIO = {
  address: '0:debd442a01d7562dfa3f37c44d9d420e39aa2ef4f9f7a402ed1e3b9c0e389287',
  network: 'testnet',
  status: 'active',
  balanceRaw: '5000000000',
  balance: '5',
  priceUsd: 2,
  change24h: 1,
  totalUsd: 10,
  assets: [
    {
      id: 'ton',
      symbol: 'TON',
      name: 'Toncoin',
      decimals: 9,
      standard: 'native',
      balanceRaw: '5000000000',
      balance: '5',
      usdValue: 10,
    },
    {
      id: '-1:usdt-ton',
      symbol: 'USDT',
      name: 'Tether USD',
      decimals: 6,
      standard: 'jetton',
      balanceRaw: '1000000',
      balance: '1',
      usdValue: 1,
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
            balanceRaw: '1000000000000000000',
            balance: '1',
            priceUsd: 2000,
            usdValue: 2000,
            pinned: true,
          },
        ],
        totalUsd: 2000,
        updatedAt: 1_700_000_000_000,
      },
    ],
    failedNetworks: [],
    totalUsd: 2000,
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
        body: JSON.stringify(TON_PORTFOLIO),
      });
      return;
    }
    if (path.endsWith('/swap/assets')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          assets: [
            {
              id: 'native',
              symbol: 'TON',
              name: 'Toncoin',
              decimals: 9,
              kind: 'native',
              contractAddress: 'ton',
              imageUrl: null,
              priceUsd: 2,
              verified: true,
            },
            {
              id: '-1:usdt-ton',
              symbol: 'USDT',
              name: 'Tether USD',
              decimals: 6,
              kind: 'jetton',
              contractAddress: '-1:usdt-ton',
              imageUrl: null,
              priceUsd: 1,
              verified: true,
            },
          ],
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

  await page.route('**/api/chain/swap/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/quote')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          provider: 'changenow',
          fromAsset: { id: 'evm:base:native', symbol: 'ETH', decimals: 18 },
          toAsset: { id: 'xrp:native', symbol: 'XRP', decimals: 6 },
          fromAmountRaw: '1000000000000000',
          toAmountRaw: '5000000',
          toAmount: '5',
          minAmountRaw: '100000000000',
          rate: 5000,
          estimatedTimeSeconds: 600,
          networkFeeRaw: '0',
          updatedAt: 1_700_000_000_000,
        }),
      });
      return;
    }
    if (url.pathname.endsWith('/create')) {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      expect(body['payoutAddress']).toMatch(/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          provider: 'changenow',
          id: 'order-e2e',
          fromAsset: { id: 'evm:base:native', symbol: 'ETH', decimals: 18 },
          toAsset: { id: 'xrp:native', symbol: 'XRP', decimals: 6 },
          fromAmountRaw: '1000000000000000',
          payinAddress: PAYIN,
          payinExtraId: null,
          payoutAddress: body['payoutAddress'],
          status: 'new',
          createdAt: 1_700_000_000_000,
        }),
      });
      return;
    }
    await route.fulfill({ status: 404, body: '{}' });
  });

  await page.route('**/api/chain/evm/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/portfolio')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(evmPortfolio(url.searchParams.get('address') ?? '')),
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
          network: 'base',
          chainId: 8453,
          nonce: 4,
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
      expect(JSON.parse(request.postData() ?? '{}').rawTransaction).toMatch(/^0x02/);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          txHash: TX_HASH,
          explorerUrl: `https://etherscan.io/tx/${TX_HASH}`,
        }),
      });
      return;
    }
    await route.fulfill({ status: 404, body: '{}' });
  });

  for (const chain of ['sol', 'btc', 'xrp']) {
    await page.route(`**/api/chain/${chain}/**`, async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/portfolio')) {
        const address = url.searchParams.get('address') ?? '';
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(
            chain === 'btc'
              ? {
                  address,
                  balanceRaw: '1000000',
                  balance: '0.01',
                  priceUsd: 50000,
                  usdValue: 500,
                  totalUsd: 500,
                  updatedAt: 1,
                }
              : chain === 'xrp'
                ? {
                    address,
                    balanceRaw: '10000000',
                    balance: '10',
                    priceUsd: 2,
                    usdValue: 20,
                    totalUsd: 20,
                    activated: true,
                    updatedAt: 1,
                  }
                : { address, assets: [], totalUsd: 0, updatedAt: 1 },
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

/** Open the grouped Trade picker and choose one asset by its option key. */
async function pickTradeAsset(page: Page, side: 'from' | 'to', key: string): Promise<void> {
  await page.getByTestId(`trade-${side}`).click();
  await page.getByTestId(`trade-${side}-option-${key}`).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Choose an asset by position in the grouped, rank-ordered list. */
async function pickTradeAssetIndex(page: Page, side: 'from' | 'to', index: number): Promise<void> {
  await page.getByTestId(`trade-${side}`).click();
  await page.getByRole('listbox').getByRole('option').nth(index).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

test.describe('cross-chain Trade', () => {
  test('quotes and executes a Base ETH → XRP swap through the provider', async ({ page }) => {
    await mockApis(page);
    await createWallet(page);
    await expect(page.getByTestId('asset-XRP-XRP')).toBeVisible();

    await page.getByRole('button', { name: 'Trade' }).click();

    await pickTradeAsset(page, 'from', 'evm:base:native');
    await pickTradeAsset(page, 'to', 'xrp:native');
    // Selector avatars carry the real chain badge.
    await expect(page.getByTestId('chain-badge-BASE')).not.toHaveCount(0);
    // L1 native XRP (like ETH on Ethereum) intentionally has no cutout badge.
    await expect(page.getByTestId('chain-badge-XRP')).toHaveCount(0);

    const quoteButton = page.getByRole('button', { name: 'Get quote' });
    await expect(quoteButton).toBeVisible();
    await page.getByTestId('trade-amount').fill('0.001');
    await expect(page.getByTestId('trade-amount')).toHaveValue('0.001');
    await quoteButton.click();

    await expect(page.getByRole('heading', { name: 'Review swap' })).toBeVisible();
    await expect(page.getByText('ChangeNOW')).toBeVisible();
    await expect(page.getByText('10 min')).toBeVisible();
    await expect(page.getByText(/5 XRP/).first()).toBeVisible();

    await page.getByRole('button', { name: 'Confirm swap' }).click();
    // Order created → the full deposit address is shown before anything is sent.
    await expect(page.getByRole('heading', { name: 'Send deposit' })).toBeVisible();
    await expect(page.getByTestId('payin-address')).toHaveText(PAYIN);
    await page.getByRole('button', { name: /^Send 0\.001 ETH$/ }).click();
    await expect(page.getByText('Swap submitted')).toBeVisible();
    await expect(page.getByText('order-e2e')).toBeVisible();
    await expect(page.getByText(TX_HASH)).toBeVisible();
  });

  test('keeps You sell / You buy visible above the action in idle, error and quoted states', async ({
    page,
  }) => {
    await mockApis(page);
    // This test owns the quote endpoint: the first call is a dust rejection, the second succeeds.
    let quoteCalls = 0;
    await page.route('**/api/chain/swap/quote', async (route) => {
      quoteCalls += 1;
      if (quoteCalls === 1) {
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({
            error: 'amount_too_small',
            reason: 'amount_too_small',
            minAmount: '0.01',
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          provider: 'changenow',
          fromAsset: { id: 'evm:base:native', symbol: 'ETH', decimals: 18 },
          toAsset: { id: 'xrp:native', symbol: 'XRP', decimals: 6 },
          fromAmountRaw: '1000000000000000',
          toAmountRaw: '5000000',
          toAmount: '5',
          minAmountRaw: '100000000000',
          rate: 5000,
          estimatedTimeSeconds: 600,
          networkFeeRaw: '0',
          updatedAt: 1_700_000_000_000,
        }),
      });
    });
    await createWallet(page);
    await page.getByRole('button', { name: 'Trade' }).click();
    await pickTradeAsset(page, 'from', 'evm:base:native');
    await pickTradeAsset(page, 'to', 'xrp:native');

    const cardLayout = async (): Promise<{
      sellVisible: boolean;
      buyVisible: boolean;
      actionBelowCards: boolean;
      gap: number;
    }> =>
      page.evaluate(() => {
        const sell = document.querySelector('[data-testid="trade-sell-card"]');
        const buy = document.querySelector('[data-testid="trade-buy-card"]');
        const labels = ['Get quote', 'Confirm swap'];
        const action = [...document.querySelectorAll('button')].find((button) =>
          labels.includes((button.textContent ?? '').trim()),
        );
        const rect = (element: Element | null): DOMRect | null =>
          element ? element.getBoundingClientRect() : null;
        const visible = (element: Element | null): boolean => {
          const box = rect(element);
          return box !== null && box.width > 0 && box.height > 0;
        };
        const buyBox = rect(buy);
        const actionBox = rect(action);
        return {
          sellVisible: visible(sell),
          buyVisible: visible(buy),
          actionBelowCards:
            buyBox !== null && actionBox !== null && actionBox.top >= buyBox.bottom - 1,
          gap: buyBox !== null && actionBox !== null ? actionBox.top - buyBox.bottom : -1,
        };
      });

    // Idle.
    let layout = await cardLayout();
    expect(layout.sellVisible).toBe(true);
    expect(layout.buyVisible).toBe(true);
    expect(layout.actionBelowCards).toBe(true);
    expect(layout.gap).toBeLessThan(260);

    // Error (dust rejection with a minimum): both cards stay put above the action.
    await page.getByTestId('trade-amount').fill('0.001');
    await page.getByRole('button', { name: 'Get quote' }).click();
    await expect(page.getByText('Minimum swap amount is ~0.01 ETH.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Use min' })).toBeVisible();
    layout = await cardLayout();
    expect(layout.sellVisible).toBe(true);
    expect(layout.buyVisible).toBe(true);
    expect(layout.actionBelowCards).toBe(true);
    expect(layout.gap).toBeLessThan(260);

    // Quoted: the review content replaces the form body, but the cards stay above it.
    await page.getByRole('button', { name: 'Get quote' }).click();
    const review = page.getByRole('heading', { name: 'Review swap' });
    await expect(review).toBeVisible();
    layout = await cardLayout();
    expect(layout.sellVisible).toBe(true);
    expect(layout.buyVisible).toBe(true);
    expect(layout.actionBelowCards).toBe(true);
    // The review panel sits between the cards and the confirm button; it must not push the
    // action a full extra viewport away (the regression this guards).
    expect(layout.gap).toBeLessThan(700);
    const reviewBox = await review.boundingBox();
    const buyBox = await page.getByTestId('trade-buy-card').boundingBox();
    expect(reviewBox?.y ?? 0).toBeGreaterThanOrEqual((buyBox?.y ?? 0) + (buyBox?.height ?? 0) - 1);
  });

  test('TON ↔ TON pairs are routed back to the STON.fi view', async ({ page }) => {
    await mockApis(page);
    await createWallet(page);
    await page.getByRole('button', { name: 'Trade' }).click();

    await pickTradeAssetIndex(page, 'from', 0);
    await pickTradeAssetIndex(page, 'to', 1);
    // Both assets are TON → the STON.fi engine renders without any manual mode tab.
    await expect(page.getByText('Quoted by STON.fi DEX v2.').first()).toBeVisible();
    await expect(page.getByTestId('trade-mode-cross')).toHaveCount(0);
  });
});

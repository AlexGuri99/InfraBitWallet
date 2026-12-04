/**
 * Wallet Home tests with a mocked same-origin read API:
 * loaded balances, skeleton/error (never a false $0.00), activity list + detail, Deposit QR,
 * privacy masking and ton-native-only filtering.
 */
import { describe, it, expect, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InMemoryStorage, VaultManager } from '@onezerowallet/crypto-vault';
import type { TonActivityItem, TonPortfolio } from '@onezerowallet/chain-ton';
import { UI_TON_NETWORK } from '../ui/wallet-shell';
import {
  TonApiError,
  type TonReadApi,
  type TonStakeApi,
  type TonSwapApi,
  type TonWriteApi,
} from '../ton/api';
import { MNEMONIC_12_HARDHAT, PASS } from './fixtures';
import { makeVault, renderShell } from './ui-helpers';

const FAST = { argon2TimeCost: 2, argon2MemoryCost: 19456, argon2Parallelism: 1 };
const TON_NATIVE_MNEMONIC = [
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
const JETTON = '-1:27b3b038792c090b59897fbd890c4f5bc8a63d9ffc716f5861968972f617908b';

function portfolio(): TonPortfolio {
  return {
    address: '0:debd442a01d7562dfa3f37c44d9d420e39aa2ef4f9f7a402ed1e3b9c0e389287',
    network: UI_TON_NETWORK,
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
        id: JETTON,
        symbol: 'USDT',
        name: 'Tether USD',
        decimals: 6,
        standard: 'jetton',
        balanceRaw: '2500000',
        balance: '2.5',
        usdValue: null,
      },
    ],
    updatedAt: 1_700_000_000_000,
    source: 'toncenter',
  };
}

const ACTIVITY: TonActivityItem[] = [
  {
    id: 'tx-1',
    direction: 'in',
    standard: 'native',
    symbol: 'TON',
    decimals: 9,
    amountRaw: '2000000000',
    amount: '2',
    counterparty: 'UQDevUQqAddWLfo_N8RNnUIOOaou9Pn3pALtHjucDjiSh3EY',
    timestamp: Math.floor(Date.now() / 1000) - 120,
    feeRaw: '1000000',
    fee: '0.001',
    status: 'ok',
    hash: 'AAAA',
    comment: 'hello [link removed]',
    isScam: false,
  },
];

function apiWith(
  value: TonPortfolio | (() => Promise<TonPortfolio>),
  activity: TonActivityItem[] = [],
): TonReadApi & TonWriteApi & TonSwapApi & TonStakeApi {
  return {
    getPortfolio: () => (typeof value === 'function' ? value() : Promise.resolve(value)),
    getActivity: () => Promise.resolve(activity),
    getWalletState: () => Promise.reject(new Error('not used')),
    emulate: () => Promise.reject(new Error('not used')),
    broadcast: () => Promise.reject(new Error('not used')),
    getSwapAssets: () => Promise.reject(new Error('not used')),
    getSwapQuote: () => Promise.reject(new Error('not used')),
    getStakingInfo: () => Promise.reject(new Error('not used')),
  };
}

async function unlockedManager(
  accountType: 'bip39-multichain' | 'ton-native-only' = 'bip39-multichain',
): Promise<VaultManager> {
  const manager = new VaultManager({ sealStorage: new InMemoryStorage(), config: FAST });
  const phrase = accountType === 'ton-native-only' ? TON_NATIVE_MNEMONIC : MNEMONIC_12_HARDHAT;
  const imported = await manager.importWallet(phrase, PASS, { accountType });
  expect(imported.ok).toBe(true);
  const unlocked = await manager.unlock(PASS);
  expect(unlocked.success).toBe(true);
  return manager;
}

describe('Wallet home: live TON data', () => {
  it('shows loaded balances, jettons and totals', async () => {
    const manager = await unlockedManager();
    renderShell({ ...makeVault(), manager }, apiWith(portfolio()));
    expect(
      await screen.findByTestId('hero-balance', undefined, { timeout: 5000 }),
    ).toHaveTextContent('$2.25');
    expect(screen.getByTestId('asset-TON')).toHaveTextContent('1.500 GRAM');
    expect(screen.getByTestId('asset-TON')).toHaveTextContent('$2.25');
    expect(screen.getByTestId('asset-USDT')).toHaveTextContent('2.500 USDT');
    expect(screen.getByText('Testnet')).toBeInTheDocument();
    expect(screen.getByTestId('ton-address-pill')).toHaveTextContent(/^0Q/);
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
  });

  it('shows an empty Available Funds state with a Deposit action when every balance is zero', async () => {
    const user = userEvent.setup();
    const empty = portfolio();
    empty.balanceRaw = '0';
    empty.balance = '0';
    empty.totalUsd = 0;
    empty.assets = empty.assets.map((asset) => ({
      ...asset,
      balanceRaw: '0',
      balance: '0',
      usdValue: null,
    }));
    const manager = await unlockedManager();
    renderShell({ ...makeVault(), manager }, apiWith(empty));
    expect(await screen.findByText('No available funds yet')).toBeVisible();
    expect(screen.queryByTestId('asset-TON')).toBeNull();
    await user.click(screen.getByTestId('empty-deposit'));
    expect(await screen.findByRole('heading', { name: 'Fund' })).toBeVisible();
  });

  it('queries the exact testnet address it displays (same 256-bit hash)', async () => {
    const user = userEvent.setup();
    const requested: string[] = [];
    const api: TonReadApi & TonWriteApi & TonSwapApi & TonStakeApi = {
      getPortfolio: (address) => {
        requested.push(address);
        return Promise.resolve(portfolio());
      },
      getActivity: (address) => {
        requested.push(address);
        return Promise.resolve([]);
      },
      getWalletState: () => Promise.reject(new Error('not used')),
      emulate: () => Promise.reject(new Error('not used')),
      broadcast: () => Promise.reject(new Error('not used')),
      getSwapAssets: () => Promise.reject(new Error('not used')),
      getSwapQuote: () => Promise.reject(new Error('not used')),
      getStakingInfo: () => Promise.reject(new Error('not used')),
    };
    const manager = await unlockedManager();
    renderShell({ ...makeVault(), manager }, api);
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
    });

    await user.click(screen.getByRole('button', { name: 'Deposit' }));
    const displayed = screen.getByTestId('address-TON').textContent;
    expect(displayed).toMatch(/^0Q/);

    const hashOf = (address: string): string => {
      const binary = atob(address.replace(/-/g, '+').replace(/_/g, '/'));
      return Array.from(binary.slice(2, 34))
        .map((char) => char.charCodeAt(0).toString(16).padStart(2, '0'))
        .join('');
    };
    expect(requested.length).toBeGreaterThan(0);
    for (const address of requested) {
      expect(address).toBe(displayed);
      expect(hashOf(address)).toBe(hashOf(displayed));
      expect(address).not.toMatch(/^0:/);
    }
  });

  it('formats the hero TON amount to at most four decimals', async () => {
    const p = portfolio();
    p.balanceRaw = '3999999979';
    p.balance = '3.999999979';
    const native = p.assets[0];
    if (!native) throw new Error('missing native asset');
    p.totalUsd = 6;
    p.assets = [{ ...native, balanceRaw: '3999999979', balance: '3.999999979', usdValue: 6 }];
    const manager = await unlockedManager();
    renderShell({ ...makeVault(), manager }, apiWith(p));
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$6.00');
    });
    expect(screen.getByText(/3\.9999 GRAM/)).toBeInTheDocument();
    expect(screen.getByTestId('asset-TON')).toHaveTextContent('4.000 GRAM');
  });

  it('labels bounced refunds and opens the live detail view', async () => {
    const user = userEvent.setup();
    const baseItem = ACTIVITY[0];
    if (!baseItem) throw new Error('missing activity fixture');
    const bounced: TonActivityItem[] = [
      {
        ...baseItem,
        id: 'bounce-1',
        direction: 'out',
        amountRaw: '49933333',
        amount: '0.049933333',
        isBounce: true,
      },
    ];
    const manager = await unlockedManager();
    renderShell({ ...makeVault(), manager }, apiWith(portfolio(), bounced));
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
    });
    const row = await screen.findByTestId('activity-bounce-1');
    expect(row).toHaveTextContent('Bounced');
    await user.click(row);
    expect(screen.getByRole('heading', { name: 'Bounced' })).toBeInTheDocument();
  });

  it('masks every balance from the top bar', async () => {
    const user = userEvent.setup();
    const manager = await unlockedManager();
    renderShell({ ...makeVault(), manager }, apiWith(portfolio()));
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
    });
    await user.click(screen.getByRole('button', { name: 'Hide balance' }));
    expect(screen.getByTestId('hero-balance')).toHaveTextContent('••••');
    expect(screen.getByTestId('asset-TON')).toHaveTextContent('••••');
    await user.click(screen.getByRole('button', { name: 'Show balance' }));
    expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
  });

  it('shows a loading state, never a false $0.00', async () => {
    let resolve!: (value: TonPortfolio) => void;
    const pending = new Promise<TonPortfolio>((res) => {
      resolve = res;
    });
    const manager = await unlockedManager();
    renderShell(
      { ...makeVault(), manager },
      apiWith(() => pending),
    );
    expect(screen.getByTestId('hero-balance')).toHaveTextContent('…');
    // Zero/placeholder balances never render as Available Funds rows.
    expect(screen.queryByTestId('asset-TON')).toBeNull();
    resolve(portfolio());
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
    });
  });

  it('shows an offline banner with Retry and no $0.00 on error', async () => {
    const user = userEvent.setup();
    let calls = 0;
    const api: TonReadApi & TonWriteApi & TonSwapApi & TonStakeApi = {
      getPortfolio: () => {
        calls += 1;
        if (calls === 1) return Promise.reject(new TonApiError('offline'));
        return Promise.resolve(portfolio());
      },
      getActivity: () => Promise.resolve([]),
      getWalletState: () => Promise.reject(new Error('not used')),
      emulate: () => Promise.reject(new Error('not used')),
      broadcast: () => Promise.reject(new Error('not used')),
      getSwapAssets: () => Promise.reject(new Error('not used')),
      getSwapQuote: () => Promise.reject(new Error('not used')),
      getStakingInfo: () => Promise.reject(new Error('not used')),
    };
    const manager = await unlockedManager();
    renderShell({ ...makeVault(), manager }, api);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Offline/);
    expect(screen.getByTestId('hero-balance')).toHaveTextContent('—');
    expect(screen.queryByTestId('asset-TON')).toBeNull();
    expect(screen.queryByText('$0.00')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
    });
  });

  it('Deposit screen shows only the TON address and an inline QR (no chain traps)', async () => {
    const user = userEvent.setup();
    const manager = await unlockedManager();
    renderShell({ ...makeVault(), manager }, apiWith(portfolio()));
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
    });
    await user.click(screen.getByRole('button', { name: 'Deposit' }));
    expect(screen.getByRole('heading', { name: 'Fund' })).toBeInTheDocument();
    expect(screen.getByTestId('address-TON')).toHaveTextContent(/^0Q/);
    expect(screen.queryByRole('button', { name: 'TRON' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'EVM' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('address-TRON')).not.toBeInTheDocument();
    expect(screen.queryByTestId('address-EVM')).not.toBeInTheDocument();
    expect(document.querySelector('svg[role="img"]')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Back' }));
  });

  it('renders activity and opens a sanitized detail view', async () => {
    const user = userEvent.setup();
    const manager = await unlockedManager();
    renderShell({ ...makeVault(), manager }, apiWith(portfolio(), ACTIVITY));
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
    });
    expect(await screen.findByTestId('activity-tx-1')).toHaveTextContent('+2.000 GRAM');
    await user.click(screen.getByTestId('activity-tx-1'));
    const heading = screen.getByRole('heading', { name: 'Received' });
    expect(heading).toBeInTheDocument();
    expect(screen.getByText('hello [link removed]')).toBeInTheDocument();
    expect(document.querySelector('a[href*="testnet.tonviewer.com/transaction"]')).not.toBeNull();
  });

  it('labels today as Today and keeps the time under the amount', async () => {
    const manager = await unlockedManager();
    renderShell({ ...makeVault(), manager }, apiWith(portfolio(), ACTIVITY));
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
    });
    const row = await screen.findByTestId('activity-tx-1');
    // The date-group pill is relative for the current day.
    expect(screen.getByText('Today')).toBeInTheDocument();

    // Time sits in the right-hand column, directly under the amount.
    const time = within(row).getByTestId('activity-time-tx-1');
    expect(time).toHaveTextContent(/^([01]\d|2[0-3]):[0-5]\d$/);
    const rightColumn = time.parentElement;
    expect(rightColumn).not.toBeNull();
    expect(rightColumn).toHaveTextContent('+2.000 GRAM');

    // The counterparty line no longer carries a "· HH:MM" suffix (address keeps its room).
    expect(within(row).getByText(/^from /)).not.toHaveTextContent(/\d{2}:\d{2}/);
    // A comment is separated on the left, so it can never clip the time.
    expect(within(row).getByTestId('activity-detail-tx-1')).toHaveTextContent(
      'hello [link removed]',
    );
  });

  it('shows the empty activity state', async () => {
    const manager = await unlockedManager();
    renderShell({ ...makeVault(), manager }, apiWith(portfolio(), []));
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
    });
    expect(await screen.findByText(/No transactions yet/)).toBeInTheDocument();
  });

  it('shows no TRON/EVM asset rows for a standard wallet either (focused TON v1)', async () => {
    const user = userEvent.setup();
    const manager = await unlockedManager();
    renderShell({ ...makeVault(), manager }, apiWith(portfolio()));
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
    });
    expect(screen.queryByTestId('asset-TRX')).not.toBeInTheDocument();
    expect(screen.queryByTestId('asset-ETH')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Deposit' }));
    expect(screen.getByTestId('address-TON')).toHaveTextContent(/^0Q/);
    expect(screen.queryByTestId('address-TRON')).not.toBeInTheDocument();
    expect(screen.queryByTestId('address-EVM')).not.toBeInTheDocument();
  });

  it('runs the send flow from signed payload + emulation, rejecting mainnet prefixes', async () => {
    const user = userEvent.setup();
    const manager = await unlockedManager();
    const info = manager.getSession()?.getPublicInfo(0);
    if (!info) throw new Error('no info');
    const api: TonReadApi & TonWriteApi & TonSwapApi & TonStakeApi = {
      getPortfolio: () => Promise.resolve(portfolio()),
      getActivity: () => Promise.resolve([]),
      getWalletState: () =>
        Promise.resolve({
          address: info.ton.addressTestnetNonBounceable,
          network: 'testnet',
          status: 'uninit',
          seqno: 0,
          balanceRaw: '1500000000',
          source: 'toncenter',
        }),
      emulate: () =>
        Promise.resolve({
          ok: true,
          estimatedFeeRaw: '1000000',
          balanceChanges: [{ assetId: 'ton', symbol: 'TON', deltaRaw: '-101000000', decimals: 9 }],
          warnings: [],
          willBounce: false,
        }),
      broadcast: () => Promise.resolve({ messageHash: { hex: 'ab'.repeat(32), base64: 'qquq' } }),
      getSwapAssets: () => Promise.reject(new Error('not used')),
      getSwapQuote: () => Promise.reject(new Error('not used')),
      getStakingInfo: () => Promise.reject(new Error('not used')),
    };
    renderShell({ ...makeVault(), manager }, api);
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
    });
    await user.click(screen.getByRole('button', { name: 'Send / Sell' }));
    expect(await screen.findByRole('heading', { name: 'Send GRAM' })).toBeInTheDocument();

    await user.type(
      screen.getByLabelText('Recipient'),
      `EQ${info.ton.addressTestnetNonBounceable.slice(2)}`,
    );
    await user.type(screen.getByLabelText('Amount'), '0.1');
    await user.click(screen.getByRole('button', { name: 'Review transfer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Mainnet-only/);

    await user.clear(screen.getByLabelText('Recipient'));
    await user.type(screen.getByLabelText('Recipient'), info.ton.addressTestnetNonBounceable);
    await user.click(screen.getByRole('button', { name: 'Review transfer' }));
    expect(await screen.findByText(/First send — deploys Wallet V5R1/)).toBeInTheDocument();
    expect(screen.getByText(/Network fee/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Confirm & Send' }));
    expect(await screen.findByRole('heading', { name: 'Submitted' })).toBeInTheDocument();
    expect(screen.getByText(/testnet\.tonviewer\.com\/message/)).toBeInTheDocument();
  });

  it('polls only the TON chain while a submitted transfer is pending', async () => {
    const manager = await unlockedManager();
    const info = manager.getSession()?.getPublicInfo(0);
    if (!info) throw new Error('no info');
    const tonPortfolio = vi.fn(() => Promise.resolve(portfolio()));
    const tonActivity = vi.fn(() => Promise.resolve([] as TonActivityItem[]));
    const api: TonReadApi & TonWriteApi & TonSwapApi & TonStakeApi = {
      ...apiWith(portfolio()),
      getPortfolio: tonPortfolio,
      getActivity: tonActivity,
      getWalletState: () =>
        Promise.resolve({
          address: info.ton.addressTestnetNonBounceable,
          network: 'testnet',
          status: 'uninit',
          seqno: 0,
          balanceRaw: '1500000000',
          source: 'toncenter',
        }),
      emulate: () =>
        Promise.resolve({
          ok: true,
          estimatedFeeRaw: '1000000',
          balanceChanges: [{ assetId: 'ton', symbol: 'TON', deltaRaw: '-101000000', decimals: 9 }],
          warnings: [],
          willBounce: false,
        }),
      broadcast: () => Promise.resolve({ messageHash: { hex: 'ab'.repeat(32), base64: 'qquq' } }),
    };
    const evmGetPortfolio = vi.fn(() => Promise.reject(new Error('no evm')));
    const solGetPortfolio = vi.fn(() => Promise.reject(new Error('no sol')));
    const btcGetPortfolio = vi.fn(() => Promise.reject(new Error('no btc')));
    const xrpGetPortfolio = vi.fn(() => Promise.reject(new Error('no xrp')));
    const unused = {
      getActivity: () => Promise.resolve([]),
      estimateFee: () => Promise.reject(new Error('not used')),
      broadcast: () => Promise.reject(new Error('not used')),
    };
    renderShell({ ...makeVault(), manager }, api, {
      evmApi: { getPortfolio: evmGetPortfolio, ...unused },
      solApi: { getPortfolio: solGetPortfolio, ...unused },
      btcApi: { getPortfolio: btcGetPortfolio, ...unused },
      xrpApi: { getPortfolio: xrpGetPortfolio, ...unused },
    });
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
    });

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Send / Sell' }));
    await user.type(screen.getByLabelText('Recipient'), info.ton.addressTestnetNonBounceable);
    await user.type(screen.getByLabelText('Amount'), '0.1');
    await user.click(screen.getByRole('button', { name: 'Review transfer' }));
    await user.click(await screen.findByRole('button', { name: 'Confirm & Send' }));
    await screen.findByRole('heading', { name: 'Submitted' });
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getAllByText(/Pending/).length).toBeGreaterThan(0);
    });

    const evmCalls = evmGetPortfolio.mock.calls.length;
    const solCalls = solGetPortfolio.mock.calls.length;
    const btcCalls = btcGetPortfolio.mock.calls.length;
    const xrpCalls = xrpGetPortfolio.mock.calls.length;
    const tonCalls = tonPortfolio.mock.calls.length;

    // First backoff tick (4s): only the TON portfolio is refreshed; every other chain is untouched.
    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 4_500);
      });
    });
    expect(tonPortfolio.mock.calls.length).toBeGreaterThan(tonCalls);
    expect(evmGetPortfolio).toHaveBeenCalledTimes(evmCalls);
    expect(solGetPortfolio).toHaveBeenCalledTimes(solCalls);
    expect(btcGetPortfolio).toHaveBeenCalledTimes(btcCalls);
    expect(xrpGetPortfolio).toHaveBeenCalledTimes(xrpCalls);

    // The optimistic row survives a poll that brings no matching confirmation.
    expect(screen.getAllByText(/Pending/).length).toBeGreaterThan(0);

    // Once the chain reports the matching transfer, the optimistic row is replaced by the real one.
    tonActivity.mockImplementation(() =>
      Promise.resolve([
        {
          ...ACTIVITY[0],
          id: 'confirmed-1',
          direction: 'out',
          symbol: 'TON',
          amountRaw: '100000000',
          amount: '0.1',
          counterparty: info.ton.addressTestnetNonBounceable,
          hash: 'qquq',
          timestamp: Math.floor(Date.now() / 1000),
        } as TonActivityItem,
      ]),
    );
    await waitFor(
      () => {
        expect(screen.queryAllByText(/Pending/)).toHaveLength(0);
      },
      { timeout: 15_000 },
    );
  }, 35_000);

  it('opens Settings from the Home header gear (no bottom tab bar)', async () => {
    const user = userEvent.setup();
    const onTabChange = vi.fn();
    const manager = await unlockedManager();
    renderShell({ ...makeVault(), manager }, apiWith(portfolio()), { onTabChange });
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
    });
    // The bottom navigation was removed in PR 3; Settings is one tap away in the header.
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(onTabChange).toHaveBeenCalledWith('settings');
    expect(screen.queryByRole('tab', { name: 'Market' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Assistant' })).not.toBeInTheDocument();
  });
});

describe('Send .ton resolution', () => {
  it('resolves the name server-side and shows the address on Review', async () => {
    const user = userEvent.setup();
    const manager = await unlockedManager();
    const info = manager.getSession()?.getPublicInfo(0);
    expect(info).toBeDefined();
    const requested: string[] = [];
    const api = {
      ...apiWith(portfolio()),
      getWalletState: () =>
        Promise.resolve({
          address: info?.ton.addressTestnetNonBounceable ?? '',
          network: 'testnet' as const,
          status: 'uninit' as const,
          seqno: 0,
          balanceRaw: '1500000000',
          source: 'toncenter' as const,
        }),
      emulate: () =>
        Promise.resolve({
          ok: true,
          estimatedFeeRaw: '1000000',
          balanceChanges: [{ assetId: 'ton', symbol: 'TON', deltaRaw: '-101000000', decimals: 9 }],
          warnings: [],
          willBounce: false,
        }),
      broadcast: () => Promise.resolve({ messageHash: { hex: 'ab'.repeat(32), base64: 'qquq' } }),
      resolveDns: (domain: string) => {
        requested.push(domain);
        return Promise.resolve(info?.ton.addressRaw ?? null);
      },
    };
    renderShell({ ...makeVault(), manager }, api);
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
    });

    await user.click(screen.getByRole('button', { name: 'Send / Sell' }));
    await user.type(screen.getByLabelText('Recipient'), 'alice.ton');
    await user.type(screen.getByLabelText('Amount'), '0.1');
    await user.click(screen.getByRole('button', { name: 'Review transfer' }));

    expect(await screen.findByRole('heading', { name: 'Review transfer' })).toBeInTheDocument();
    expect(requested).toEqual(['alice.ton']);
    expect(screen.getByText(/Resolved from/)).toHaveTextContent('alice.ton');
    expect(screen.getByText(/^0Q[0-9A-Za-z_-]{46}$/)).toBeInTheDocument();
  });
});

/**
 * Settings → About & legal: three interactive rows (About / Terms / Privacy) opening their own
 * sheets, plus the Title Case per-network pills in Home → Available Funds.
 */
import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InMemoryStorage, VaultManager } from '@onezerowallet/crypto-vault';
import type { TonPortfolio } from '@onezerowallet/chain-ton';
import { UI_TON_NETWORK } from '../ui/wallet-shell';
import type { TonReadApi, TonStakeApi, TonSwapApi, TonWriteApi } from '../ton/api';
import { assetNetworkTitle } from '../ui/asset';
import { APP_VERSION } from '../ui/app-info';
import { MNEMONIC_12_HARDHAT, PASS } from './fixtures';
import { makeVault, renderShell } from './ui-helpers';

const FAST = { argon2TimeCost: 2, argon2MemoryCost: 19456, argon2Parallelism: 1 };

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
    ],
    updatedAt: 1_700_000_000_000,
    source: 'toncenter',
  };
}

function apiWith(): TonReadApi & TonWriteApi & TonSwapApi & TonStakeApi {
  return {
    getPortfolio: () => Promise.resolve(portfolio()),
    getActivity: () => Promise.resolve([]),
    getWalletState: () => Promise.reject(new Error('not used')),
    emulate: () => Promise.reject(new Error('not used')),
    broadcast: () => Promise.reject(new Error('not used')),
    getSwapAssets: () => Promise.reject(new Error('not used')),
    getSwapQuote: () => Promise.reject(new Error('not used')),
    getStakingInfo: () => Promise.reject(new Error('not used')),
  };
}

async function manager(): Promise<VaultManager> {
  const manager = new VaultManager({ sealStorage: new InMemoryStorage(), config: FAST });
  const imported = await manager.importWallet(MNEMONIC_12_HARDHAT, PASS);
  expect(imported.ok).toBe(true);
  expect((await manager.unlock(PASS)).success).toBe(true);
  return manager;
}

describe('Settings → About & legal', () => {
  it('lists About, Terms of Use and Privacy Policy as interactive rows', async () => {
    const user = userEvent.setup();
    renderShell({ ...makeVault(), manager: await manager() }, apiWith(), { tab: 'settings' });
    await screen.findByRole('heading', { name: 'Settings', level: 1 });

    const about = await screen.findByRole('button', { name: /^About$/ });
    const terms = screen.getByRole('button', { name: /Terms of Use/ });
    const privacy = screen.getByRole('button', { name: /Privacy Policy/ });
    for (const row of [about, terms, privacy]) {
      expect(row).toBeInTheDocument();
    }
    // The old inline link row is gone.
    expect(screen.queryByRole('link', { name: /Terms of Use/ })).not.toBeInTheDocument();

    await user.click(about);
    const dialog = await screen.findByRole('dialog', { name: 'About' });
    expect(dialog).toHaveTextContent(`Version ${APP_VERSION}`);
    expect(dialog).toHaveTextContent('Supported networks');
    expect(dialog).toHaveTextContent('XRP');
    expect(dialog).toHaveTextContent('Bitcoin');
  });

  it('opens the self-hosted Terms and Privacy sheets from their rows', async () => {
    const user = userEvent.setup();
    renderShell({ ...makeVault(), manager: await manager() }, apiWith(), { tab: 'settings' });
    await screen.findByRole('heading', { name: 'Settings', level: 1 });

    await user.click(await screen.findByRole('button', { name: /Terms of Use/ }));
    expect(await screen.findByRole('dialog', { name: 'Terms of Use' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    await user.click(screen.getByRole('button', { name: /Privacy Policy/ }));
    expect(await screen.findByRole('dialog', { name: 'Privacy Policy' })).toBeInTheDocument();
  });
});

describe('Available Funds network pills', () => {
  it('renders Title Case per-network labels with distinct tints', async () => {
    renderShell({ ...makeVault(), manager: await manager() }, apiWith());
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
    });
    const pill = screen.getByTestId('network-badge');
    // Title Case, never the uppercase transform.
    expect(pill).toHaveTextContent('Ton');
    expect(pill.className).toContain('net-pill');
    expect(pill.className).not.toContain('uppercase');
    expect(pill.getAttribute('data-network')).toBe('ton');
    expect(pill.getAttribute('style') ?? '').toContain('--net-ton-bg');
  });

  it('maps every chain to its own Title Case key and label', () => {
    expect(assetNetworkTitle({ chain: 'ton' })).toEqual({ key: 'ton', label: 'Ton' });
    expect(assetNetworkTitle({ chain: 'evm', network: 'base' })).toEqual({
      key: 'base',
      label: 'Base',
    });
    expect(assetNetworkTitle({ chain: 'evm', network: 'bsc' })).toEqual({
      key: 'bnb',
      label: 'Bnb',
    });
    expect(assetNetworkTitle({ chain: 'sol' })).toEqual({ key: 'solana', label: 'Solana' });
    expect(assetNetworkTitle({ chain: 'btc' })).toEqual({ key: 'bitcoin', label: 'Bitcoin' });
    expect(assetNetworkTitle({ chain: 'xrp' })).toEqual({ key: 'xrp', label: 'Xrp' });
    expect(assetNetworkTitle({ chain: 'evm', network: 'ethereum' })).toEqual({
      key: 'ethereum',
      label: 'Ethereum',
    });
    const keys = new Set(
      [
        { chain: 'ton' as const },
        { chain: 'evm' as const, network: 'ethereum' as const },
        { chain: 'evm' as const, network: 'base' as const },
        { chain: 'evm' as const, network: 'arbitrum' as const },
        { chain: 'evm' as const, network: 'bsc' as const },
        { chain: 'evm' as const, network: 'polygon' as const },
        { chain: 'sol' as const },
        { chain: 'btc' as const },
        { chain: 'xrp' as const },
      ].map((asset) => assetNetworkTitle(asset).key),
    );
    expect(keys.size).toBe(9);
  });
});

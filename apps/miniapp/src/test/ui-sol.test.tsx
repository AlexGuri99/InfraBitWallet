/**
 * Solana surfaces: Home rows after TON/EVM, the Receive tab, the send flow (fee with ATA rent,
 * local Ed25519 signing, broadcast) and the ton-native-only hide rule.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InMemoryStorage, VaultManager } from '@onezerowallet/crypto-vault';
import type { TonPortfolio } from '@onezerowallet/chain-ton';
import type { EvmPortfolio } from '@onezerowallet/chain-evm';
import type { SolAssetBalance, SolFeeEstimate, SolPortfolio } from '@onezerowallet/chain-sol';
import { base58 } from '@scure/base';
import type { TonReadApi, TonStakeApi, TonSwapApi, TonWriteApi } from '../ton/api';
import type { EvmApi } from '../evm/api';
import type { SolApi } from '../sol/api';
import { SolSendScreen } from '../ui/send-sol';
import { isSolEnabled } from '../ui/chains';
import { UI_TON_NETWORK } from '../ui/wallet-shell';
import { MNEMONIC_12_HARDHAT, PASS } from './fixtures';
import { makeVault, renderShell, renderWithProviders } from './ui-helpers';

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
const RECIPIENT = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';

function tonPortfolio(): TonPortfolio {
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

function solAssets(): SolAssetBalance[] {
  return [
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
  ];
}

function solPortfolio(address: string): SolPortfolio {
  return { address, assets: solAssets(), totalUsd: 32.5, updatedAt: 1_700_000_000_000 };
}

function tonApi(): TonReadApi & TonWriteApi & TonSwapApi & TonStakeApi {
  return {
    getPortfolio: () => Promise.resolve(tonPortfolio()),
    getActivity: () => Promise.resolve([]),
    getWalletState: () => Promise.reject(new Error('not used')),
    emulate: () => Promise.reject(new Error('not used')),
    broadcast: () => Promise.reject(new Error('not used')),
    getSwapAssets: () => Promise.reject(new Error('not used')),
    getSwapQuote: () => Promise.reject(new Error('not used')),
    getStakingInfo: () => Promise.reject(new Error('not used')),
  };
}

function emptyEvmPortfolio(address: string): EvmPortfolio {
  return { address, networks: [], failedNetworks: [], totalUsd: 0, updatedAt: 1 };
}

function emptyEvmApi(address: string): EvmApi {
  return {
    getPortfolio: () => Promise.resolve(emptyEvmPortfolio(address)),
    getActivity: () => Promise.resolve([]),
    estimateFee: () => Promise.reject(new Error('not used')),
    broadcast: () => Promise.reject(new Error('not used')),
  };
}

function solApi(portfolio: SolPortfolio): SolApi {
  return {
    getPortfolio: () => Promise.resolve(portfolio),
    getActivity: () => Promise.resolve([]),
    estimateFee: () => Promise.reject(new Error('not used')),
    broadcast: () => Promise.reject(new Error('not used')),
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

describe('Solana registry', () => {
  it('is enabled by default and hidden for ton-native-only accounts', () => {
    expect(isSolEnabled(undefined)).toBe(true);
    expect(isSolEnabled('false')).toBe(false);
  });
});

describe('Solana Home', () => {
  it('renders TON then SOL/USDC/USDT with a SOL badge and combined total', async () => {
    const manager = await unlockedManager();
    const solAddress = manager.getSession()?.getPublicInfo(0)?.sol?.address;
    const evmAddress = manager.getSession()?.getPublicInfo(0)?.evm?.address;
    if (!solAddress || !evmAddress) throw new Error('missing multichain addresses');
    const { container } = renderShell({ ...makeVault(), manager }, tonApi(), {
      evmApi: emptyEvmApi(evmAddress),
      solApi: solApi(solPortfolio(solAddress)),
    });
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$34.75');
    });
    expect(screen.getByTestId('asset-SOL-SOL')).toHaveTextContent('1.500 SOL');
    expect(screen.getByTestId('asset-USDC-SOL')).toHaveTextContent('2.500 USDC');
    expect(screen.getByTestId('asset-USDT-SOL')).toHaveTextContent('0.000 USDT');
    const rows = [...container.querySelectorAll('[data-testid^="asset-"]')].map((node) =>
      node.getAttribute('data-testid'),
    );
    expect(rows[0]).toBe('asset-TON');
    expect(rows.indexOf('asset-SOL-SOL')).toBeGreaterThan(0);
  });

  it('hides Solana for a ton-native-only wallet', async () => {
    const manager = await unlockedManager('ton-native-only');
    const getPortfolio = vi.fn();
    renderShell({ ...makeVault(), manager }, tonApi(), {
      evmApi: {
        getPortfolio: () => Promise.resolve(emptyEvmPortfolio('')),
        getActivity: () => Promise.resolve([]),
        estimateFee: () => Promise.reject(new Error('not used')),
        broadcast: () => Promise.reject(new Error('not used')),
      },
      solApi: {
        getPortfolio,
        getActivity: () => Promise.resolve([]),
        estimateFee: () => Promise.reject(new Error('not used')),
        broadcast: () => Promise.reject(new Error('not used')),
      },
    });
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$2.25');
    });
    expect(screen.queryByTestId('asset-SOL-SOL')).toBeNull();
    expect(getPortfolio).toHaveBeenCalledTimes(0);
  });

  it('offers the Base58 address on the Receive screen', async () => {
    const user = userEvent.setup();
    const manager = await unlockedManager();
    const info = manager.getSession()?.getPublicInfo(0);
    if (!info?.sol || !info.evm) throw new Error('missing addresses');
    renderShell({ ...makeVault(), manager }, tonApi(), {
      evmApi: emptyEvmApi(info.evm.address),
      solApi: solApi(solPortfolio(info.sol.address)),
    });
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$34.75');
    });
    await user.click(screen.getByRole('button', { name: 'Deposit' }));
    await user.click(screen.getByTestId('receive-tab-sol'));
    expect(screen.getByTestId('address-SOL')).toHaveTextContent(info.sol.address);
    expect(screen.getByText(/Send only SOL or SPL tokens on Solana/)).toBeVisible();
  });
});

describe('Solana Send', () => {
  it('shows ATA rent, signs locally and broadcasts', async () => {
    const user = userEvent.setup();
    const manager = await unlockedManager();
    const info = manager.getSession()?.getPublicInfo(0);
    if (!info?.sol) throw new Error('missing Solana account');
    const blockhash = base58.encode(new Uint8Array(32).fill(9));
    const signature = base58.encode(new Uint8Array(64).fill(4));
    const fee: SolFeeEstimate = {
      recentBlockhash: blockhash,
      lastValidBlockHeight: 500,
      baseFeeRaw: '5000',
      ataRentRaw: '2039280',
      feeRaw: '2044280',
      requiresAtaCreation: true,
      nativeSymbol: 'SOL',
      usdValue: 0.0000409,
    };
    const broadcast = vi.fn(() =>
      Promise.resolve({ signature, explorerUrl: `https://solscan.io/tx/${signature}` }),
    );
    const api: SolApi = {
      getPortfolio: () => Promise.reject(new Error('not used')),
      getActivity: () => Promise.resolve([]),
      estimateFee: () => Promise.resolve(fee),
      broadcast,
    };
    renderWithProviders(
      <SolSendScreen
        manager={manager}
        info={info}
        assets={solAssets()}
        api={api}
        onBack={() => {}}
      />,
    );

    // Select USDC so the ATA path is exercised.
    await user.selectOptions(screen.getByTestId('sol-send-asset'), USDC);
    await user.type(screen.getByLabelText('Recipient'), RECIPIENT);
    await user.type(screen.getByTestId('sol-send-amount'), '1.5');
    await user.click(screen.getByRole('button', { name: 'Review' }));

    expect(await screen.findByRole('heading', { name: 'Review' })).toBeInTheDocument();
    expect(screen.getByText(/0\.00203928 SOL one-time rent/)).toBeInTheDocument();
    expect(screen.getByText(/0\.00204428 SOL/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Confirm & Send' }));
    expect(await screen.findByRole('heading', { name: 'Submitted' })).toBeInTheDocument();
    expect(broadcast).toHaveBeenCalledTimes(1);
    const [payload] = broadcast.mock.calls[0] as unknown as [string];
    expect(payload.length).toBeGreaterThan(100);
  });

  it('rejects an invalid recipient without estimating a fee', async () => {
    const user = userEvent.setup();
    const manager = await unlockedManager();
    const info = manager.getSession()?.getPublicInfo(0);
    if (!info?.sol) throw new Error('missing Solana account');
    const estimateFee = vi.fn();
    renderWithProviders(
      <SolSendScreen
        manager={manager}
        info={info}
        assets={solAssets()}
        api={{
          getPortfolio: () => Promise.reject(new Error('not used')),
          getActivity: () => Promise.resolve([]),
          estimateFee,
          broadcast: () => Promise.reject(new Error('not used')),
        }}
        onBack={() => {}}
      />,
    );
    await user.type(screen.getByLabelText('Recipient'), '0x1234');
    await user.type(screen.getByTestId('sol-send-amount'), '1');
    await user.click(screen.getByRole('button', { name: 'Review' }));
    expect(await screen.findByText('Enter a valid Solana address')).toBeInTheDocument();
    expect(estimateFee).toHaveBeenCalledTimes(0);
  });
});

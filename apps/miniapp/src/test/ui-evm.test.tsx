/**
 * EVM surfaces: multi-network Home rows + combined total, the Receive network tabs, the EVM Send
 * flow (signing through the vault session, broadcast through the same-origin proxy), and the
 * `ton-native-only` hide rule.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InMemoryStorage, VaultManager } from '@onezerowallet/crypto-vault';
import type { TonPortfolio } from '@onezerowallet/chain-ton';
import type { EvmAssetBalance, EvmFeeEstimate, EvmPortfolio } from '@onezerowallet/chain-evm';
import type { TonReadApi, TonStakeApi, TonSwapApi, TonWriteApi } from '../ton/api';
import type { EvmApi } from '../evm/api';
import { EvmSendScreen } from '../ui/send-evm';
import { createChainRegistry, isEvmEnabled } from '../ui/chains';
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
const USDC_ETH = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const RECIPIENT = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';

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

function ethAsset(overrides: Partial<EvmAssetBalance> = {}): EvmAssetBalance {
  return {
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
    ...overrides,
  };
}

function evmPortfolio(address: string): EvmPortfolio {
  const usdc: EvmAssetBalance = {
    network: 'ethereum',
    assetId: USDC_ETH,
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 6,
    standard: 'token',
    balanceRaw: '0',
    balance: '0',
    priceUsd: 1,
    usdValue: 0,
    pinned: true,
  };
  const baseEth = ethAsset({
    network: 'base',
    balanceRaw: '500000000000000000',
    balance: '0.5',
    usdValue: 1000,
  });
  return {
    address,
    networks: [
      {
        network: 'ethereum',
        chainId: 1,
        address,
        assets: [ethAsset(), usdc],
        totalUsd: 2000,
        updatedAt: 1_700_000_000_000,
      },
      {
        network: 'base',
        chainId: 8453,
        address,
        assets: [baseEth],
        totalUsd: 1000,
        updatedAt: 1_700_000_000_000,
      },
    ],
    failedNetworks: [],
    totalUsd: 3000,
    updatedAt: 1_700_000_000_000,
  };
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

function evmApi(portfolio: EvmPortfolio): EvmApi {
  return {
    getPortfolio: () => Promise.resolve(portfolio),
    getActivity: () => Promise.resolve([]),
    estimateFee: () => Promise.reject(new Error('not used')),
    broadcast: () => Promise.reject(new Error('not used')),
  };
}

// A fresh manager per test: `session.ts` keeps one process-wide active session, so sharing an
// unlocked manager across account types would let one test lock another's session.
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

describe('chain registry', () => {
  it('enables EVM by default and disables it for a ton-native-only account', () => {
    expect(isEvmEnabled(undefined)).toBe(true);
    expect(isEvmEnabled('true')).toBe(true);
    expect(isEvmEnabled('false')).toBe(false);

    const multichain = createChainRegistry('testnet', {
      supportedChains: ['ton', 'evm'],
    });
    expect(multichain.getEnabled('evm')).toBeDefined();
    expect(multichain.listEnabled()[0]?.metadata.id).toBe('ton');

    const nativeOnly = createChainRegistry('testnet', { supportedChains: ['ton'] });
    expect(nativeOnly.getEnabled('evm')).toBeUndefined();
  });
});

describe('EVM Home', () => {
  it('shows TON first, then non-zero/pinned EVM assets with network badges and a combined total', async () => {
    const manager = await unlockedManager();
    const address = manager.getSession()?.getPublicInfo(0)?.evm?.address;
    if (!address) throw new Error('missing EVM address');
    const { container } = renderShell({ ...makeVault(), manager }, tonApi(), {
      evmApi: evmApi(evmPortfolio(address)),
    });

    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$3,002.25');
    });
    expect(screen.getByTestId('asset-TON')).toHaveTextContent('1.500 GRAM');
    expect(screen.getByTestId('asset-ETH-ETH')).toHaveTextContent('1.000 ETH');
    expect(screen.getByTestId('asset-ETH-ETH')).toHaveTextContent('$2,000.00');
    expect(screen.getByTestId('asset-ETH-ETH')).toHaveTextContent('Ethereum');
    expect(screen.getByTestId('asset-ETH-BASE')).toHaveTextContent('Base');
    // Zero-balance tokens are not listed in Available Funds.
    expect(screen.queryByTestId('asset-USDC-ETH')).toBeNull();
    expect(screen.getByTestId('asset-ETH-BASE')).toHaveTextContent('0.500 ETH');

    const rows = [...container.querySelectorAll('[data-testid^="asset-"]')].map((node) =>
      node.getAttribute('data-testid'),
    );
    expect(rows[0]).toBe('asset-TON');
    expect(rows.indexOf('asset-ETH-ETH')).toBeLessThan(rows.indexOf('asset-ETH-BASE'));
  });

  it('hides EVM for a ton-native-only wallet and explains why in Settings', async () => {
    const manager = await unlockedManager('ton-native-only');
    const getPortfolio = vi.fn();
    renderShell({ ...makeVault(), manager }, tonApi(), {
      tab: 'settings',
      evmApi: {
        getPortfolio,
        getActivity: () => Promise.resolve([]),
        estimateFee: () => Promise.reject(new Error('not used')),
        broadcast: () => Promise.reject(new Error('not used')),
      },
    });
    expect(await screen.findByTestId('multichain-note')).toHaveTextContent(
      'EVM networks (Ethereum, Base, Arbitrum, BNB Smart Chain, Polygon) require a standard BIP-39 wallet.',
    );
    expect(getPortfolio).not.toHaveBeenCalled();
  });

  it('offers the shared 0x… address on the Receive screen', async () => {
    const user = userEvent.setup();
    const manager = await unlockedManager();
    const address = manager.getSession()?.getPublicInfo(0)?.evm?.address;
    if (!address) throw new Error('missing EVM address');
    renderShell({ ...makeVault(), manager }, tonApi(), {
      evmApi: evmApi(evmPortfolio(address)),
    });
    await waitFor(() => {
      expect(screen.getByTestId('hero-balance')).toHaveTextContent('$3,002.25');
    });
    await user.click(screen.getByRole('button', { name: 'Deposit' }));
    expect(screen.getByTestId('address-TON')).toHaveTextContent(/^0Q/);
    await user.click(screen.getByTestId('receive-tab-evm'));
    expect(screen.getByTestId('address-EVM')).toHaveTextContent(address);
    expect(screen.getByText(/same 0x… address works on Ethereum, Base, Arbitrum/)).toBeVisible();
  });
});

describe('EVM Send', () => {
  it('signs locally and broadcasts the exact EIP-1559 payload', async () => {
    const user = userEvent.setup();
    const manager = await unlockedManager();
    const info = manager.getSession()?.getPublicInfo(0);
    if (!info?.evm) throw new Error('missing EVM account');
    const fee: EvmFeeEstimate = {
      network: 'ethereum',
      chainId: 1,
      nonce: 4,
      gasLimit: '21000',
      maxFeePerGas: '3000000000',
      maxPriorityFeePerGas: '1000000000',
      estimatedFeeRaw: '63000000000000',
      nativeSymbol: 'ETH',
      usdValue: 0.126,
    };
    const broadcast = vi.fn(() =>
      Promise.resolve({
        txHash: `0x${'ab'.repeat(32)}`,
        explorerUrl: `https://etherscan.io/tx/0x${'ab'.repeat(32)}`,
      }),
    );
    const api: EvmApi = {
      getPortfolio: () => Promise.reject(new Error('not used')),
      getActivity: () => Promise.resolve([]),
      estimateFee: () => Promise.resolve(fee),
      broadcast,
    };
    const onSubmitted = vi.fn();
    renderWithProviders(
      <EvmSendScreen
        manager={manager}
        info={info}
        assets={[ethAsset()]}
        api={api}
        onBack={() => {}}
        onSubmitted={onSubmitted}
      />,
    );

    await user.type(screen.getByLabelText('Recipient'), RECIPIENT);
    await user.type(screen.getByTestId('evm-send-amount'), '0.25');
    await user.click(screen.getByRole('button', { name: 'Review' }));

    expect(await screen.findByRole('heading', { name: 'Review' })).toBeInTheDocument();
    expect(screen.getByText(/0\.25 ETH/)).toBeInTheDocument();
    expect(screen.getByText('Ethereum')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Confirm & Send' }));
    expect(await screen.findByRole('heading', { name: 'Submitted' })).toBeInTheDocument();
    expect(broadcast).toHaveBeenCalledTimes(1);
    const [network, raw] = broadcast.mock.calls[0] as unknown as [string, string];
    expect(network).toBe('ethereum');
    expect(raw.startsWith('0x02')).toBe(true);
    // The shell builds the optimistic pending row from these details.
    expect(onSubmitted).toHaveBeenCalledWith(`0x${'ab'.repeat(32)}`, 'ethereum', {
      symbol: 'ETH',
      decimals: 18,
      amountRaw: '250000000000000000',
      recipient: RECIPIENT,
    });
  });

  it('Max subtracts the estimated gas fee so the amount passes validation', async () => {
    const user = userEvent.setup();
    const manager = await unlockedManager();
    const info = manager.getSession()?.getPublicInfo(0);
    if (!info?.evm) throw new Error('missing EVM account');
    const fee: EvmFeeEstimate = {
      network: 'ethereum',
      chainId: 1,
      nonce: 4,
      gasLimit: '21000',
      maxFeePerGas: '3000000000',
      maxPriorityFeePerGas: '1000000000',
      estimatedFeeRaw: '63000000000000',
      nativeSymbol: 'ETH',
      usdValue: 0.126,
    };
    const estimateFee = vi.fn(() => Promise.resolve(fee));
    renderWithProviders(
      <EvmSendScreen
        manager={manager}
        info={info}
        assets={[ethAsset()]}
        api={{
          getPortfolio: () => Promise.reject(new Error('not used')),
          getActivity: () => Promise.resolve([]),
          estimateFee,
          broadcast: () => Promise.reject(new Error('not used')),
        }}
        onBack={() => {}}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Max' }));
    await waitFor(() => {
      // 1 ETH - 0.000063 ETH fee
      expect(screen.getByTestId<HTMLInputElement>('evm-send-amount').value).toBe('0.999937');
    });
    expect(estimateFee).toHaveBeenCalledTimes(1);
  });

  it('rejects an invalid recipient without calling the estimator', async () => {
    const user = userEvent.setup();
    const manager = await unlockedManager();
    const info = manager.getSession()?.getPublicInfo(0);
    if (!info?.evm) throw new Error('missing EVM account');
    const estimateFee = vi.fn();
    renderWithProviders(
      <EvmSendScreen
        manager={manager}
        info={info}
        assets={[ethAsset()]}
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
    await user.type(screen.getByTestId('evm-send-amount'), '1');
    await user.click(screen.getByRole('button', { name: 'Review' }));
    expect(await screen.findByText('Enter a valid 0x… address')).toBeInTheDocument();
    expect(estimateFee).not.toHaveBeenCalled();
  });
});

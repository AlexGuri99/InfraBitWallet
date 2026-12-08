/**
 * Cross-chain Trade: quote review, order creation + source-chain transfer, and TON ↔ TON
 * automatic routing to STON.fi.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InMemoryStorage, VaultManager } from '@onezerowallet/crypto-vault';
import { decodeSignedTransfer, normalizeTonAddress } from '@onezerowallet/chain-ton';
import type { EvmFeeEstimate } from '@onezerowallet/chain-evm';
import type { PublicAccountInfo } from '@onezerowallet/crypto-vault';
import { CrossSwapApiError, type CrossSwapApi } from '../swap/api';
import type { SwapAssetOption } from '../swap/assets';
import type { EvmApi } from '../evm/api';
import type { TonReadApi, TonStakeApi, TonSwapApi, TonWriteApi } from '../ton/api';
import { CrossChainTradeScreen, NO_QUOTE_COPY } from '../ui/crosschain-trade';
import { badgeFor } from '../ui/trade-router';
import { renderWithProviders } from './ui-helpers';
import { MNEMONIC_12_HARDHAT, PASS } from './fixtures';

const FAST = { argon2TimeCost: 2, argon2MemoryCost: 19456, argon2Parallelism: 1 };

async function unlocked(): Promise<VaultManager> {
  const manager = new VaultManager({ sealStorage: new InMemoryStorage(), config: FAST });
  const imported = await manager.importWallet(MNEMONIC_12_HARDHAT, PASS, {
    accountType: 'bip39-multichain',
  });
  expect(imported.ok).toBe(true);
  expect((await manager.unlock(PASS)).success).toBe(true);
  return manager;
}

function tonApi(): TonReadApi & TonWriteApi & TonSwapApi & TonStakeApi {
  return {
    getPortfolio: () => Promise.reject(new Error('not used')),
    getActivity: () => Promise.resolve([]),
    getWalletState: () => Promise.reject(new Error('not used')),
    emulate: () => Promise.reject(new Error('not used')),
    broadcast: () => Promise.reject(new Error('not used')),
    getSwapAssets: () => Promise.reject(new Error('not used')),
    getSwapQuote: () => Promise.reject(new Error('not used')),
    getStakingInfo: () => Promise.reject(new Error('not used')),
  };
}

const EVM_FEE: EvmFeeEstimate = {
  network: 'base',
  chainId: 8453,
  nonce: 4,
  gasLimit: '21000',
  maxFeePerGas: '3000000000',
  maxPriorityFeePerGas: '1000000000',
  estimatedFeeRaw: '63000000000000',
  nativeSymbol: 'ETH',
  usdValue: 0.126,
};

function assets(info: PublicAccountInfo): SwapAssetOption[] {
  return [
    {
      swapId: 'evm:base:native',
      key: 'evm:base:native',
      chain: 'base',
      symbol: 'ETH',
      decimals: 18,
      balanceRaw: '1000000000000000000',
      usdValue: 2000,
      assetId: 'native',
      evmNetwork: 'base',
      address: info.evm?.address ?? '',
      crossChain: true,
    },
    {
      swapId: 'xrp:native',
      key: 'xrp:native',
      chain: 'xrp',
      symbol: 'XRP',
      decimals: 6,
      balanceRaw: '10000000',
      usdValue: 20,
      assetId: 'native',
      address: info.xrp?.address ?? '',
      crossChain: true,
    },
    {
      swapId: 'ton:native',
      key: 'ton:native',
      chain: 'ton',
      symbol: 'TON',
      decimals: 9,
      balanceRaw: '5000000000',
      usdValue: 10,
      assetId: 'native',
      address: info.ton.addressNonBounceable,
      crossChain: true,
    },
    {
      swapId: 'ton:usdt',
      key: 'ton:usdt',
      chain: 'ton',
      symbol: 'USDT',
      decimals: 6,
      balanceRaw: '1000000',
      usdValue: 1,
      assetId: '-1:usdt',
      address: info.ton.addressNonBounceable,
      crossChain: false,
    },
  ];
}

describe('CrossChainTradeScreen', () => {
  it('quotes, creates an order and sends the source transfer', async () => {
    const user = userEvent.setup();
    const manager = await unlocked();
    const info = manager.getSession()?.getPublicInfo(0);
    if (!info) throw new Error('missing info');
    const quote = vi.fn(() =>
      Promise.resolve({
        provider: 'changenow' as const,
        fromAsset: { id: 'evm:base:native', symbol: 'ETH', decimals: 18 },
        toAsset: { id: 'xrp:native', symbol: 'XRP', decimals: 6 },
        fromAmountRaw: '1000000000000000',
        toAmountRaw: '5000000',
        toAmount: '5',
        minAmountRaw: '100000000000',
        rate: 5000,
        estimatedTimeSeconds: 600,
        networkFeeRaw: '0',
        updatedAt: 1,
      }),
    );
    const create = vi.fn(() =>
      Promise.resolve({
        provider: 'changenow' as const,
        id: 'order-1',
        fromAsset: { id: 'evm:base:native', symbol: 'ETH', decimals: 18 },
        toAsset: { id: 'xrp:native', symbol: 'XRP', decimals: 6 },
        fromAmountRaw: '1000000000000000',
        payinAddress: info.evm?.address ?? '',
        payinExtraId: null,
        payoutAddress: info.xrp?.address ?? '',
        status: 'new',
        createdAt: 1,
      }),
    );
    const broadcast = vi.fn(() =>
      Promise.resolve({ txHash: `0x${'ab'.repeat(32)}`, explorerUrl: '' }),
    );
    const evmApi: EvmApi = {
      getPortfolio: () => Promise.reject(new Error('not used')),
      getActivity: () => Promise.resolve([]),
      estimateFee: () => Promise.resolve(EVM_FEE),
      broadcast,
    };
    const swapApi: CrossSwapApi = { quote, create };
    renderWithProviders(
      <CrossChainTradeScreen
        manager={manager}
        info={info}
        network="testnet"
        assets={assets(info)}
        tonApi={tonApi()}
        evmApi={evmApi}
        solApi={{
          getPortfolio: () => Promise.reject(new Error('no')),
          getActivity: () => Promise.resolve([]),
          estimateFee: () => Promise.reject(new Error('no')),
          broadcast: () => Promise.reject(new Error('no')),
        }}
        btcApi={{
          getPortfolio: () => Promise.reject(new Error('no')),
          getActivity: () => Promise.resolve([]),
          estimateFee: () => Promise.reject(new Error('no')),
          broadcast: () => Promise.reject(new Error('no')),
        }}
        xrpApi={{
          getPortfolio: () => Promise.reject(new Error('no')),
          getActivity: () => Promise.resolve([]),
          estimateFee: () => Promise.reject(new Error('no')),
          broadcast: () => Promise.reject(new Error('no')),
        }}
        swapApi={swapApi}
        signingDisabled={false}
        onTonPair={() => {}}
        onBack={() => {}}
      />,
    );

    await user.selectOptions(screen.getByTestId('xc-from'), 'evm:base:native');
    await user.selectOptions(screen.getByTestId('xc-to'), 'xrp:native');
    await user.type(screen.getByTestId('xc-amount'), '0.001');
    await user.click(screen.getByRole('button', { name: 'Get quote' }));

    expect(await screen.findByRole('heading', { name: 'Review swap' })).toBeInTheDocument();
    expect(screen.getByText('ChangeNOW')).toBeInTheDocument();
    expect(screen.getByText('10 min')).toBeInTheDocument();
    expect(screen.getByText(/5 XRP/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Confirm swap' }));
    // The deposit address is only known after order creation, so it gets its own review step.
    expect(await screen.findByRole('heading', { name: 'Send deposit' })).toBeInTheDocument();
    expect(screen.getByTestId('payin-address')).toHaveTextContent(
      info.evm?.address ?? 'missing-evm-address',
    );
    expect(create).toHaveBeenCalledTimes(1);
    expect(broadcast).toHaveBeenCalledTimes(0);

    await user.click(screen.getByRole('button', { name: /^Send 0\.001 ETH$/ }));
    expect(await screen.findByText('Swap submitted')).toBeInTheDocument();
    expect(broadcast).toHaveBeenCalledTimes(1);
    const [orderArg] = create.mock.calls[0] as unknown as [{ payoutAddress: string }];
    expect(orderArg.payoutAddress).toBe(info.xrp?.address);
  });

  it('routes a TON ↔ TON pair to STON.fi instead of the provider', async () => {
    const user = userEvent.setup();
    const manager = await unlocked();
    const info = manager.getSession()?.getPublicInfo(0);
    if (!info) throw new Error('missing info');
    const onTonPair = vi.fn();
    const quote = vi.fn();
    renderWithProviders(
      <CrossChainTradeScreen
        manager={manager}
        info={info}
        network="testnet"
        assets={assets(info)}
        tonApi={tonApi()}
        evmApi={{
          getPortfolio: () => Promise.reject(new Error('no')),
          getActivity: () => Promise.resolve([]),
          estimateFee: () => Promise.reject(new Error('no')),
          broadcast: () => Promise.reject(new Error('no')),
        }}
        solApi={{
          getPortfolio: () => Promise.reject(new Error('no')),
          getActivity: () => Promise.resolve([]),
          estimateFee: () => Promise.reject(new Error('no')),
          broadcast: () => Promise.reject(new Error('no')),
        }}
        btcApi={{
          getPortfolio: () => Promise.reject(new Error('no')),
          getActivity: () => Promise.resolve([]),
          estimateFee: () => Promise.reject(new Error('no')),
          broadcast: () => Promise.reject(new Error('no')),
        }}
        xrpApi={{
          getPortfolio: () => Promise.reject(new Error('no')),
          getActivity: () => Promise.resolve([]),
          estimateFee: () => Promise.reject(new Error('no')),
          broadcast: () => Promise.reject(new Error('no')),
        }}
        swapApi={{ quote, create: () => Promise.reject(new Error('not used')) }}
        signingDisabled={false}
        initialFrom="ton:native"
        initialTo="ton:usdt"
        onTonPair={onTonPair}
        onBack={() => {}}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText(/TON ↔ TON swaps use the STON.fi/)).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: 'Open STON.fi route' }));
    expect(onTonPair).toHaveBeenCalledTimes(1);
    expect(quote).toHaveBeenCalledTimes(0);
  });
});

describe('cross-chain deposit safeguards', () => {
  it('refuses an order whose deposit amount differs from the reviewed quote', async () => {
    const user = userEvent.setup();
    const manager = await unlocked();
    const info = manager.getSession()?.getPublicInfo(0);
    if (!info) throw new Error('missing info');
    const noApi = {
      getPortfolio: () => Promise.reject(new Error('no')),
      getActivity: () => Promise.resolve([]),
      estimateFee: () => Promise.reject(new Error('no')),
      broadcast: () => Promise.reject(new Error('no')),
    };
    const quote = () =>
      Promise.resolve({
        provider: 'changenow' as const,
        fromAsset: { id: 'evm:base:native', symbol: 'ETH', decimals: 18 },
        toAsset: { id: 'xrp:native', symbol: 'XRP', decimals: 6 },
        fromAmountRaw: '1000000000000000',
        toAmountRaw: '5000000',
        toAmount: '5',
        minAmountRaw: '100000000000',
        rate: 5000,
        estimatedTimeSeconds: 600,
        networkFeeRaw: '0',
        updatedAt: 1,
      });
    const create = () =>
      Promise.resolve({
        provider: 'changenow' as const,
        id: 'order-x',
        fromAsset: { id: 'evm:base:native', symbol: 'ETH', decimals: 18 },
        toAsset: { id: 'xrp:native', symbol: 'XRP', decimals: 6 },
        // Provider changed the amount: must be refused before any transfer.
        fromAmountRaw: '999000000000000',
        payinAddress: info.evm?.address ?? '',
        payinExtraId: null,
        payoutAddress: info.xrp?.address ?? '',
        status: 'new',
        createdAt: 1,
      });
    const broadcast = vi.fn(() => Promise.reject(new Error('must not broadcast')));
    renderWithProviders(
      <CrossChainTradeScreen
        manager={manager}
        info={info}
        network="testnet"
        assets={assets(info)}
        tonApi={tonApi()}
        evmApi={{
          getPortfolio: () => Promise.reject(new Error('no')),
          getActivity: () => Promise.resolve([]),
          estimateFee: () => Promise.reject(new Error('no')),
          broadcast,
        }}
        solApi={noApi}
        btcApi={noApi}
        xrpApi={noApi}
        swapApi={{ quote, create }}
        signingDisabled={false}
        onTonPair={() => {}}
        onBack={() => {}}
      />,
    );
    await user.selectOptions(screen.getByTestId('xc-from'), 'evm:base:native');
    await user.selectOptions(screen.getByTestId('xc-to'), 'xrp:native');
    await user.type(screen.getByTestId('xc-amount'), '0.001');
    await user.click(screen.getByRole('button', { name: 'Get quote' }));
    await screen.findByRole('heading', { name: 'Review swap' });
    await user.click(screen.getByRole('button', { name: 'Confirm swap' }));
    expect(
      await screen.findByText(/The swap provider changed the deposit amount/),
    ).toBeInTheDocument();
    expect(broadcast).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: 'Send deposit' })).not.toBeInTheDocument();
  });
});

describe('cross-chain quote error copy', () => {
  async function renderWithQuoteError(error: Error): Promise<void> {
    const manager = await unlocked();
    const info = manager.getSession()?.getPublicInfo(0);
    if (!info) throw new Error('missing info');
    const noApi = {
      getPortfolio: () => Promise.reject(new Error('no')),
      getActivity: () => Promise.resolve([]),
      estimateFee: () => Promise.reject(new Error('no')),
      broadcast: () => Promise.reject(new Error('no')),
    };
    renderWithProviders(
      <CrossChainTradeScreen
        manager={manager}
        info={info}
        network="testnet"
        assets={assets(info)}
        tonApi={tonApi()}
        evmApi={noApi}
        solApi={noApi}
        btcApi={noApi}
        xrpApi={noApi}
        swapApi={{
          quote: () => Promise.reject(error),
          create: () => Promise.reject(new Error('not used')),
        }}
        signingDisabled={false}
        onTonPair={() => {}}
        onBack={() => {}}
      />,
    );
  }

  async function quote(): Promise<void> {
    const user = userEvent.setup();
    await user.type(screen.getByTestId('xc-amount'), '0.001');
    await user.click(screen.getByRole('button', { name: 'Get quote' }));
  }

  it('shows the minimum and a "Use min" chip that fills the amount', async () => {
    await renderWithQuoteError(
      new CrossSwapApiError('amount_too_small', 'amount_too_small', { minAmount: '0.002' }),
    );
    await quote();
    expect(await screen.findByText('Minimum swap amount is ~0.002 ETH.')).toBeInTheDocument();
    const useMin = screen.getByRole('button', { name: 'Use min' });
    await userEvent.setup().click(useMin);
    expect(screen.getByTestId<HTMLInputElement>('xc-amount').value).toBe('0.002');
    expect(screen.queryByRole('button', { name: 'Use min' })).not.toBeInTheDocument();
  });

  it('falls back to generic minimum copy without a chip when minAmount is absent', async () => {
    await renderWithQuoteError(new CrossSwapApiError('amount_too_small'));
    await quote();
    expect(await screen.findByText('Amount is below the cross-chain minimum.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use min' })).not.toBeInTheDocument();
  });

  it('never applies a provider minimum that is not a usable decimal', async () => {
    await renderWithQuoteError(
      new CrossSwapApiError('amount_too_small', 'amount_too_small', { minAmount: '1,5' }),
    );
    await quote();
    expect(await screen.findByText('Minimum swap amount is ~1,5 ETH.')).toBeInTheDocument();
    // The chip only appears for a positive decimal in the source asset's precision.
    expect(screen.queryByRole('button', { name: 'Use min' })).not.toBeInTheDocument();
  });

  it('gives actionable guidance when a pair has no quote and no exact minimum', async () => {
    await renderWithQuoteError(new CrossSwapApiError('pair_unavailable'));
    await quote();
    expect(await screen.findByText(NO_QUOTE_COPY)).toBeInTheDocument();
    expect(
      screen.queryByText('The swap provider has no quote right now. Try again.'),
    ).not.toBeInTheDocument();
  });

  it('uses the same actionable copy for a provider failure without a bound', async () => {
    await renderWithQuoteError(new CrossSwapApiError('swap_unavailable', 'provider_unavailable'));
    await quote();
    expect(await screen.findByText(NO_QUOTE_COPY)).toBeInTheDocument();
  });
});

describe('unified Trade badge policy', () => {
  const base: SwapAssetOption = {
    swapId: 'x',
    key: 'x',
    chain: 'ethereum',
    symbol: 'ETH',
    decimals: 18,
    balanceRaw: '1',
    usdValue: 1,
    assetId: 'native',
    crossChain: true,
    address: '0x',
  };
  it('omits the badge on L1 native coins (ETH on Ethereum, XRP) and keeps L2/token badges', () => {
    expect(badgeFor(base)).toBeUndefined();
    expect(badgeFor({ ...base, chain: 'xrp', assetId: 'native' })).toBeUndefined();
    expect(badgeFor({ ...base, chain: 'solana', assetId: 'native' })).toBeUndefined();
    expect(badgeFor({ ...base, chain: 'base' })).toBe('BASE');
    expect(badgeFor({ ...base, chain: 'arbitrum' })).toBe('ARB');
    expect(badgeFor({ ...base, assetId: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' })).toBe(
      'ETH',
    );
  });
});

describe('USD₮ · ton cross-chain deposit', () => {
  const USDT_MASTER = '0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe';
  const JETTON_WALLET = '0:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';
  const BSC_USDT = 'evm:bsc:0x55d398326f99059ff775485246999027b3197955';

  it('signs a TIP-3 jetton transfer to the provider deposit address', async () => {
    const user = userEvent.setup();
    const manager = await unlocked();
    const info = manager.getSession()?.getPublicInfo(0);
    if (!info) throw new Error('missing info');
    const payin = info.ton.addressBounceable;
    const broadcast = vi.fn(() => Promise.resolve({ messageHash: { hex: 'ab', base64: 'YWI=' } }));
    const tonApiMock = {
      ...tonApi(),
      getWalletState: () =>
        Promise.resolve({
          address: info.ton.addressRaw,
          network: 'testnet' as const,
          status: 'active' as const,
          seqno: 5,
          balanceRaw: '1000000000',
          source: 'toncenter' as const,
        }),
      getPortfolio: () =>
        Promise.resolve({
          address: info.ton.addressRaw,
          network: 'testnet' as const,
          status: 'active' as const,
          balanceRaw: '1000000000',
          balance: '1',
          priceUsd: null,
          change24h: null,
          totalUsd: null,
          updatedAt: 0,
          source: 'toncenter' as const,
          assets: [
            {
              id: USDT_MASTER,
              symbol: 'USD₮',
              name: 'Tether USD',
              decimals: 6,
              standard: 'jetton' as const,
              balanceRaw: '1000000',
              balance: '1',
              usdValue: 1,
              jettonWalletAddress: JETTON_WALLET,
            },
          ],
        }),
      broadcast,
    };
    const quote = vi.fn(() =>
      Promise.resolve({
        provider: 'changenow' as const,
        fromAsset: { id: 'ton:usdt', symbol: 'USDT', decimals: 6 },
        toAsset: { id: BSC_USDT, symbol: 'USDT', decimals: 18 },
        fromAmountRaw: '1000000',
        toAmountRaw: '990000000000000000',
        toAmount: '0.99',
        minAmountRaw: '1000000',
        rate: 0.99,
        estimatedTimeSeconds: 600,
        networkFeeRaw: '0',
        updatedAt: 1,
      }),
    );
    const create = vi.fn(() =>
      Promise.resolve({
        provider: 'changenow' as const,
        id: 'order-ton',
        fromAsset: { id: 'ton:usdt', symbol: 'USDT', decimals: 6 },
        toAsset: { id: BSC_USDT, symbol: 'USDT', decimals: 18 },
        fromAmountRaw: '1000000',
        payinAddress: payin,
        payinExtraId: null,
        payoutAddress: '0x55d398326f99059ff775485246999027b3197955',
        status: 'new',
        createdAt: 1,
      }),
    );
    const swapAssets: SwapAssetOption[] = [
      {
        swapId: 'ton:usdt',
        key: 'ton:usdt',
        chain: 'ton',
        symbol: 'USD₮',
        decimals: 6,
        balanceRaw: '1000000',
        usdValue: 1,
        assetId: USDT_MASTER,
        address: info.ton.addressNonBounceable,
        crossChain: true,
      },
      {
        swapId: BSC_USDT,
        key: BSC_USDT,
        chain: 'bsc',
        symbol: 'USDT',
        decimals: 18,
        balanceRaw: '0',
        usdValue: null,
        assetId: '0x55d398326f99059ff775485246999027b3197955',
        evmNetwork: 'bsc',
        address: info.evm?.address ?? '',
        crossChain: true,
      },
    ];
    renderWithProviders(
      <CrossChainTradeScreen
        manager={manager}
        info={info}
        network="testnet"
        assets={swapAssets}
        tonApi={tonApiMock}
        evmApi={{
          getPortfolio: () => Promise.reject(new Error('no')),
          getActivity: () => Promise.resolve([]),
          estimateFee: () => Promise.reject(new Error('no')),
          broadcast: () => Promise.reject(new Error('no')),
        }}
        solApi={{
          getPortfolio: () => Promise.reject(new Error('no')),
          getActivity: () => Promise.resolve([]),
          estimateFee: () => Promise.reject(new Error('no')),
          broadcast: () => Promise.reject(new Error('no')),
        }}
        btcApi={{
          getPortfolio: () => Promise.reject(new Error('no')),
          getActivity: () => Promise.resolve([]),
          estimateFee: () => Promise.reject(new Error('no')),
          broadcast: () => Promise.reject(new Error('no')),
        }}
        xrpApi={{
          getPortfolio: () => Promise.reject(new Error('no')),
          getActivity: () => Promise.resolve([]),
          estimateFee: () => Promise.reject(new Error('no')),
          broadcast: () => Promise.reject(new Error('no')),
        }}
        swapApi={{ quote, create }}
        signingDisabled={false}
        onTonPair={() => {}}
        onBack={() => {}}
      />,
    );

    await user.selectOptions(screen.getByTestId('xc-from'), 'ton:usdt');
    await user.selectOptions(screen.getByTestId('xc-to'), BSC_USDT);
    await user.type(screen.getByTestId('xc-amount'), '1');
    await user.click(screen.getByRole('button', { name: 'Get quote' }));
    expect(await screen.findByRole('heading', { name: 'Review swap' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm swap' }));
    expect(await screen.findByRole('heading', { name: 'Send deposit' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Send 1 USD₮$/ }));

    expect(await screen.findByText('Swap submitted')).toBeInTheDocument();
    expect(broadcast).toHaveBeenCalledTimes(1);
    const boc = (broadcast.mock.calls[0] as unknown as [string])[0];
    // A TEP-74 (0xf8a7ea5) jetton transfer to the provider's TON deposit address — not a plain
    // TON transfer, which would deposit zero USDT and strand the order.
    const decoded = decodeSignedTransfer(boc);
    expect(decoded.asset.type).toBe('jetton');
    expect(decoded.asset.jettonWallet).toBe(JETTON_WALLET);
    // The decoded recipient is the raw form of the provider's bounceable deposit address.
    expect(decoded.recipient).toBe(normalizeTonAddress(info.ton.addressBounceable));
    expect(decoded.amountRaw).toBe('1000000');
  });
});

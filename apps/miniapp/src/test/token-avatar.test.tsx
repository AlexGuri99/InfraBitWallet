/**
 * TokenAvatar: native L1 coins omit the cutout badge; tokens and L2 native ETH render the 16px
 * chain badge with the 2px surface ring. Asset view models decide when a badge is shown.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { TonAssetBalance } from '@onezerowallet/chain-ton';
import type { EvmAssetBalance } from '@onezerowallet/chain-evm';
import type { SolAssetBalance } from '@onezerowallet/chain-sol';
import { TokenAvatar } from '../components/TokenAvatar';
import { btcAssetView, evmAssetView, solAssetView, tonAssetView, xrpAssetView } from '../ui/asset';

const TON: TonAssetBalance = {
  id: 'ton',
  symbol: 'TON',
  name: 'Toncoin',
  decimals: 9,
  standard: 'native',
  balanceRaw: '1',
  balance: '0.000000001',
  usdValue: null,
};
const TON_USDT: TonAssetBalance = {
  id: '-1:usdt',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 6,
  standard: 'jetton',
  balanceRaw: '1',
  balance: '0.000001',
  usdValue: null,
};
const EVM_ETH: EvmAssetBalance = {
  network: 'ethereum',
  assetId: 'native',
  symbol: 'ETH',
  name: 'Ether',
  decimals: 18,
  standard: 'native',
  balanceRaw: '1',
  balance: '0.000000000000000001',
  priceUsd: 2000,
  usdValue: 0,
  pinned: true,
};
const EVM_BASE_ETH: EvmAssetBalance = { ...EVM_ETH, network: 'base' };
const EVM_USDC: EvmAssetBalance = {
  network: 'ethereum',
  assetId: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 6,
  standard: 'token',
  balanceRaw: '1',
  balance: '0.000001',
  priceUsd: 1,
  usdValue: 0,
  pinned: true,
};
const SOL: SolAssetBalance = {
  assetId: 'native',
  symbol: 'SOL',
  name: 'Solana',
  decimals: 9,
  standard: 'native',
  balanceRaw: '1',
  balance: '0.000000001',
  priceUsd: 20,
  usdValue: 0,
  pinned: true,
};

describe('TokenAvatar chain badge', () => {
  it('omits the badge on L1 native coins', () => {
    render(<TokenAvatar symbol="BTC" />);
    expect(screen.queryByTestId('chain-badge-BTC')).toBeNull();
  });

  it('renders the 16px cutout badge for tokens and L2 assets', () => {
    render(<TokenAvatar symbol="USDC" chainBadge="BASE" chainLabel="Base" />);
    const badge = screen.getByTestId('chain-badge-BASE');
    expect(badge).toHaveAttribute('aria-label', 'Base');
    expect(badge).toHaveStyle({ width: '16px', height: '16px' });
    expect(badge.style.borderWidth).toBe('2px');
    expect(badge.style.borderStyle).toBe('solid');
  });
});

describe('asset view badge policy', () => {
  it('shows badges for TON jettons and EVM tokens only', () => {
    expect(tonAssetView(TON, 0).showChainBadge).toBe(false);
    expect(tonAssetView(TON_USDT, 1).showChainBadge).toBe(true);
    expect(evmAssetView(EVM_ETH).showChainBadge).toBe(false);
    expect(evmAssetView(EVM_USDC).showChainBadge).toBe(true);
    expect(solAssetView(SOL).showChainBadge).toBe(false);
  });

  it('shows badges for L2 native ETH but not for BTC/XRP natives', () => {
    expect(evmAssetView(EVM_BASE_ETH).showChainBadge).toBe(true);
    expect(
      btcAssetView({
        address: 'bc1q',
        balanceRaw: '0',
        balance: '0',
        priceUsd: null,
        usdValue: null,
        totalUsd: 0,
        updatedAt: 0,
      }).showChainBadge,
    ).toBe(false);
    expect(xrpAddressView().showChainBadge).toBe(false);
  });
});

function xrpAddressView() {
  return xrpAssetView({
    address: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
    balanceRaw: '0',
    balance: '0',
    priceUsd: null,
    usdValue: null,
    totalUsd: 0,
    activated: true,
    updatedAt: 0,
  });
}

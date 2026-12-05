/**
 * View models and display helpers shared by the wallet screens.
 *
 * Values come straight from the same-origin read proxy; nothing here invents a price. Static
 * TRON/EVM rows render an em dash until the multichain read layer exists.
 */
import type { ChainActivityItem, ChainId } from '@onezerowallet/core';
import type { TonAssetBalance } from '@onezerowallet/chain-ton';
import { getEvmNetwork, type EvmAssetBalance, type EvmNetworkId } from '@onezerowallet/chain-evm';
import type { SolAssetBalance } from '@onezerowallet/chain-sol';
import type { BtcPortfolio } from '@onezerowallet/chain-btc';
import type { XrpPortfolio } from '@onezerowallet/chain-xrp';
import type { TronPortfolioApi } from '../tron/api';

export interface AssetView {
  key: string;
  /** Stable id used for selection ('ton', jetton master, 'native', token address). */
  id: string;
  symbol: string;
  name: string;
  decimals: number;
  standard: 'native' | 'jetton' | 'tron' | 'evm' | 'sol' | 'btc' | 'xrp';
  balanceRaw: string;
  balance: string;
  usdValue: number | null;
  jettonWalletAddress?: string | undefined;
  /** ChainId-tagged so unified portfolio lists can merge chains without a refactor. */
  chain: ChainId;
  /** EVM only: which network this asset lives on. */
  network?: EvmNetworkId | undefined;
  /** EVM only: true for the native coin (ETH/BNB/POL). */
  evmNative?: boolean | undefined;
  /** Solana only: true for native SOL. */
  solNative?: boolean | undefined;
  /** Ticker for the cutout chain badge (ETH, BASE, ARB, BNB, POL, SOL, BTC, XRP, TON). */
  chainBadge?: string | undefined;
  /** False on L1 native coins (badge would duplicate the token itself). */
  showChainBadge?: boolean | undefined;
  badge: string;
  /** False for chains whose balances are not wired yet. */
  live: boolean;
  /** Token trust shown in the Home list; native is always verified. */
  trust: 'verified' | 'unverified' | 'scam';
  testId: string;
}

/** Native coin display rebrand: the network stays TON, the coin is Gram (GRAM). */
export function displaySymbol(symbol: string): string {
  return symbol.trim().toUpperCase() === 'TON' ? 'GRAM' : symbol;
}

/**
 * Home-only amount formatting: exactly three decimals, with `<0.001` for non-zero dust so it
 * never renders as `0.000`. Detail views keep the full on-chain precision.
 */
export function formatHomeAmount(value: string): string {
  const numeric = Number.parseFloat(value);
  if (!Number.isFinite(numeric)) return value;
  if (numeric !== 0 && Math.abs(numeric) < 0.001) return '<0.001';
  return numeric.toFixed(3);
}

export function displayName(name: string, symbol: string): string {
  if (symbol.trim().toUpperCase() !== 'TON') return name;
  return name === 'Toncoin' || name.toUpperCase() === 'TON' ? 'Gram' : name;
}

export function tonAssetView(asset: TonAssetBalance, index: number): AssetView {
  const native = asset.standard === 'native';
  const unknownJetton =
    asset.symbol.trim().toUpperCase() === 'JETTON' || asset.name === 'Unknown jetton';
  const trust: AssetView['trust'] = native
    ? 'verified'
    : asset.isScam === true
      ? 'scam'
      : unknownJetton
        ? 'unverified'
        : 'verified';
  return {
    key: `${asset.id}-${String(index)}`,
    id: asset.id,
    symbol: displaySymbol(asset.symbol),
    name: displayName(asset.name, asset.symbol),
    decimals: asset.decimals,
    standard: asset.standard,
    balanceRaw: asset.balanceRaw,
    balance: asset.balance,
    usdValue: asset.usdValue,
    jettonWalletAddress: asset.jettonWalletAddress,
    chain: 'ton',
    chainBadge: 'TON',
    showChainBadge: !native,
    badge: native ? 'TON' : 'TON · Jetton',
    live: true,
    trust,
    testId: native
      ? 'asset-TON'
      : `asset-${asset.symbol.toUpperCase()}${
          asset.symbol.toUpperCase() === 'USDT' ? '' : `-${String(index)}`
        }`,
  };
}

/**
 * EVM asset → view model. The badge is the network badge (ETH, BASE, ARB, BNB, POL), so the same
 * token symbol on two networks is unambiguous. Only curated allowlist assets reach this point.
 */
export function evmAssetView(asset: EvmAssetBalance): AssetView {
  const network = getEvmNetwork(asset.network);
  return {
    key: `${asset.network}:${asset.assetId}`,
    id: asset.assetId,
    symbol: asset.symbol,
    name: asset.name,
    decimals: asset.decimals,
    standard: 'evm',
    balanceRaw: asset.balanceRaw,
    balance: asset.balance,
    usdValue: asset.usdValue,
    chain: 'evm',
    network: asset.network,
    evmNative: asset.standard === 'native',
    chainBadge: network.badge,
    showChainBadge:
      asset.standard === 'token' || network.id === 'base' || network.id === 'arbitrum',
    badge: network.badge,
    live: true,
    trust: 'verified',
    testId: `asset-${asset.symbol.toUpperCase()}-${network.badge}`,
  };
}

/** True when a portfolio row should appear: non-zero balance or a pinned receive target. */
export function shouldShowEvmAsset(asset: EvmAssetBalance): boolean {
  try {
    return asset.pinned || BigInt(asset.balanceRaw) > 0n;
  } catch {
    return asset.pinned;
  }
}

/** Solana asset → view model. Every row carries the SOL network badge. */
export function solAssetView(asset: SolAssetBalance): AssetView {
  return {
    key: `sol:${asset.assetId}`,
    id: asset.assetId,
    symbol: asset.symbol,
    name: asset.name,
    decimals: asset.decimals,
    standard: 'sol',
    balanceRaw: asset.balanceRaw,
    balance: asset.balance,
    usdValue: asset.usdValue,
    chain: 'sol',
    solNative: asset.standard === 'native',
    chainBadge: 'SOL',
    showChainBadge: asset.standard === 'token',
    badge: 'SOL',
    live: true,
    trust: 'verified',
    testId: `asset-${asset.symbol.toUpperCase()}-SOL`,
  };
}

/** Bitcoin portfolio → a single native row (no chain badge: BTC already is the token). */
export function btcAssetView(portfolio: BtcPortfolio): AssetView {
  return {
    key: 'btc:native',
    id: 'native',
    symbol: 'BTC',
    name: 'Bitcoin',
    decimals: 8,
    standard: 'btc',
    balanceRaw: portfolio.balanceRaw,
    balance: portfolio.balance,
    usdValue: portfolio.usdValue,
    chain: 'btc',
    chainBadge: 'BTC',
    showChainBadge: false,
    badge: 'BTC',
    live: true,
    trust: 'verified',
    testId: 'asset-BTC-BTC',
  };
}

/** XRP portfolio → a single native row. */
export function xrpAssetView(portfolio: XrpPortfolio): AssetView {
  return {
    key: 'xrp:native',
    id: 'native',
    symbol: 'XRP',
    name: 'XRP',
    decimals: 6,
    standard: 'xrp',
    balanceRaw: portfolio.balanceRaw,
    balance: portfolio.balance,
    usdValue: portfolio.usdValue,
    chain: 'xrp',
    chainBadge: 'XRP',
    showChainBadge: false,
    badge: 'XRP',
    live: true,
    trust: 'verified',
    testId: 'asset-XRP-XRP',
  };
}

/**
 * TRON portfolio → rows. `TRX` is the L1 native coin (no cutout badge); `USDT` is a TRC-20 token
 * and keeps the 16px TRON cutout badge.
 */
export function tronAssetView(portfolio: TronPortfolioApi): AssetView[] {
  return portfolio.assets.map((asset) => {
    const native = asset.standard === 'native';
    return {
      key: `tron:${asset.assetId}`,
      id: asset.assetId,
      symbol: asset.symbol,
      name: asset.name,
      decimals: asset.decimals,
      standard: native ? 'native' : 'tron',
      balanceRaw: asset.balanceRaw,
      balance: asset.balance,
      usdValue: asset.usdValue,
      chain: 'tron',
      chainBadge: 'TRON',
      showChainBadge: !native,
      badge: 'TRON',
      live: true,
      trust: 'verified',
      testId: `asset-${asset.symbol.toUpperCase()}-TRON`,
    } satisfies AssetView;
  });
}

/** Human chain name for the Home network badge. */
/**
 * Title Case network label for the Available Funds pill (DESIGN.md §5.2). Deliberately NOT the
 * uppercase ticker: each pill carries its own brand tint, so the label reads as a network name.
 */
export type NetworkPillKey =
  | 'ton'
  | 'ethereum'
  | 'base'
  | 'arbitrum'
  | 'bnb'
  | 'polygon'
  | 'solana'
  | 'bitcoin'
  | 'xrp'
  | 'tron';

export function assetNetworkTitle(asset: { chain: ChainId; network?: EvmNetworkId | undefined }): {
  key: NetworkPillKey;
  label: string;
} {
  if (asset.chain === 'ton') return { key: 'ton', label: 'Ton' };
  if (asset.chain === 'sol') return { key: 'solana', label: 'Solana' };
  if (asset.chain === 'btc') return { key: 'bitcoin', label: 'Bitcoin' };
  if (asset.chain === 'xrp') return { key: 'xrp', label: 'Xrp' };
  if (asset.chain === 'tron') return { key: 'tron', label: 'Tron' };
  switch (asset.network) {
    case 'base':
      return { key: 'base', label: 'Base' };
    case 'arbitrum':
      return { key: 'arbitrum', label: 'Arbitrum' };
    case 'bsc':
      return { key: 'bnb', label: 'Bnb' };
    case 'polygon':
      return { key: 'polygon', label: 'Polygon' };
    default:
      return { key: 'ethereum', label: 'Ethereum' };
  }
}

export function assetNetworkName(asset: {
  chain: ChainId;
  network?: EvmNetworkId | undefined;
}): string {
  return assetNetworkTitle(asset).label;
}

/** True when an asset has a strictly positive parsed balance. */
export function hasPositiveBalance(asset: AssetView): boolean {
  if (/^\d+$/.test(asset.balanceRaw)) {
    try {
      return BigInt(asset.balanceRaw) > 0n;
    } catch {
      return false;
    }
  }
  const value = Number.parseFloat(asset.balance);
  return Number.isFinite(value) && value > 0;
}

export function shortAddress(value: string, head = 4, tail = 4): string {
  return value.length > head + tail + 1 ? `${value.slice(0, head)}…${value.slice(-tail)}` : value;
}

export function hashToHex(hash: string): string {
  try {
    return Array.from(atob(hash))
      .map((char) => char.charCodeAt(0).toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return hash;
  }
}

export function relativeTime(timestamp: number): string {
  const seconds = Math.max(0, Math.floor(Date.now() / 1000) - timestamp);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${String(minutes)}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${String(hours)}h ago`;
  return `${String(Math.floor(hours / 24))}d ago`;
}

export function clockTime(timestamp: number): string {
  return new Date(timestamp * 1000).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/**
 * Date-group header label. Local calendar days: today's group reads `Today`, yesterday's
 * `Yesterday`, and anything older keeps the month/day form (`November 23`).
 * `now` is injectable so tests do not depend on the wall clock.
 */
export function dateLabel(timestamp: number, now: Date = new Date()): string {
  const date = new Date(timestamp * 1000);
  if (sameLocalDay(date, now)) return 'Today';
  const yesterday = new Date(now.getTime());
  yesterday.setDate(yesterday.getDate() - 1);
  if (sameLocalDay(date, yesterday)) return 'Yesterday';
  return date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
  });
}

function sameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function fullTimestamp(timestamp: number): string {
  return new Date(timestamp * 1000).toLocaleString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export interface ActivityGroup {
  label: string;
  items: ChainActivityItem[];
}

/** Most-recent-first grouping with a centred date label. */
export function groupActivity(items: ChainActivityItem[], now: Date = new Date()): ActivityGroup[] {
  const groups: ActivityGroup[] = [];
  for (const item of items) {
    const label = dateLabel(item.timestamp, now);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

export type ActivityKind = 'in' | 'out' | 'swap' | 'bounce' | 'pending';

export function activityKind(item: ChainActivityItem): ActivityKind {
  if (item.isBounce === true) return 'bounce';
  if (item.status === 'pending') return 'pending';
  if (item.direction === 'in') return 'in';
  return 'out';
}

export function activityStatusLabel(item: ChainActivityItem): string {
  const kind = activityKind(item);
  if (kind === 'bounce') return 'Bounced';
  if (kind === 'pending') return 'Pending';
  if (kind === 'in') return 'Received';
  if (item.status === 'failed') return 'Failed';
  return 'Sent';
}

/** Splits a formatted amount into integer and fractional parts for the detail hero. */
export function splitAmount(value: string): { whole: string; fraction: string } {
  const clean = value.startsWith('-') ? value.slice(1) : value;
  const [whole = '0', fraction = ''] = clean.split('.');
  return { whole, fraction: fraction.length > 0 ? `.${fraction}` : '' };
}

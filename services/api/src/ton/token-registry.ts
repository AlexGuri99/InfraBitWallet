/**
 * Token metadata registry. Native TON is fixed here; jettons get their metadata from the
 * provider and fall back to a neutral, clearly-unknown label. The native symbol is always
 * "TON" — never "GRAM" (B3 finding, docs/UNVERIFIED.md #2).
 */
import type { TonAssetBalance } from '@onezerowallet/chain-ton';
import { formatDecimal } from '@onezerowallet/chain-ton';
import type { TonApiJettonMeta } from './tonapi.js';

export const NATIVE_TON = {
  id: 'ton',
  symbol: 'TON',
  name: 'Toncoin',
  decimals: 9,
  standard: 'native',
} as const;

export function nativeAsset(balanceRaw: string, priceUsd: number | null): TonAssetBalance {
  const balance = formatDecimal(balanceRaw, NATIVE_TON.decimals);
  const numeric = Number.parseFloat(balance);
  return {
    id: NATIVE_TON.id,
    symbol: NATIVE_TON.symbol,
    name: NATIVE_TON.name,
    decimals: NATIVE_TON.decimals,
    standard: NATIVE_TON.standard,
    balanceRaw,
    balance,
    usdValue: priceUsd === null || !Number.isFinite(numeric) ? null : numeric * priceUsd,
  };
}

export function jettonAsset(
  master: string,
  balanceRaw: string,
  meta: TonApiJettonMeta | null,
  jettonWalletAddress?: string,
  priceUsd: number | null = null,
): TonAssetBalance {
  const symbol = meta?.symbol ?? 'JETTON';
  const decimals = meta?.decimals ?? 9;
  const balance = formatDecimal(balanceRaw, decimals);
  const numeric = Number.parseFloat(balance);
  // A non-native jetton claiming the native coin's symbol is a spoof, never a price source.
  const spoofedNative =
    symbol.trim().toUpperCase() === 'TON' || symbol.trim().toUpperCase() === 'GRAM';
  return {
    id: master,
    symbol,
    name: meta?.name ?? 'Unknown jetton',
    decimals,
    standard: 'jetton',
    balanceRaw,
    balance,
    // Price comes from STON.fi's dex_price_usd when available; never guess "$1" for USDT.
    usdValue: priceUsd === null || !Number.isFinite(numeric) ? null : numeric * priceUsd,
    isScam: (meta?.isScam ?? false) || spoofedNative,
    jettonWalletAddress,
  };
}

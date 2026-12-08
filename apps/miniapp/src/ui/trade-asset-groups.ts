/**
 * Trade picker ordering: one group per canonical coin, ranked by market volume, TON first because
 * this is a TON-native wallet. Kept pure so the grouped/ranked order is unit-testable.
 *
 * Coins are identified with `normalizeTokenSymbol`, so `USD₮ · ton` and `USDT · bsc` land in the
 * same USDT group instead of two look-alike rows in two places. A coin that is not in the ranked
 * list is never dropped: it is appended alphabetically after the ranked groups.
 */
import { normalizeTokenSymbol } from '@onezerowallet/chain-ton';
import type { SwapAssetOption, SwapChainKey } from '../swap/assets';

/** Market-volume rank, with the TON ecosystem first for wallet relevance. */
export const TRADE_COIN_RANK: readonly string[] = Object.freeze([
  'TON',
  'USDT',
  'BTC',
  'USDC',
  'ETH',
  'SOL',
  'XRP',
  'BNB',
  'TRX',
  'POL',
]);

/** Chain order inside a coin group: the home chain first, then the deepest-liquidity venues. */
export const TRADE_CHAIN_RANK: readonly SwapChainKey[] = Object.freeze([
  'ton',
  'tron',
  'ethereum',
  'bsc',
  'solana',
  'base',
  'arbitrum',
  'polygon',
  'bitcoin',
  'xrp',
]);

export interface TradeAssetGroup {
  /** Canonical coin key, e.g. `USDT` (also the group header label). */
  coin: string;
  assets: SwapAssetOption[];
}

function rankOf(list: readonly string[], value: string): number {
  const index = list.indexOf(value);
  return index === -1 ? list.length : index;
}

/** Group by canonical coin and order groups by market rank, assets by chain rank. */
export function groupTradeAssets(assets: SwapAssetOption[]): TradeAssetGroup[] {
  const groups = new Map<string, SwapAssetOption[]>();
  for (const asset of assets) {
    const coin = normalizeTokenSymbol(asset.symbol);
    const bucket = groups.get(coin);
    if (bucket) bucket.push(asset);
    else groups.set(coin, [asset]);
  }
  return [...groups.entries()]
    .map(([coin, bucket]) => ({
      coin,
      assets: [...bucket].sort(
        (a, b) =>
          rankOf(TRADE_CHAIN_RANK, a.chain) - rankOf(TRADE_CHAIN_RANK, b.chain) ||
          a.symbol.localeCompare(b.symbol),
      ),
    }))
    .sort(
      (a, b) =>
        rankOf(TRADE_COIN_RANK, a.coin) - rankOf(TRADE_COIN_RANK, b.coin) ||
        a.coin.localeCompare(b.coin),
    );
}

/** Flattened, ordered asset list (the select order); useful for keyboard navigation. */
export function orderedTradeAssets(assets: SwapAssetOption[]): SwapAssetOption[] {
  return groupTradeAssets(assets).flatMap((group) => group.assets);
}

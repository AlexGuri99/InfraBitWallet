/**
 * Trade pair defaults, kept pure so the "never TON → TON / GRAM → GRAM" rule is unit-testable.
 *
 * STON.fi labels the native coin GRAM and Tether USD₮, so the default "You Buy" asset is chosen
 * by canonical contract address first and by symbol second, never by provider display order.
 */
import { normalizeTokenSymbol, tonAddressEquals } from '@onezerowallet/chain-ton';
import type { SwapAssetPayload } from '../ton/api';

/** Tether's canonical mainnet jetton master. */
export const MAINNET_USDT_ADDRESS = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';

const isUsdtSymbol = (symbol: string): boolean => normalizeTokenSymbol(symbol) === 'USDT';

export function isCanonicalUsdt(asset: SwapAssetPayload): boolean {
  return tonAddressEquals(asset.contractAddress, MAINNET_USDT_ADDRESS);
}

/**
 * Default "You Buy": canonical USDT by address, then by symbol (`USDT` / `USD₮`), then the first
 * jetton that is not the sell asset. Returns null when there is nothing swappable.
 */
export function pickDefaultAsk(
  assets: SwapAssetPayload[],
  offerId: string,
): SwapAssetPayload | null {
  const candidates = assets.filter((asset) => asset.kind === 'jetton' && asset.id !== offerId);
  return (
    candidates.find(isCanonicalUsdt) ??
    candidates.find((asset) => isUsdtSymbol(asset.symbol)) ??
    candidates[0] ??
    null
  );
}

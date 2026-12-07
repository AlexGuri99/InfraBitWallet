/**
 * Provider-neutral quote/order shapes used by the cross-chain provider cascade.
 *
 * Every adapter (ChangeNOW, SimpleSwap, Changelly) converts its own JSON into these shapes; the
 * orchestrator in `crosschain.ts` then maps them to the public API with the asset metadata attached.
 */
import type { FetchLike } from '../ton/http.js';
import type { SwapAssetConfig } from './assets.js';

export type CrossSwapProviderId = 'changenow' | 'simpleswap' | 'changelly';

/** Providers tried in this order for every direct quote/order. */
export const PROVIDER_ORDER: readonly CrossSwapProviderId[] = Object.freeze([
  'changenow',
  'simpleswap',
  'changelly',
]);

export interface ProviderCallOptions {
  fetchImpl?: FetchLike | undefined;
  signal?: AbortSignal | undefined;
  now?: (() => number) | undefined;
}

export interface ProviderQuoteInput {
  from: SwapAssetConfig;
  to: SwapAssetConfig;
  /** Source amount in smallest units (decimal string). */
  fromAmountRaw: string;
}

export interface ProviderQuote {
  provider: CrossSwapProviderId;
  /** Human-readable output amount. */
  toAmount: string;
  toAmountRaw: string;
  /** Provider minimum, in source smallest units. */
  minAmountRaw: string | null;
  /** Provider-reported network fee in source smallest units, when supplied. */
  networkFeeRaw: string | null;
  estimatedTimeSeconds: number | null;
}

export interface ProviderCreateInput extends ProviderQuoteInput {
  payoutAddress: string;
  refundAddress?: string | undefined;
}

export interface ProviderOrder {
  provider: CrossSwapProviderId;
  id: string;
  payinAddress: string;
  payinExtraId: string | null;
  status: string;
}

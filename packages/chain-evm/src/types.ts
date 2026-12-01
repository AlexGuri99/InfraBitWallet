/**
 * EVM read/write models shared by the API proxy and the Mini App.
 *
 * Amounts are decimal integer strings (smallest unit) so they survive JSON. USD values are
 * numbers only at the display boundary; null means "price unavailable", never zero.
 */
import type { ChainActivityItem } from '@onezerowallet/core';
import type { EvmNetworkId } from './networks.js';

export interface EvmAssetBalance {
  network: EvmNetworkId;
  /** 'native' or the lowercase token contract address. */
  assetId: string;
  symbol: string;
  name: string;
  decimals: number;
  standard: 'native' | 'token';
  /** Smallest-unit balance as a decimal integer string. */
  balanceRaw: string;
  /** Human-readable balance. */
  balance: string;
  /** Price used for `usdValue`, when known. */
  priceUsd: number | null;
  usdValue: number | null;
  /** Curated allowlist entry shown even at zero balance. */
  pinned: boolean;
}

export interface EvmNetworkPortfolio {
  network: EvmNetworkId;
  chainId: number;
  address: string;
  assets: EvmAssetBalance[];
  totalUsd: number | null;
  /** Epoch ms when this network's balances were read. */
  updatedAt: number;
}

export interface EvmPortfolio {
  address: string;
  networks: EvmNetworkPortfolio[];
  /** Networks whose RPC read failed; the rest of the portfolio is still usable. */
  failedNetworks: EvmNetworkId[];
  totalUsd: number | null;
  updatedAt: number;
}

/** Activity tagged with its network so multi-network lists can render a badge. */
export interface EvmActivityItem extends ChainActivityItem {
  network: EvmNetworkId;
}

export interface EvmRequestOptions {
  signal?: AbortSignal | undefined;
}

export interface EvmActivityOptions extends EvmRequestOptions {
  limit?: number | undefined;
}

export interface EvmFeeEstimate {
  network: EvmNetworkId;
  chainId: number;
  /** Pending nonce for the sender. */
  nonce: number;
  /** Decimal string of the bigint gas limit (with buffer). */
  gasLimit: string;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string;
  /** Worst-case network fee in native smallest units. */
  estimatedFeeRaw: string;
  nativeSymbol: string;
  usdValue: number | null;
}

export interface EvmFeeEstimateRequest {
  network: EvmNetworkId;
  from: string;
  to: string;
  /** 'native' or the token contract address. */
  assetId: string;
  /** Smallest-unit amount as a decimal integer string. */
  amountRaw: string;
}

export interface EvmBroadcastResult {
  txHash: string;
  explorerUrl: string;
}

/** Read provider the adapter delegates to (same-origin proxy in the app, a stub in tests). */
export interface EvmReadProvider {
  getPortfolio(address: string, options?: EvmRequestOptions): Promise<EvmPortfolio>;
  getActivity(address: string, options?: EvmActivityOptions): Promise<EvmActivityItem[]>;
}

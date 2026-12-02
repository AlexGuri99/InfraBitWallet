/**
 * Solana read/write models shared by the API proxy and the Mini App. Amounts are decimal integer
 * strings in smallest units; null USD means "price unavailable", never zero.
 */
import type { ChainActivityItem } from '@onezerowallet/core';

export interface SolAssetBalance {
  /** 'native' or the SPL mint address. */
  assetId: string;
  symbol: string;
  name: string;
  decimals: number;
  standard: 'native' | 'token';
  balanceRaw: string;
  balance: string;
  priceUsd: number | null;
  usdValue: number | null;
  /** Curated token shown even at zero balance. */
  pinned: boolean;
}

export interface SolPortfolio {
  address: string;
  assets: SolAssetBalance[];
  totalUsd: number | null;
  updatedAt: number;
}

export type SolActivityItem = ChainActivityItem;

export interface SolFeeEstimate {
  recentBlockhash: string;
  lastValidBlockHeight: number;
  /** 5,000 lamports per signature. */
  baseFeeRaw: string;
  /** Rent-exempt minimum for a new recipient ATA, or "0" when it already exists. */
  ataRentRaw: string;
  /** baseFee + ATA rent (worst case). */
  feeRaw: string;
  requiresAtaCreation: boolean;
  nativeSymbol: string;
  usdValue: number | null;
}

export interface SolFeeEstimateRequest {
  from: string;
  to: string;
  /** 'native' or an allowlisted SPL mint. */
  assetId: string;
  amountRaw: string;
}

export interface SolBroadcastResult {
  signature: string;
  explorerUrl: string;
}

export interface SolRequestOptions {
  signal?: AbortSignal | undefined;
}

export interface SolActivityOptions extends SolRequestOptions {
  limit?: number | undefined;
}

export interface SolReadProvider {
  getPortfolio(address: string, options?: SolRequestOptions): Promise<SolPortfolio>;
  getActivity(address: string, options?: SolActivityOptions): Promise<SolActivityItem[]>;
}

/** Server-provided context required to build and sign one transfer. */
export interface SolTransferContext {
  recentBlockhash: string;
  /** Whether the recipient already has the token ATA (SPL transfers only). */
  recipientAtaExists: boolean;
  /** Account index used for signing (default 0). */
  accountIndex?: number | undefined;
}

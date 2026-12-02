import type { ChainActivityItem } from '@onezerowallet/core';

export interface XrpPortfolio {
  address: string;
  /** Balance in drops. */
  balanceRaw: string;
  balance: string;
  priceUsd: number | null;
  usdValue: number | null;
  totalUsd: number | null;
  /** False when the account has never been funded (account_info actNotFound). */
  activated: boolean;
  updatedAt: number;
}

export type XrpActivityItem = ChainActivityItem;

export interface XrpFeeEstimate {
  sequence: number;
  feeDrops: string;
  lastLedgerSequence: number;
  recipientActivated: boolean;
  reserveDrops: string;
  balanceDrops: string;
  usdValue: number | null;
}

export interface XrpFeeEstimateRequest {
  from: string;
  to: string;
  amountRaw: string;
  destinationTag?: string | undefined;
}

export interface XrpBroadcastResult {
  txHash: string;
  explorerUrl: string;
}

export interface XrpRequestOptions {
  signal?: AbortSignal | undefined;
}

export interface XrpActivityOptions extends XrpRequestOptions {
  limit?: number | undefined;
}

export interface XrpReadProvider {
  getPortfolio(address: string, options?: XrpRequestOptions): Promise<XrpPortfolio>;
  getActivity(address: string, options?: XrpActivityOptions): Promise<XrpActivityItem[]>;
}

export interface XrpTransferContext {
  sequence: number;
  feeDrops: bigint;
  lastLedgerSequence: number;
  recipientActivated: boolean;
  balanceDrops: bigint;
  /** Compressed public key hex for SigningPubKey. */
  publicKeyHex: string;
  accountIndex?: number | undefined;
}

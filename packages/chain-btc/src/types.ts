import type { ChainActivityItem } from '@onezerowallet/core';
import type { BtcUtxo } from './utxo.js';

export interface BtcPortfolio {
  address: string;
  /** Total spendable balance in satoshis. */
  balanceRaw: string;
  balance: string;
  priceUsd: number | null;
  usdValue: number | null;
  totalUsd: number | null;
  updatedAt: number;
}

export type BtcActivityItem = ChainActivityItem;

export interface BtcUtxoJson {
  txid: string;
  vout: number;
  /** Satoshis as a decimal string (JSON-safe). */
  value: string;
}

export interface BtcFeeEstimate {
  utxos: BtcUtxoJson[];
  feeRate: number;
  feeRaw: string;
  changeRaw: string;
  changeAddress: string;
  inputCount: number;
  vbytes: number;
  nativeSymbol: 'BTC';
  usdValue: number | null;
}

export interface BtcFeeEstimateRequest {
  from: string;
  to: string;
  amountRaw: string;
}

export interface BtcBroadcastResult {
  txid: string;
  explorerUrl: string;
}

export interface BtcRequestOptions {
  signal?: AbortSignal | undefined;
}

export interface BtcActivityOptions extends BtcRequestOptions {
  limit?: number | undefined;
}

export interface BtcReadProvider {
  getPortfolio(address: string, options?: BtcRequestOptions): Promise<BtcPortfolio>;
  getActivity(address: string, options?: BtcActivityOptions): Promise<BtcActivityItem[]>;
}

export interface BtcTransferContext {
  utxos: BtcUtxo[];
  feeRate: number;
  changeAddress: string;
  /** Compressed public key hex for the wallet's P2WPKH script. */
  publicKeyHex: string;
  accountIndex?: number | undefined;
}

/**
 * BtcChainAdapter — Bitcoin Mainnet Native SegWit (P2WPKH).
 *
 * UTXO selection and the exact fee are provided by the server estimate; signing is delegated to
 * `ChainSigner.signDigest('btc', …)` (secp256k1 over each BIP-143 sighash). Providers are
 * injected and the adapter fails closed when any is missing.
 */
import type {
  ChainActivityItem,
  ChainActivityOptions,
  ChainAdapter,
  ChainAddressValidation,
  ChainAsset,
  ChainBroadcastResult,
  ChainFeeEstimate,
  ChainMetadata,
  ChainPortfolio,
  ChainRequestOptions,
  ChainSignedTransfer,
  ChainSigner,
  ChainTransferDraft,
  ChainTransferRequest,
} from '@onezerowallet/core';
import { isValidAddress } from './address.js';
import { formatUnits } from './format.js';
import { buildP2wpkhTransaction } from './transaction.js';
import type {
  BtcActivityItem,
  BtcFeeEstimate,
  BtcPortfolio,
  BtcReadProvider,
  BtcTransferContext,
} from './types.js';

export const BTC_CHAIN_ID = 'btc' as const;
export const BTC_EXPLORER_TX_BASE = 'https://mempool.space/tx/';

export interface BtcChainAdapterOptions {
  provider?: BtcReadProvider | undefined;
  estimateFee?: ((request: ChainTransferRequest) => Promise<BtcFeeEstimate>) | undefined;
  broadcastRawTransaction?: ((rawHex: string) => Promise<{ txid: string }>) | undefined;
  accountContext?:
    | ((request: ChainTransferRequest) => Promise<BtcTransferContext> | BtcTransferContext)
    | undefined;
}

export function toChainAsset(portfolio: BtcPortfolio): ChainAsset {
  return {
    chainId: BTC_CHAIN_ID,
    assetId: 'native',
    symbol: 'BTC',
    name: 'Bitcoin',
    decimals: 8,
    standard: 'native',
    balanceRaw: portfolio.balanceRaw,
    balance: portfolio.balance,
    usdValue: portfolio.usdValue,
  };
}

export function toChainActivityItem(item: BtcActivityItem): ChainActivityItem {
  return { ...item, chainId: BTC_CHAIN_ID };
}

function parseAmount(raw: string): bigint {
  if (!/^\d+$/.test(raw)) throw new Error('INVALID_AMOUNT');
  const amount = BigInt(raw);
  if (amount <= 0n) throw new Error('INVALID_AMOUNT');
  return amount;
}

export class BtcChainAdapter implements ChainAdapter {
  readonly metadata: ChainMetadata;
  private readonly options: BtcChainAdapterOptions;

  constructor(options: BtcChainAdapterOptions = {}) {
    this.options = options;
    this.metadata = {
      id: BTC_CHAIN_ID,
      family: 'utxo',
      name: 'Bitcoin',
      nativeSymbol: 'BTC',
      nativeDecimals: 8,
      explorerTxUrl: (txHash: string) => `${BTC_EXPLORER_TX_BASE}${txHash}`,
      capabilities: {
        send: true,
        receive: true,
        swap: false,
        stake: false,
        memo: false,
        destinationTag: false,
        dns: false,
      },
    };
  }

  validateAddress(address: string): ChainAddressValidation {
    const trimmed = address.trim();
    return isValidAddress(trimmed)
      ? { valid: true, normalized: trimmed, warnings: [] }
      : { valid: false, warnings: [] };
  }

  async getPortfolio(address: string, options: ChainRequestOptions = {}): Promise<ChainPortfolio> {
    const provider = this.options.provider;
    if (!provider) throw new Error('READ_PROVIDER_REQUIRED');
    if (!isValidAddress(address)) throw new Error('INVALID_BITCOIN_ADDRESS');
    const portfolio = await provider.getPortfolio(address, options);
    return {
      chainId: BTC_CHAIN_ID,
      address,
      assets: [toChainAsset(portfolio)],
      totalUsd: portfolio.totalUsd,
      updatedAt: portfolio.updatedAt,
    };
  }

  async getActivity(
    address: string,
    options: ChainActivityOptions = {},
  ): Promise<ChainActivityItem[]> {
    const provider = this.options.provider;
    if (!provider) throw new Error('READ_PROVIDER_REQUIRED');
    if (!isValidAddress(address)) throw new Error('INVALID_BITCOIN_ADDRESS');
    return (await provider.getActivity(address, options)).map(toChainActivityItem);
  }

  async estimateFee(request: ChainTransferRequest): Promise<ChainFeeEstimate> {
    if (!this.options.estimateFee) throw new Error('FEE_ESTIMATOR_REQUIRED');
    if (!isValidAddress(request.to)) throw new Error('INVALID_BITCOIN_ADDRESS');
    parseAmount(request.amountRaw);
    const estimate = await this.options.estimateFee(request);
    return {
      nativeAssetAmount: BigInt(estimate.feeRaw),
      usdValue: estimate.usdValue,
      breakdown: {
        feeRate: BigInt(estimate.feeRate),
        vbytes: BigInt(estimate.vbytes),
        inputs: BigInt(estimate.inputCount),
      },
    };
  }

  async buildTransfer(request: ChainTransferRequest): Promise<ChainTransferDraft> {
    if (!isValidAddress(request.from) || !isValidAddress(request.to)) {
      throw new Error('INVALID_BITCOIN_ADDRESS');
    }
    const amount = parseAmount(request.amountRaw);
    if (!this.options.accountContext) throw new Error('ACCOUNT_CONTEXT_REQUIRED');
    const context = await this.options.accountContext(request);
    if (context.utxos.length === 0) throw new Error('NO_UTXOS');
    return {
      chainId: BTC_CHAIN_ID,
      request,
      summary: `Send ${formatUnits(amount, 8)} BTC to ${request.to}`,
      context,
    };
  }

  signTransfer(draft: ChainTransferDraft, signer: ChainSigner): Promise<ChainSignedTransfer> {
    if (draft.chainId !== BTC_CHAIN_ID) throw new Error('WRONG_CHAIN');
    const context = draft.context as BtcTransferContext | undefined;
    if (!context) throw new Error('MISSING_BTC_CONTEXT');
    const request = draft.request;
    const amount = parseAmount(request.amountRaw);
    const built = buildP2wpkhTransaction({
      utxos: context.utxos,
      recipient: request.to,
      amount,
      changeAddress: context.changeAddress,
      feeRate: context.feeRate,
      publicKeyHex: context.publicKeyHex,
      signDigest: (sighash) => {
        const result = signer.signDigest(BTC_CHAIN_ID, context.accountIndex ?? 0, sighash);
        if (!result.ok) throw new Error(`SIGN_FAILED: ${result.error}`);
        return result.signature;
      },
    });
    return Promise.resolve({
      chainId: BTC_CHAIN_ID,
      payload: built.hex,
      localHash: built.txid,
      summary: draft.summary,
    });
  }

  async broadcast(signed: ChainSignedTransfer): Promise<ChainBroadcastResult> {
    if (signed.chainId !== BTC_CHAIN_ID) throw new Error('WRONG_CHAIN');
    const broadcast = this.options.broadcastRawTransaction;
    if (!broadcast) throw new Error('BROADCAST_NOT_CONFIGURED');
    const result = await broadcast(signed.payload);
    return {
      txHash: result.txid,
      explorerUrl: `${BTC_EXPLORER_TX_BASE}${result.txid}`,
    };
  }
}

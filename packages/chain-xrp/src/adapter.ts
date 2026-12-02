/**
 * XrpChainAdapter — XRP Ledger Mainnet payments with an optional Destination Tag.
 *
 * The wallet serializes the canonical Payment and signs its SHA-512Half digest through
 * `ChainSigner.signDigest('xrp', …)`. Providers are injected; missing dependencies fail closed.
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
import { hexToBytes } from '@noble/hashes/utils';
import { isValidAddress } from './address.js';
import {
  BASE_RESERVE_DROPS,
  DROPS_PER_XRP,
  XRP_EXPLORER_TX_BASE,
  checkReserve,
  parseDestinationTag,
} from './constants.js';
import { formatUnits } from './format.js';
import { encodeSignedPayment, paymentSigningHash } from './serialization.js';
import type {
  XrpActivityItem,
  XrpFeeEstimate,
  XrpPortfolio,
  XrpReadProvider,
  XrpTransferContext,
} from './types.js';

export const XRP_CHAIN_ID = 'xrp' as const;

export interface XrpChainAdapterOptions {
  provider?: XrpReadProvider | undefined;
  estimateFee?: ((request: ChainTransferRequest) => Promise<XrpFeeEstimate>) | undefined;
  broadcastTxBlob?: ((txBlobHex: string) => Promise<{ txHash: string }>) | undefined;
  accountContext?:
    | ((request: ChainTransferRequest) => Promise<XrpTransferContext> | XrpTransferContext)
    | undefined;
}

export function toChainAsset(portfolio: XrpPortfolio): ChainAsset {
  return {
    chainId: XRP_CHAIN_ID,
    assetId: 'native',
    symbol: 'XRP',
    name: 'XRP',
    decimals: 6,
    standard: 'native',
    balanceRaw: portfolio.balanceRaw,
    balance: portfolio.balance,
    usdValue: portfolio.usdValue,
  };
}

export function toChainActivityItem(item: XrpActivityItem): ChainActivityItem {
  return { ...item, chainId: XRP_CHAIN_ID };
}

function parseAmount(raw: string): bigint {
  if (!/^\d+$/.test(raw)) throw new Error('INVALID_AMOUNT');
  const amount = BigInt(raw);
  if (amount <= 0n) throw new Error('INVALID_AMOUNT');
  return amount;
}

export class XrpChainAdapter implements ChainAdapter {
  readonly metadata: ChainMetadata;
  private readonly options: XrpChainAdapterOptions;

  constructor(options: XrpChainAdapterOptions = {}) {
    this.options = options;
    this.metadata = {
      id: XRP_CHAIN_ID,
      family: 'xrpl',
      name: 'XRP Ledger',
      nativeSymbol: 'XRP',
      nativeDecimals: 6,
      explorerTxUrl: (txHash: string) => `${XRP_EXPLORER_TX_BASE}${txHash}`,
      capabilities: {
        send: true,
        receive: true,
        swap: false,
        stake: false,
        memo: false,
        destinationTag: true,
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
    if (!isValidAddress(address)) throw new Error('INVALID_XRP_ADDRESS');
    const portfolio = await provider.getPortfolio(address, options);
    return {
      chainId: XRP_CHAIN_ID,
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
    if (!isValidAddress(address)) throw new Error('INVALID_XRP_ADDRESS');
    return (await provider.getActivity(address, options)).map(toChainActivityItem);
  }

  async estimateFee(request: ChainTransferRequest): Promise<ChainFeeEstimate> {
    if (!this.options.estimateFee) throw new Error('FEE_ESTIMATOR_REQUIRED');
    if (!isValidAddress(request.to)) throw new Error('INVALID_XRP_ADDRESS');
    parseAmount(request.amountRaw);
    parseDestinationTag(request.destinationTag);
    const estimate = await this.options.estimateFee(request);
    return {
      nativeAssetAmount: BigInt(estimate.feeDrops),
      usdValue: estimate.usdValue,
      breakdown: { feeDrops: BigInt(estimate.feeDrops) },
    };
  }

  async buildTransfer(request: ChainTransferRequest): Promise<ChainTransferDraft> {
    if (!isValidAddress(request.from) || !isValidAddress(request.to)) {
      throw new Error('INVALID_XRP_ADDRESS');
    }
    const amount = parseAmount(request.amountRaw);
    const tag = parseDestinationTag(request.destinationTag);
    if (!this.options.accountContext) throw new Error('ACCOUNT_CONTEXT_REQUIRED');
    const context = await this.options.accountContext(request);
    checkReserve({
      balanceDrops: context.balanceDrops,
      amountDrops: amount,
      feeDrops: context.feeDrops,
      recipientActivated: context.recipientActivated,
    });
    const tagText = tag === undefined ? '' : ` (tag ${String(tag)})`;
    return {
      chainId: XRP_CHAIN_ID,
      request,
      summary: `Send ${formatUnits(amount, 6)} XRP to ${request.to}${tagText}`,
      context,
    };
  }

  signTransfer(draft: ChainTransferDraft, signer: ChainSigner): Promise<ChainSignedTransfer> {
    if (draft.chainId !== XRP_CHAIN_ID) throw new Error('WRONG_CHAIN');
    const context = draft.context as XrpTransferContext | undefined;
    if (!context) throw new Error('MISSING_XRP_CONTEXT');
    const request = draft.request;
    const amount = parseAmount(request.amountRaw);
    const tag = parseDestinationTag(request.destinationTag);
    const fields = {
      account: request.from,
      destination: request.to,
      amountDrops: amount,
      feeDrops: context.feeDrops,
      sequence: context.sequence,
      lastLedgerSequence: context.lastLedgerSequence,
      ...(tag !== undefined ? { destinationTag: tag } : {}),
      signingPublicKey: hexToBytes(context.publicKeyHex.toLowerCase()),
    };
    const digest = paymentSigningHash(fields);
    const result = signer.signDigest(XRP_CHAIN_ID, context.accountIndex ?? 0, digest);
    if (!result.ok) throw new Error(`SIGN_FAILED: ${result.error}`);
    const signed = encodeSignedPayment(fields, result.signature);
    return Promise.resolve({
      chainId: XRP_CHAIN_ID,
      payload: signed.txBlobHex,
      localHash: signed.txHash,
      summary: draft.summary,
    });
  }

  async broadcast(signed: ChainSignedTransfer): Promise<ChainBroadcastResult> {
    if (signed.chainId !== XRP_CHAIN_ID) throw new Error('WRONG_CHAIN');
    const broadcast = this.options.broadcastTxBlob;
    if (!broadcast) throw new Error('BROADCAST_NOT_CONFIGURED');
    const result = await broadcast(signed.payload);
    return {
      txHash: result.txHash,
      explorerUrl: `${XRP_EXPLORER_TX_BASE}${result.txHash}`,
    };
  }
}

export { BASE_RESERVE_DROPS, DROPS_PER_XRP };

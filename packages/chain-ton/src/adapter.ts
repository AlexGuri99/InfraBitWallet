/**
 * TonChainAdapter — the TON implementation of the chain-agnostic ChainAdapter contract.
 *
 * This is a WRAPPER: it delegates to the live TON helpers (normalizeTonAddress, buildTonTransfer,
 * buildJettonTransfer, decodeSignedTransfer) and to an injected read provider / broadcaster. It
 * changes no signing, swap or staking behavior — the existing screens keep using those helpers
 * directly until PR 4 moves them onto the adapter.
 *
 * Fee estimation and broadcast are injected on purpose: TON fees require emulation and broadcast
 * goes through the same-origin `/api/ton/broadcast` proxy. When a dependency is missing the
 * adapter fails closed instead of inventing a fee or a result.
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
  ChainSignedTransfer,
  ChainSigner,
  ChainTransferDraft,
  ChainTransferRequest,
} from '@onezerowallet/core';
import {
  buildJettonTransfer,
  buildTonTransfer,
  decodeSignedTransfer,
  normalizeTonAddress,
} from './wallet.js';
import type {
  TonActivityItem,
  TonAssetBalance,
  TonNetwork,
  TonPortfolio,
  TonReadProvider,
} from './types.js';

export const TON_CHAIN_ID = 'ton' as const;

/** Extra TON context needed to sign. Supplied by the caller (vault public info + wallet state). */
export interface TonTransferContext {
  publicKeyHex: string;
  seqno: number;
  network: TonNetwork;
  /** Bounce flag for native sends (default false for wallet-style transfers). */
  bounce?: boolean | undefined;
  /** Attach StateInit when the account is uninitialized (first outgoing message). */
  deploy?: boolean | undefined;
  validUntil?: number | undefined;
  /** Account index used for signing (default 0). */
  accountIndex?: number | undefined;
  /** Sender's jetton wallet contract — required for token sends. */
  jettonWallet?: string | undefined;
  attachedTonRaw?: string | undefined;
  forwardTonRaw?: string | undefined;
}

export interface TonChainAdapterOptions {
  network: TonNetwork;
  /** Read provider (same-origin proxy in the app, a stub in tests). */
  provider?: TonReadProvider | undefined;
  /** Broadcasts a signed BoC (the app's `/api/ton/broadcast`). */
  broadcastBoc?: ((boc: string) => Promise<{ hash: string }>) | undefined;
  /** Fee estimator (TON fees need emulation). */
  estimateFee?: ((request: ChainTransferRequest) => Promise<ChainFeeEstimate>) | undefined;
  /** Resolves the signing context for the active wallet. */
  accountContext?: (() => Promise<TonTransferContext> | TonTransferContext) | undefined;
}

function explorerFor(network: TonNetwork): (txHash: string) => string {
  const base = network === 'mainnet' ? 'https://tonviewer.com' : 'https://testnet.tonviewer.com';
  return (txHash) => `${base}/transaction/${txHash}`;
}

/** TON asset → chain-tagged asset. Native keeps the protocol identity (assetId 'native'). */
export function toChainAsset(asset: TonAssetBalance): ChainAsset {
  const native = asset.standard === 'native';
  return {
    chainId: TON_CHAIN_ID,
    assetId: native ? 'native' : asset.id,
    symbol: asset.symbol,
    name: asset.name,
    decimals: asset.decimals,
    standard: native ? 'native' : 'token',
    balanceRaw: asset.balanceRaw,
    balance: asset.balance,
    usdValue: asset.usdValue,
  };
}

/** TON activity item → chain-tagged activity item. */
export function toChainActivityItem(item: TonActivityItem): ChainActivityItem {
  return {
    chainId: TON_CHAIN_ID,
    id: item.id,
    direction: item.direction,
    standard: item.standard === 'native' ? 'native' : 'token',
    symbol: item.symbol,
    decimals: item.decimals,
    amountRaw: item.amountRaw,
    amount: item.amount,
    counterparty: item.counterparty,
    timestamp: item.timestamp,
    feeRaw: item.feeRaw,
    fee: item.fee,
    status: item.status,
    hash: item.hash,
    comment: item.comment,
    isBounce: item.isBounce,
    isScam: item.isScam,
  };
}

function tonPortfolio(portfolio: TonPortfolio): ChainPortfolio {
  return {
    chainId: TON_CHAIN_ID,
    address: portfolio.address,
    assets: portfolio.assets.map(toChainAsset),
    totalUsd: portfolio.totalUsd,
    updatedAt: portfolio.updatedAt,
  };
}

function parseAmount(raw: string): bigint {
  if (!/^\d+$/.test(raw)) throw new Error('INVALID_AMOUNT');
  return BigInt(raw);
}

export class TonChainAdapter implements ChainAdapter {
  readonly metadata: ChainMetadata;
  private readonly options: TonChainAdapterOptions;

  constructor(options: TonChainAdapterOptions) {
    this.options = options;
    this.metadata = {
      id: TON_CHAIN_ID,
      family: 'ton',
      name: 'TON',
      // The network is TON; the coin was renamed GRAM on 2026-06-15 (addresses unchanged).
      // This is static configuration data, not a symbol guess from a provider response.
      nativeSymbol: 'GRAM',
      nativeDecimals: 9,
      explorerTxUrl: explorerFor(options.network),
      capabilities: {
        send: true,
        receive: true,
        swap: true,
        stake: true,
        memo: true,
        destinationTag: false,
        dns: true,
      },
    };
  }

  validateAddress(address: string): ChainAddressValidation {
    const raw = normalizeTonAddress(address.trim());
    if (raw === null) return { valid: false, warnings: [] };
    // User-friendly testnet forms start with 0Q (non-bounceable) or kQ (bounceable).
    const trimmed = address.trim();
    const testnet = !trimmed.includes(':') && /^[k0]/.test(trimmed);
    return { valid: true, normalized: raw, warnings: testnet ? ['testnet_address'] : [] };
  }

  async getPortfolio(address: string): Promise<ChainPortfolio> {
    const provider = this.options.provider;
    if (!provider) throw new Error('READ_PROVIDER_REQUIRED');
    const portfolio = await provider.getPortfolio(address, this.options.network);
    return tonPortfolio(portfolio);
  }

  async getActivity(
    address: string,
    options: ChainActivityOptions = {},
  ): Promise<ChainActivityItem[]> {
    const provider = this.options.provider;
    if (!provider) throw new Error('READ_PROVIDER_REQUIRED');
    const items = await provider.getActivity(address, this.options.network, options.limit ?? 20);
    return items.map(toChainActivityItem);
  }

  async estimateFee(request: ChainTransferRequest): Promise<ChainFeeEstimate> {
    if (!this.options.estimateFee) throw new Error('FEE_ESTIMATOR_REQUIRED');
    parseAmount(request.amountRaw);
    return this.options.estimateFee(request);
  }

  async buildTransfer(request: ChainTransferRequest): Promise<ChainTransferDraft> {
    if (!this.validateAddress(request.to).valid) throw new Error('INVALID_TON_ADDRESS');
    const amount = parseAmount(request.amountRaw);
    const context = await this.resolveContext();
    const native = request.assetId === 'native';
    if (!native && !context.jettonWallet) throw new Error('MISSING_JETTON_WALLET');
    const symbol = request.assetSymbol ?? (native ? this.metadata.nativeSymbol : request.assetId);
    const decimals = native
      ? this.metadata.nativeDecimals
      : (request.assetDecimals ?? this.metadata.nativeDecimals);
    const amountText = formatRawAmount(amount, decimals);
    return {
      chainId: TON_CHAIN_ID,
      request,
      summary: `Send ${amountText} ${symbol} to ${request.to}`,
      context,
    };
  }

  async signTransfer(draft: ChainTransferDraft, signer: ChainSigner): Promise<ChainSignedTransfer> {
    if (draft.chainId !== TON_CHAIN_ID) throw new Error('WRONG_CHAIN');
    const context = draft.context as TonTransferContext | undefined;
    if (!context) throw new Error('MISSING_TON_CONTEXT');
    const sign = (digest: Uint8Array): Promise<Uint8Array> => {
      const result = signer.signDigest(TON_CHAIN_ID, context.accountIndex ?? 0, digest);
      if (!result.ok) return Promise.reject(new Error(`SIGN_FAILED: ${result.error}`));
      return Promise.resolve(result.signature);
    };

    const request = draft.request;
    const built =
      request.assetId === 'native'
        ? await buildTonTransfer(
            {
              publicKeyHex: context.publicKeyHex,
              network: context.network,
              seqno: context.seqno,
              destination: request.to,
              amountRaw: request.amountRaw,
              bounce: context.bounce ?? false,
              comment: request.memo,
              deploy: context.deploy ?? false,
              validUntil: context.validUntil,
            },
            sign,
          )
        : await buildJettonTransfer(
            {
              publicKeyHex: context.publicKeyHex,
              network: context.network,
              seqno: context.seqno,
              jettonWallet: context.jettonWallet ?? '',
              destination: request.to,
              amountRaw: request.amountRaw,
              comment: request.memo,
              deploy: context.deploy ?? false,
              validUntil: context.validUntil,
              attachedTonRaw: context.attachedTonRaw,
              forwardTonRaw: context.forwardTonRaw,
            },
            sign,
          );

    // Re-decode the artifact we just signed so the hash comes from the payload, not the request.
    const decoded = decodeSignedTransfer(built.boc);
    return {
      chainId: TON_CHAIN_ID,
      payload: built.boc,
      localHash: decoded.messageHash.hex,
      summary: draft.summary,
    };
  }

  async broadcast(signed: ChainSignedTransfer): Promise<ChainBroadcastResult> {
    if (signed.chainId !== TON_CHAIN_ID) throw new Error('WRONG_CHAIN');
    if (!this.options.broadcastBoc) throw new Error('BROADCAST_NOT_CONFIGURED');
    const result = await this.options.broadcastBoc(signed.payload);
    return { txHash: result.hash, explorerUrl: this.metadata.explorerTxUrl(result.hash) };
  }

  private async resolveContext(): Promise<TonTransferContext> {
    const resolve = this.options.accountContext;
    if (!resolve) throw new Error('ACCOUNT_CONTEXT_REQUIRED');
    return resolve();
  }
}

/** Integer amount → human string, without floating point. */
function formatRawAmount(amount: bigint, decimals: number): string {
  const negative = amount < 0n;
  const absolute = negative ? -amount : amount;
  const base = 10n ** BigInt(decimals);
  const whole = absolute / base;
  const fraction = absolute % base;
  const fractionText =
    fraction === 0n ? '' : `.${fraction.toString().padStart(decimals, '0').replace(/0+$/, '')}`;
  return `${negative ? '-' : ''}${whole.toString()}${fractionText}`;
}

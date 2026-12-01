/**
 * EvmChainAdapter — one adapter covering every configured EVM network.
 *
 * All five networks share the same secp256k1 account, so the chain-agnostic `ChainAdapter`
 * surface (keyed by `ChainId = 'evm'`) is backed by a multi-network portfolio. The UI also uses
 * the network-specific helpers (`getNetworkPortfolio`, `validateAddress`) directly.
 *
 * Fee estimation, broadcast and signing context are injected, exactly like the TON adapter: the
 * adapter has no RPC client of its own and fails closed when a dependency is missing.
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
import { parseTransaction, type Hex } from 'viem';
import { isValidAddress, normalizeAddress } from './address.js';
import { formatUnits } from './format.js';
import {
  EVM_NETWORKS,
  evmNetworkByChainId,
  getEvmNetwork,
  parseEvmChainAssetId,
  toEvmChainAssetId,
  type EvmNetworkId,
} from './networks.js';
import {
  applyTransactionSignature,
  buildEip1559Transaction,
  transactionDigest,
  transactionHash,
  transferCallData,
} from './transfer.js';
import type {
  EvmActivityItem,
  EvmAssetBalance,
  EvmFeeEstimate,
  EvmPortfolio,
  EvmReadProvider,
} from './types.js';

export const EVM_CHAIN_ID = 'evm' as const;

/** Context required to build and sign one EVM transfer (from the API's fee estimate). */
export interface EvmTransferContext {
  network: EvmNetworkId;
  chainId: number;
  from: string;
  nonce: number;
  gasLimit: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  /** Account index used for signing (default 0). */
  accountIndex?: number | undefined;
}

export interface EvmChainAdapterOptions {
  /** Same-origin read proxy in the app; a stub in tests. */
  provider?: EvmReadProvider | undefined;
  /** Fee + nonce estimator (the app's `/api/evm/estimate-fee`). */
  estimateFee?:
    ((request: ChainTransferRequest, network: EvmNetworkId) => Promise<EvmFeeEstimate>) | undefined;
  /** Broadcasts a signed raw transaction (the app's `/api/evm/broadcast`). */
  broadcastRawTransaction?:
    ((rawTransaction: Hex, network: EvmNetworkId) => Promise<{ txHash: string }>) | undefined;
  /** Resolves the signing context for the active wallet and the selected network. */
  accountContext?:
    | ((
        request: ChainTransferRequest,
        network: EvmNetworkId,
      ) => Promise<EvmTransferContext> | EvmTransferContext)
    | undefined;
}

/** EVM asset → chain-tagged asset. The asset id carries the network (`ethereum:native`). */
export function toChainAsset(asset: EvmAssetBalance): ChainAsset {
  return {
    chainId: EVM_CHAIN_ID,
    assetId: toEvmChainAssetId(asset.network, asset.assetId),
    symbol: asset.symbol,
    name: asset.name,
    decimals: asset.decimals,
    standard: asset.standard,
    balanceRaw: asset.balanceRaw,
    balance: asset.balance,
    usdValue: asset.usdValue,
  };
}

/** EVM activity → chain-tagged activity (network is preserved as an extra field). */
export function toChainActivityItem(item: EvmActivityItem): ChainActivityItem {
  return {
    chainId: EVM_CHAIN_ID,
    id: item.id,
    direction: item.direction,
    standard: item.standard,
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
    isScam: item.isScam,
  };
}

function evmPortfolio(portfolio: EvmPortfolio): ChainPortfolio {
  return {
    chainId: EVM_CHAIN_ID,
    address: portfolio.address,
    assets: portfolio.networks.flatMap((network) => network.assets.map(toChainAsset)),
    totalUsd: portfolio.totalUsd,
    updatedAt: portfolio.updatedAt,
  };
}

function parseAmount(raw: string): bigint {
  if (!/^\d+$/.test(raw)) throw new Error('INVALID_AMOUNT');
  const amount = BigInt(raw);
  if (amount <= 0n) throw new Error('INVALID_AMOUNT');
  return amount;
}

function summaryFor(
  request: ChainTransferRequest,
  network: EvmNetworkId,
  assetSymbol: string,
  decimals: number,
): string {
  const config = getEvmNetwork(network);
  const amount = formatUnits(parseAmount(request.amountRaw), decimals);
  return `Send ${amount} ${assetSymbol} on ${config.name} to ${request.to}`;
}

export class EvmChainAdapter implements ChainAdapter {
  readonly metadata: ChainMetadata;
  private readonly options: EvmChainAdapterOptions;

  constructor(options: EvmChainAdapterOptions = {}) {
    this.options = options;
    const ethereum = getEvmNetwork('ethereum');
    this.metadata = {
      id: EVM_CHAIN_ID,
      family: 'evm',
      name: 'EVM',
      // The native coin is data, not a UI constant: Ethereum is the registry's primary network.
      nativeSymbol: ethereum.nativeSymbol,
      nativeDecimals: ethereum.nativeDecimals,
      explorerTxUrl: (txHash: string) => `${ethereum.explorerTxBase}${txHash}`,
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

  /** EIP-55 validation; `normalized` is the checksummed form. */
  validateAddress(address: string): ChainAddressValidation {
    const normalized = normalizeAddress(address.trim());
    if (normalized === null) return { valid: false, warnings: [] };
    return { valid: true, normalized, warnings: [] };
  }

  /** Every configured network, in display order. */
  listNetworks(): readonly EvmNetworkId[] {
    return EVM_NETWORKS.map((network) => network.id);
  }

  /** Per-network portfolio, for a Home list that badges each network. */
  async getNetworkPortfolio(
    address: string,
    network: EvmNetworkId,
    options: ChainRequestOptions = {},
  ): Promise<EvmPortfolio> {
    const provider = this.options.provider;
    if (!provider) throw new Error('READ_PROVIDER_REQUIRED');
    if (!isValidAddress(address)) throw new Error('INVALID_EVM_ADDRESS');
    const portfolio = await provider.getPortfolio(address, options);
    return {
      ...portfolio,
      networks: portfolio.networks.filter((entry) => entry.network === network),
    };
  }

  async getPortfolio(address: string, options: ChainRequestOptions = {}): Promise<ChainPortfolio> {
    const provider = this.options.provider;
    if (!provider) throw new Error('READ_PROVIDER_REQUIRED');
    if (!isValidAddress(address)) throw new Error('INVALID_EVM_ADDRESS');
    return evmPortfolio(await provider.getPortfolio(address, options));
  }

  async getActivity(
    address: string,
    options: ChainActivityOptions = {},
  ): Promise<ChainActivityItem[]> {
    const provider = this.options.provider;
    if (!provider) throw new Error('READ_PROVIDER_REQUIRED');
    if (!isValidAddress(address)) throw new Error('INVALID_EVM_ADDRESS');
    const items = await provider.getActivity(address, options);
    return items.map(toChainActivityItem);
  }

  async estimateFee(request: ChainTransferRequest): Promise<ChainFeeEstimate> {
    const { network } = parseEvmChainAssetId(request.assetId);
    if (!this.options.estimateFee) throw new Error('FEE_ESTIMATOR_REQUIRED');
    parseAmount(request.amountRaw);
    const estimate = await this.options.estimateFee(request, network);
    const fee = BigInt(estimate.estimatedFeeRaw);
    return {
      nativeAssetAmount: fee,
      usdValue: estimate.usdValue,
      breakdown: {
        gasLimit: BigInt(estimate.gasLimit),
        maxFeePerGas: BigInt(estimate.maxFeePerGas),
        maxPriorityFeePerGas: BigInt(estimate.maxPriorityFeePerGas),
      },
    };
  }

  async buildTransfer(request: ChainTransferRequest): Promise<ChainTransferDraft> {
    if (!this.validateAddress(request.to).valid) throw new Error('INVALID_EVM_ADDRESS');
    const { network, assetId } = parseEvmChainAssetId(request.assetId);
    const config = getEvmNetwork(network);
    const token =
      assetId === 'native'
        ? undefined
        : config.tokens.find((entry) => entry.address.toLowerCase() === assetId);
    if (assetId !== 'native' && !token) throw new Error('TOKEN_NOT_ALLOWLISTED');
    parseAmount(request.amountRaw);
    if (!this.options.accountContext) throw new Error('ACCOUNT_CONTEXT_REQUIRED');
    const context = await this.options.accountContext(request, network);
    if (context.network !== network) throw new Error('NETWORK_CONTEXT_MISMATCH');
    const symbol = token?.symbol ?? request.assetSymbol ?? config.nativeSymbol;
    const decimals = token?.decimals ?? request.assetDecimals ?? config.nativeDecimals;
    return {
      chainId: EVM_CHAIN_ID,
      request,
      summary: summaryFor(request, network, symbol, decimals),
      context,
    };
  }

  signTransfer(draft: ChainTransferDraft, signer: ChainSigner): Promise<ChainSignedTransfer> {
    if (draft.chainId !== EVM_CHAIN_ID) throw new Error('WRONG_CHAIN');
    const context = draft.context as EvmTransferContext | undefined;
    if (!context) throw new Error('MISSING_EVM_CONTEXT');
    const { network, assetId } = parseEvmChainAssetId(draft.request.assetId);
    if (network !== context.network) throw new Error('NETWORK_CONTEXT_MISMATCH');
    const config = getEvmNetwork(network);
    const token =
      assetId === 'native'
        ? undefined
        : config.tokens.find((entry) => entry.address.toLowerCase() === assetId);
    if (assetId !== 'native' && !token) throw new Error('TOKEN_NOT_ALLOWLISTED');

    const call = transferCallData({
      chainId: context.chainId,
      to: draft.request.to,
      value: token ? 0n : BigInt(draft.request.amountRaw),
      ...(token
        ? { tokenAddress: token.address, tokenAmount: BigInt(draft.request.amountRaw) }
        : {}),
    });
    const transaction = buildEip1559Transaction({
      chainId: context.chainId,
      nonce: context.nonce,
      to: call.to,
      value: call.value,
      ...(call.data !== undefined ? { data: call.data } : {}),
      gas: context.gasLimit,
      maxFeePerGas: context.maxFeePerGas,
      maxPriorityFeePerGas: context.maxPriorityFeePerGas,
    });
    const digest = transactionDigest(transaction);
    const result = signer.signDigest(EVM_CHAIN_ID, context.accountIndex ?? 0, digest);
    if (!result.ok) throw new Error(`SIGN_FAILED: ${result.error}`);
    const payload = applyTransactionSignature(transaction, result.signature);
    return Promise.resolve({
      chainId: EVM_CHAIN_ID,
      payload,
      localHash: transactionHash(payload),
      summary: draft.summary,
    });
  }

  async broadcast(signed: ChainSignedTransfer): Promise<ChainBroadcastResult> {
    if (signed.chainId !== EVM_CHAIN_ID) throw new Error('WRONG_CHAIN');
    const broadcast = this.options.broadcastRawTransaction;
    if (!broadcast) throw new Error('BROADCAST_NOT_CONFIGURED');
    let chainId: number;
    try {
      const parsed = parseTransaction(signed.payload as Hex);
      if (parsed.chainId === undefined) throw new Error('MISSING_CHAIN_ID');
      chainId = parsed.chainId;
    } catch {
      throw new Error('INVALID_SIGNED_TRANSACTION');
    }
    const network = evmNetworkByChainId(chainId);
    if (!network) throw new Error('UNKNOWN_EVM_NETWORK');
    const result = await broadcast(signed.payload as Hex, network.id);
    return {
      txHash: result.txHash,
      explorerUrl: `${network.explorerTxBase}${result.txHash}`,
    };
  }
}

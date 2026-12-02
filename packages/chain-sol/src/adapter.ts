/**
 * SolChainAdapter — Solana Mainnet (native SOL + curated SPL tokens).
 *
 * Signs Ed25519 over the compiled message through `ChainSigner.signDigest('sol', …)`; the vault
 * derives the key and zero-fills it. Providers (reads, fee/blockhash, broadcast) are injected and
 * the adapter fails closed when any is missing.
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
import { base58, base64 } from '@scure/base';
import { isValidAddress } from './address.js';
import {
  SOL_EXPLORER_TX_BASE,
  SOL_NATIVE_ASSET_ID,
  SOL_TOKENS,
  findSolToken,
  type SolTokenConfig,
} from './constants.js';
import { formatUnits } from './format.js';
import {
  createAssociatedTokenAccountIdempotentInstruction,
  splTransferCheckedInstruction,
  systemTransferInstruction,
  type SolInstruction,
} from './instructions.js';
import { deriveAssociatedTokenAddress } from './pda.js';
import { buildSignedTransaction, compileMessage } from './transaction.js';
import type {
  SolActivityItem,
  SolAssetBalance,
  SolFeeEstimate,
  SolPortfolio,
  SolReadProvider,
  SolTransferContext,
} from './types.js';

export const SOL_CHAIN_ID = 'sol' as const;

export interface SolChainAdapterOptions {
  provider?: SolReadProvider | undefined;
  estimateFee?: ((request: ChainTransferRequest) => Promise<SolFeeEstimate>) | undefined;
  broadcastRawTransaction?: ((payloadBase64: string) => Promise<{ signature: string }>) | undefined;
  accountContext?:
    | ((request: ChainTransferRequest) => Promise<SolTransferContext> | SolTransferContext)
    | undefined;
}

export function toChainAsset(asset: SolAssetBalance): ChainAsset {
  return {
    chainId: SOL_CHAIN_ID,
    assetId: asset.assetId,
    symbol: asset.symbol,
    name: asset.name,
    decimals: asset.decimals,
    standard: asset.standard,
    balanceRaw: asset.balanceRaw,
    balance: asset.balance,
    usdValue: asset.usdValue,
  };
}

export function toChainActivityItem(item: SolActivityItem): ChainActivityItem {
  return { ...item, chainId: SOL_CHAIN_ID };
}

function solPortfolio(portfolio: SolPortfolio): ChainPortfolio {
  return {
    chainId: SOL_CHAIN_ID,
    address: portfolio.address,
    assets: portfolio.assets.map(toChainAsset),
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

function tokenFor(assetId: string): SolTokenConfig | undefined {
  if (assetId === SOL_NATIVE_ASSET_ID) return undefined;
  const token = findSolToken(assetId);
  if (!token) throw new Error('TOKEN_NOT_ALLOWLISTED');
  return token;
}

export class SolChainAdapter implements ChainAdapter {
  readonly metadata: ChainMetadata;
  private readonly options: SolChainAdapterOptions;

  constructor(options: SolChainAdapterOptions = {}) {
    this.options = options;
    this.metadata = {
      id: SOL_CHAIN_ID,
      family: 'solana',
      name: 'Solana',
      nativeSymbol: 'SOL',
      nativeDecimals: 9,
      explorerTxUrl: (txHash: string) => `${SOL_EXPLORER_TX_BASE}${txHash}`,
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
    if (!isValidAddress(address)) throw new Error('INVALID_SOLANA_ADDRESS');
    return solPortfolio(await provider.getPortfolio(address, options));
  }

  async getActivity(
    address: string,
    options: ChainActivityOptions = {},
  ): Promise<ChainActivityItem[]> {
    const provider = this.options.provider;
    if (!provider) throw new Error('READ_PROVIDER_REQUIRED');
    if (!isValidAddress(address)) throw new Error('INVALID_SOLANA_ADDRESS');
    return (await provider.getActivity(address, options)).map(toChainActivityItem);
  }

  async estimateFee(request: ChainTransferRequest): Promise<ChainFeeEstimate> {
    if (!this.options.estimateFee) throw new Error('FEE_ESTIMATOR_REQUIRED');
    if (!isValidAddress(request.to)) throw new Error('INVALID_SOLANA_ADDRESS');
    parseAmount(request.amountRaw);
    tokenFor(request.assetId);
    const estimate = await this.options.estimateFee(request);
    return {
      nativeAssetAmount: BigInt(estimate.feeRaw),
      usdValue: estimate.usdValue,
      breakdown: {
        baseFee: BigInt(estimate.baseFeeRaw),
        ataRent: BigInt(estimate.ataRentRaw),
      },
    };
  }

  async buildTransfer(request: ChainTransferRequest): Promise<ChainTransferDraft> {
    if (!isValidAddress(request.from) || !isValidAddress(request.to)) {
      throw new Error('INVALID_SOLANA_ADDRESS');
    }
    const token = tokenFor(request.assetId);
    const amount = parseAmount(request.amountRaw);
    if (!this.options.accountContext) throw new Error('ACCOUNT_CONTEXT_REQUIRED');
    const context = await this.options.accountContext(request);
    if (!context.recentBlockhash) throw new Error('MISSING_BLOCKHASH');
    const symbol = token?.symbol ?? 'SOL';
    const decimals = token?.decimals ?? 9;
    return {
      chainId: SOL_CHAIN_ID,
      request,
      summary: `Send ${formatUnits(amount, decimals)} ${symbol} on Solana to ${request.to}`,
      context,
    };
  }

  signTransfer(draft: ChainTransferDraft, signer: ChainSigner): Promise<ChainSignedTransfer> {
    if (draft.chainId !== SOL_CHAIN_ID) throw new Error('WRONG_CHAIN');
    const context = draft.context as SolTransferContext | undefined;
    if (!context) throw new Error('MISSING_SOL_CONTEXT');
    const request = draft.request;
    if (!isValidAddress(request.from) || !isValidAddress(request.to)) {
      throw new Error('INVALID_SOLANA_ADDRESS');
    }
    const token = tokenFor(request.assetId);
    const amount = parseAmount(request.amountRaw);

    const instructions: SolInstruction[] = [];
    if (token) {
      const source = deriveAssociatedTokenAddress(request.from, token.mint);
      const destination = deriveAssociatedTokenAddress(request.to, token.mint);
      if (!context.recipientAtaExists) {
        instructions.push(
          createAssociatedTokenAccountIdempotentInstruction(
            request.from,
            destination,
            request.to,
            token.mint,
          ),
        );
      }
      instructions.push(
        splTransferCheckedInstruction(
          source,
          token.mint,
          destination,
          request.from,
          amount,
          token.decimals,
        ),
      );
    } else {
      instructions.push(systemTransferInstruction(request.from, request.to, amount));
    }

    const message = compileMessage({
      payer: request.from,
      blockhash: context.recentBlockhash,
      instructions,
    });
    const result = signer.signDigest(SOL_CHAIN_ID, context.accountIndex ?? 0, message.bytes);
    if (!result.ok) throw new Error(`SIGN_FAILED: ${result.error}`);
    if (result.signature.length !== 64) throw new Error('INVALID_SIGNATURE');
    const serialized = buildSignedTransaction(message, result.signature);
    return Promise.resolve({
      chainId: SOL_CHAIN_ID,
      payload: base64.encode(serialized),
      localHash: base58.encode(result.signature),
      summary: draft.summary,
    });
  }

  async broadcast(signed: ChainSignedTransfer): Promise<ChainBroadcastResult> {
    if (signed.chainId !== SOL_CHAIN_ID) throw new Error('WRONG_CHAIN');
    const broadcast = this.options.broadcastRawTransaction;
    if (!broadcast) throw new Error('BROADCAST_NOT_CONFIGURED');
    const result = await broadcast(signed.payload);
    return {
      txHash: result.signature,
      explorerUrl: `${SOL_EXPLORER_TX_BASE}${result.signature}`,
    };
  }
}

export { SOL_TOKENS };

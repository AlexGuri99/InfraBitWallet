/**
 * @onezerowallet/chain-evm — EVM address, token, transaction and adapter primitives.
 *
 * Pure and network-free: RPC, pricing and explorer access live in services/api so the client
 * bundle never talks to a provider directly (CSP connect-src stays 'self').
 */
export {
  EVM_NETWORKS,
  EVM_NETWORK_IDS,
  EVM_NATIVE_ASSET_ID,
  getEvmNetwork,
  evmNetworkByChainId,
  findEvmToken,
  isEvmNetworkId,
  isPinnedEvmAsset,
  parseEvmChainAssetId,
  toEvmChainAssetId,
} from './networks.js';
export type {
  EvmNetworkId,
  EvmNetworkConfig,
  EvmTokenConfig,
  ParsedEvmAssetId,
} from './networks.js';

export { isValidAddress, normalizeAddress, toChecksumAddress, lowerAddress } from './address.js';

export {
  ERC20_ABI,
  ERC20_TRANSFER_SELECTOR,
  encodeErc20BalanceOf,
  encodeErc20Transfer,
  decodeUint256Result,
  decodeBareUint256,
} from './abi.js';

export { formatUnits, parseUnits, formatUsd } from './format.js';

export {
  NATIVE_TRANSFER_GAS_LIMIT,
  ERC20_TRANSFER_FALLBACK_GAS_LIMIT,
  DEFAULT_PRIORITY_FEE_WEI,
  withGasBuffer,
  computeEip1559Fees,
} from './fees.js';
export type { Eip1559FeeInput, Eip1559Fees } from './fees.js';

export {
  MAX_GAS_LIMIT,
  MAX_FEE_PER_GAS_WEI,
  buildEip1559Transaction,
  serializeUnsignedTransaction,
  transactionDigest,
  applyTransactionSignature,
  transactionHash,
  transferCallData,
} from './transfer.js';
export type { EvmTransactionParams, EvmTransferIntent } from './transfer.js';

export { EvmChainAdapter, EVM_CHAIN_ID, toChainAsset, toChainActivityItem } from './adapter.js';
export type { EvmChainAdapterOptions, EvmTransferContext } from './adapter.js';

export type {
  EvmActivityItem,
  EvmActivityOptions,
  EvmAssetBalance,
  EvmBroadcastResult,
  EvmFeeEstimate,
  EvmFeeEstimateRequest,
  EvmNetworkPortfolio,
  EvmPortfolio,
  EvmReadProvider,
  EvmRequestOptions,
} from './types.js';

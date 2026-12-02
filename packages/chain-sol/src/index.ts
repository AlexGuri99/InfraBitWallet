/**
 * @onezerowallet/chain-sol — Solana address, instruction, transaction and adapter primitives.
 *
 * Pure and network-free: RPC, pricing and explorer access live in services/api so the browser
 * never talks to an external Solana endpoint (CSP connect-src stays 'self').
 */
export {
  SOL_DECIMALS,
  LAMPORTS_PER_SOL,
  SYSTEM_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  WRAPPED_SOL_MINT,
  NATIVE_SOL_PRICE_KEY,
  BASE_FEE_LAMPORTS,
  ATA_RENT_LAMPORTS,
  MAX_TRANSACTION_BYTES,
  SOL_EXPLORER_TX_BASE,
  SOL_TOKENS,
  SOL_NATIVE_ASSET_ID,
  findSolToken,
  isSolMintAllowlisted,
} from './constants.js';
export type { SolTokenConfig } from './constants.js';

export { isValidAddress, decodeAddress, encodeAddress, addressesEqual } from './address.js';

export { findProgramAddress, deriveAssociatedTokenAddress } from './pda.js';
export type { ProgramAddress } from './pda.js';

export {
  systemTransferInstruction,
  createAssociatedTokenAccountIdempotentInstruction,
  splTransferCheckedInstruction,
} from './instructions.js';
export type { SolAccountMeta, SolInstruction } from './instructions.js';

export { compileMessage, serializeTransaction, buildSignedTransaction } from './transaction.js';
export type { SolTransactionRequest, CompiledSolMessage } from './transaction.js';

export { formatUnits, parseUnits, formatUsd } from './format.js';

export { SolChainAdapter, SOL_CHAIN_ID, toChainAsset, toChainActivityItem } from './adapter.js';
export type { SolChainAdapterOptions } from './adapter.js';

export type {
  SolActivityItem,
  SolActivityOptions,
  SolAssetBalance,
  SolBroadcastResult,
  SolFeeEstimate,
  SolFeeEstimateRequest,
  SolPortfolio,
  SolReadProvider,
  SolRequestOptions,
  SolTransferContext,
} from './types.js';

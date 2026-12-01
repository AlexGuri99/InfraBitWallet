/**
 * EIP-1559 transfer construction, digest derivation and signature assembly.
 *
 * The vault signs the 32-byte keccak256 digest of the UNSIGNED serialized transaction and returns
 * r||s||recovery (65 bytes). This module serializes the same unsigned payload for the digest,
 * attaches the signature and re-serializes, so the bytes that go on the wire are exactly the bytes
 * that were signed.
 *
 * Sources:
 * - EIP-1559: https://eips.ethereum.org/EIPS/eip-1559
 * - EIP-2718 typed transactions: https://eips.ethereum.org/EIPS/eip-2718
 * - viem serializeTransaction (MIT): https://viem.sh/docs/utilities/serializeTransaction
 */
import {
  bytesToHex,
  getAddress,
  keccak256,
  serializeTransaction,
  type Hex,
  type TransactionSerializableEIP1559,
} from 'viem';
import { encodeErc20Transfer } from './abi.js';
import { isValidAddress } from './address.js';

/** Upper bound on the gas limit a client will sign (well above any ERC-20 transfer). */
export const MAX_GAS_LIMIT = 5_000_000n;
/** Sanity bound on fee caps: 10,000 gwei. Guards a hostile/buggy fee source. */
export const MAX_FEE_PER_GAS_WEI = 10_000_000_000_000n;

export interface EvmTransactionParams {
  chainId: number;
  nonce: number;
  to: string;
  value: bigint;
  data?: Hex | undefined;
  gas: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
}

function assertParams(params: EvmTransactionParams): void {
  if (!Number.isInteger(params.chainId) || params.chainId <= 0) {
    throw new Error('INVALID_CHAIN_ID');
  }
  if (!Number.isInteger(params.nonce) || params.nonce < 0) throw new Error('INVALID_NONCE');
  if (!isValidAddress(params.to)) throw new Error('INVALID_EVM_ADDRESS');
  if (params.value < 0n) throw new Error('INVALID_AMOUNT');
  if (params.gas <= 0n || params.gas > MAX_GAS_LIMIT) throw new Error('INVALID_GAS_LIMIT');
  if (params.maxFeePerGas <= 0n || params.maxFeePerGas > MAX_FEE_PER_GAS_WEI) {
    throw new Error('INVALID_MAX_FEE');
  }
  if (params.maxPriorityFeePerGas < 0n || params.maxPriorityFeePerGas > params.maxFeePerGas) {
    throw new Error('INVALID_PRIORITY_FEE');
  }
}

/** Build the EIP-1559 transaction object (checksummed recipient). */
export function buildEip1559Transaction(
  params: EvmTransactionParams,
): TransactionSerializableEIP1559 {
  assertParams(params);
  return {
    type: 'eip1559',
    chainId: params.chainId,
    nonce: params.nonce,
    to: getAddress(params.to),
    value: params.value,
    gas: params.gas,
    maxFeePerGas: params.maxFeePerGas,
    maxPriorityFeePerGas: params.maxPriorityFeePerGas,
    ...(params.data !== undefined ? { data: params.data } : {}),
  };
}

/** Unsigned typed-transaction envelope (what the user's signature commits to). */
export function serializeUnsignedTransaction(tx: TransactionSerializableEIP1559): Hex {
  return serializeTransaction(tx);
}

/** 32-byte digest the vault must sign. */
export function transactionDigest(tx: TransactionSerializableEIP1559): Uint8Array {
  return keccak256(serializeUnsignedTransaction(tx), 'bytes');
}

/**
 * Attach a 65-byte r||s||recovery signature and return the signed raw transaction hex.
 * Recovery byte 0/1 is the EIP-1559 `yParity`.
 */
export function applyTransactionSignature(
  tx: TransactionSerializableEIP1559,
  signature: Uint8Array,
): Hex {
  if (!(signature instanceof Uint8Array) || signature.length !== 65) {
    throw new Error('INVALID_SIGNATURE');
  }
  const recovery = signature[64];
  if (recovery !== 0 && recovery !== 1) throw new Error('INVALID_RECOVERY');
  return serializeTransaction(tx, {
    r: bytesToHex(signature.slice(0, 32)),
    s: bytesToHex(signature.slice(32, 64)),
    yParity: recovery,
  });
}

/** Transaction hash of a signed raw transaction. */
export function transactionHash(signedTransaction: Hex): Hex {
  return keccak256(signedTransaction);
}

export interface EvmTransferIntent {
  chainId: number;
  to: string;
  value: bigint;
  /** Set for ERC-20 sends: the token contract. */
  tokenAddress?: string | undefined;
  /** ERC-20 base units. */
  tokenAmount?: bigint | undefined;
}

/**
 * Convert a transfer intent into the `to`/`value`/`data` triple.
 * Native sends move value to the recipient; ERC-20 sends call `transfer` on the token.
 */
export function transferCallData(intent: EvmTransferIntent): {
  to: string;
  value: bigint;
  data?: Hex;
} {
  if (!isValidAddress(intent.to)) throw new Error('INVALID_EVM_ADDRESS');
  if (intent.tokenAddress !== undefined) {
    if (!isValidAddress(intent.tokenAddress)) throw new Error('INVALID_TOKEN_ADDRESS');
    const amount = intent.tokenAmount ?? 0n;
    if (amount <= 0n) throw new Error('INVALID_AMOUNT');
    return {
      to: getAddress(intent.tokenAddress),
      value: 0n,
      data: encodeErc20Transfer(getAddress(intent.to), amount),
    };
  }
  if (intent.value <= 0n) throw new Error('INVALID_AMOUNT');
  return { to: getAddress(intent.to), value: intent.value };
}

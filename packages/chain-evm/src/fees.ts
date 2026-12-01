/**
 * EIP-1559 fee arithmetic. No network access: callers supply the latest base fee and a priority
 * fee estimate from the chain, and this module applies the wallet's policy.
 *
 * Policy: `maxFeePerGas = 2 × baseFee + priorityFee` (headroom for two base-fee increases), with
 * `maxPriorityFeePerGas = priorityFee`. The fee shown before signing is
 * `gasLimit × maxFeePerGas` — the worst case, never an optimistic number.
 */

/** Gas used by a plain value transfer. */
export const NATIVE_TRANSFER_GAS_LIMIT = 21_000n;

/** Fallback when a node cannot estimate an ERC-20 transfer. */
export const ERC20_TRANSFER_FALLBACK_GAS_LIMIT = 65_000n;

/** Fallback priority fee when the node does not expose eth_maxPriorityFeePerGas. */
export const DEFAULT_PRIORITY_FEE_WEI = 1_000_000_000n; // 1 gwei

/** Add a 20% buffer to a node's gas estimate. */
export function withGasBuffer(estimate: bigint): bigint {
  if (estimate <= 0n) throw new Error('INVALID_GAS_ESTIMATE');
  return (estimate * 120n) / 100n;
}

export interface Eip1559FeeInput {
  baseFeePerGas: bigint;
  priorityFeePerGas: bigint;
}

export interface Eip1559Fees {
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
}

export function computeEip1559Fees(input: Eip1559FeeInput): Eip1559Fees {
  const baseFee = input.baseFeePerGas < 0n ? 0n : input.baseFeePerGas;
  const priority = input.priorityFeePerGas < 0n ? 0n : input.priorityFeePerGas;
  return {
    maxFeePerGas: baseFee * 2n + priority,
    maxPriorityFeePerGas: priority,
  };
}

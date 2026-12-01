/**
 * Minimal ERC-20 ABI and calldata helpers.
 *
 * Only the two functions the wallet needs are declared. The `transfer(address,uint256)`
 * selector is a protocol constant (0xa9059cbb) and is asserted in the unit tests.
 */
import { decodeFunctionResult, encodeFunctionData, hexToBigInt, type Hex } from 'viem';

export const ERC20_ABI = [
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: 'balance', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'transfer',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: 'success', type: 'bool' }],
  },
] as const;

/** keccak256("transfer(address,uint256)")[0..4]. */
export const ERC20_TRANSFER_SELECTOR = '0xa9059cbb' as const;

/** Calldata for `transfer(to, amount)`. */
export function encodeErc20Transfer(to: string, amount: bigint): Hex {
  if (amount < 0n) throw new Error('INVALID_AMOUNT');
  return encodeFunctionData({
    abi: ERC20_ABI,
    functionName: 'transfer',
    args: [to as `0x${string}`, amount],
  });
}

/** Calldata for `balanceOf(owner)`. */
export function encodeErc20BalanceOf(owner: string): Hex {
  return encodeFunctionData({
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: [owner as `0x${string}`],
  });
}

/** Decode a `balanceOf` eth_call result (a single uint256). */
export function decodeUint256Result(data: string): bigint {
  if (!/^0x[0-9a-fA-F]*$/.test(data)) throw new Error('INVALID_UINT256_RESULT');
  const decoded = decodeFunctionResult({
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    data: data as Hex,
  });
  return decoded;
}

/** Fallback decode for providers that return a bare 32-byte word. */
export function decodeBareUint256(data: string): bigint {
  if (!/^0x[0-9a-fA-F]{64}$/.test(data)) throw new Error('INVALID_UINT256_RESULT');
  return hexToBigInt(data as Hex);
}

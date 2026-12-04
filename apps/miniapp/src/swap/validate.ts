/**
 * Client-side guards for cross-chain swaps: address format per chain family and provider amount
 * strings (min/max) parsed against the source asset's precision.
 */
import { isValidAddress as isValidEvmAddress } from '@onezerowallet/chain-evm';
import { isValidAddress as isValidSolAddress } from '@onezerowallet/chain-sol';
import { isValidAddress as isValidBtcAddress } from '@onezerowallet/chain-btc';
import { isValidAddress as isValidXrpAddress } from '@onezerowallet/chain-xrp';
import { parseUnits } from '@onezerowallet/chain-evm';
import type { SwapChainKey } from './assets';

/** TON user-friendly (EQ/UQ/kQ/0Q, 48 base64url chars) or raw `workchain:hex64`. */
const TON_USER_FRIENDLY = /^[EUk0][A-Za-z0-9_-]{47}$/;
const TON_RAW = /^-?\d+:[0-9a-fA-F]{64}$/;

export function isValidTonAddress(address: string): boolean {
  return TON_USER_FRIENDLY.test(address) || TON_RAW.test(address);
}

/** True when `address` has a plausible format for `chain`. */
export function isValidAddressForChain(chain: SwapChainKey, address: string): boolean {
  const value = address.trim();
  if (value === '') return false;
  switch (chain) {
    case 'ton':
      return isValidTonAddress(value);
    case 'ethereum':
    case 'base':
    case 'arbitrum':
    case 'bsc':
    case 'polygon':
      return isValidEvmAddress(value);
    case 'solana':
      return isValidSolAddress(value);
    case 'bitcoin':
      return isValidBtcAddress(value);
    case 'xrp':
      return isValidXrpAddress(value);
    default:
      return false;
  }
}

/**
 * Parse a provider-supplied decimal amount (e.g. a `minAmount` string) against an asset's
 * precision. Returns the raw units as a decimal string, or null when the value is not a positive
 * decimal that fits `decimals` (never trust provider strings as input values).
 */
export function parseProviderAmount(value: string, decimals: number): string | null {
  if (!/^\d+(?:\.\d+)?$/.test(value.trim())) return null;
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) return null;
  const raw = parseUnits(value.trim(), decimals);
  if (raw === null || raw <= 0n) return null;
  return raw.toString();
}

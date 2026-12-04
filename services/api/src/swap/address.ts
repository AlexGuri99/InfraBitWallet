/**
 * Per-chain deposit/payout address validation for the cross-chain swap adapter.
 *
 * A swap moves funds to an address the provider hands us (payin) and delivers to an address we
 * hand the provider (payout). Checking the FORMAT of each against its chain family catches the
 * classic failure modes — an EVM address used for an XRP payout, a Tron-style address for TON, a
 * typo'd length — before any funds move. It does not prove the address belongs to the user; the
 * UI shows the full deposit address for a final human check.
 */
import { isValidAddress as isValidEvmAddress } from '@onezerowallet/chain-evm';
import { isValidAddress as isValidSolAddress } from '@onezerowallet/chain-sol';
import { isValidAddress as isValidBtcAddress } from '@onezerowallet/chain-btc';
import { isValidAddress as isValidXrpAddress } from '@onezerowallet/chain-xrp';
import type { SwapChainId } from './assets.js';

/** TON user-friendly (EQ/UQ/kQ/0Q, 48 base64url chars) or raw `workchain:hex64`. */
const TON_USER_FRIENDLY = /^[EUk0][A-Za-z0-9_-]{47}$/;
const TON_RAW = /^-?\d+:[0-9a-fA-F]{64}$/;

export function isValidTonAddress(address: string): boolean {
  return TON_USER_FRIENDLY.test(address) || TON_RAW.test(address);
}

/** True when `address` has a plausible format for `chain`. */
export function isValidAddressForChain(chain: SwapChainId, address: string): boolean {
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

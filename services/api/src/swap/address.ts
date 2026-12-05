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
import { createHash } from 'node:crypto';
import { createBase58check } from '@scure/base';
import type { SwapChainId } from './assets.js';

/** TON user-friendly (EQ/UQ/kQ/0Q, 48 base64url chars) or raw `workchain:hex64`. */
const TON_USER_FRIENDLY = /^[EUk0][A-Za-z0-9_-]{47}$/;
const TON_RAW = /^-?\d+:[0-9a-fA-F]{64}$/;

export function isValidTonAddress(address: string): boolean {
  return TON_USER_FRIENDLY.test(address) || TON_RAW.test(address);
}

/**
 * TRON Base58Check: 0x41 version byte + 20-byte account id + 4-byte double-SHA256 checksum,
 * rendered as a 34-character `T…` string.
 */
const sha256 = (data: Uint8Array): Uint8Array =>
  new Uint8Array(createHash('sha256').update(data).digest());
const tronBase58 = createBase58check(sha256);
export function isValidTronAddress(address: string): boolean {
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) return false;
  try {
    const payload = tronBase58.decode(address);
    return payload.length === 21 && payload[0] === 0x41;
  } catch {
    return false;
  }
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
    case 'tron':
      return isValidTronAddress(value);
    default:
      return false;
  }
}

/**
 * Multichain key derivation on top of the existing SLIP-10 / BIP-32 primitives.
 *
 * Standard paths (all from ONE BIP-39 seed):
 * - TON:  m/44'/607'/{accountIndex}'                 (SLIP-10 Ed25519 — byte-identical to deriveTonKey)
 * - TRON: m/44'/195'/{accountIndex}'/0/0              (BIP-32 secp256k1, kept for the existing session)
 * - EVM:  m/44'/60'/0'/0/{addressIndex}               (BIP-32 secp256k1)
 * - SOL:  m/44'/501'/{accountIndex}'/0'               (SLIP-10 Ed25519)
 * - BTC:  m/84'/0'/0'/0/{addressIndex}                (BIP-84 P2WPKH, BIP-32 secp256k1)
 * - XRP:  m/44'/144'/0'/0/{addressIndex}              (BIP-44, BIP-32 secp256k1)
 *
 * Sources:
 * - SLIP-10 Ed25519: https://github.com/satoshilabs/slips/blob/master/slip-0010.md
 * - SLIP-44 coin types: https://github.com/satoshilabs/slips/blob/master/slip-0044.md
 * - BIP-44: https://github.com/bitcoin/bips/blob/master/bip-0044.mediawiki
 * - BIP-84: https://github.com/bitcoin/bips/blob/master/bip-0084.mediawiki
 * - Solana derivation (m/44'/501'/0'/0', SLIP-10): https://docs.solana.com/wallet-guide/paper-wallet
 * - Trust Wallet Solana vector (fetched 2026-11-30):
 *   https://github.com/trustwallet/wallet-core/blob/master/tests/chains/Solana/TWSolanaAddressTests.cpp
 *
 * Account-type boundary: a `ton-native-only` phrase (TON's own seed scheme) has NO HD tree and
 * therefore supports ONLY TON. Requesting any other chain throws UnsupportedChainForAccountError;
 * this is a deliberate fail-closed boundary, not a missing feature.
 *
 * Key material returned here is module-internal (never exported from the package index). Callers
 * either use withDerivedChainKey(), which zero-fills the private key in `finally`, or zero-fill it
 * themselves immediately after use.
 */
import { HDKey } from '@scure/bip32';
import { ed25519 } from '@noble/curves/ed25519';
import { secp256k1 } from '@noble/curves/secp256k1';
import { ripemd160 } from '@noble/hashes/legacy';
import { sha256 } from '@noble/hashes/sha2';
import { keccak_256 } from '@noble/hashes/sha3';
import { base58, bech32 } from '@scure/base';
import { bytesToHex } from '@noble/hashes/utils';
import { DEFAULT_ACCOUNT_TYPE, type AccountType } from './account-type';
import {
  deriveEvmKey,
  deriveSlip10Node,
  deriveTonKey,
  deriveTronKey,
  type DerivedEvmKey,
  type DerivedTonKey,
  type DerivedTronKey,
} from './derivation';

/** Chains this package can derive keys for today. */
export type DerivableChain = 'ton' | 'tron' | 'evm' | 'sol' | 'btc' | 'xrp';

/** Every chain a BIP-39 multichain account derives (read-only, public metadata). */
export const MULTICHAIN_SUPPORTED_CHAINS: readonly DerivableChain[] = Object.freeze([
  'ton',
  'tron',
  'evm',
  'sol',
  'btc',
  'xrp',
] as const);

/** A TON-native phrase maps to exactly one Ed25519 key: TON and nothing else. */
export const TON_NATIVE_SUPPORTED_CHAINS: readonly DerivableChain[] = Object.freeze([
  'ton',
] as const);

/** The chains an account type can derive. Non-secret: safe to show in public metadata. */
export function supportedChainsForAccountType(accountType: AccountType): readonly DerivableChain[] {
  return accountType === 'ton-native-only'
    ? TON_NATIVE_SUPPORTED_CHAINS
    : MULTICHAIN_SUPPORTED_CHAINS;
}

/** Thrown when a non-TON chain is requested for a `ton-native-only` account. */
export class UnsupportedChainForAccountError extends Error {
  readonly chain: DerivableChain;
  readonly accountType: AccountType;

  constructor(chain: DerivableChain, accountType: AccountType) {
    super(`UNSUPPORTED_CHAIN_FOR_ACCOUNT: ${chain} is not derivable for ${accountType}`);
    this.name = 'UnsupportedChainForAccountError';
    this.chain = chain;
    this.accountType = accountType;
  }
}

interface DerivedKeyBase {
  path: string;
  privateKey: Uint8Array;
}

/** Solana key material. `address` is the base58 Ed25519 public key (the account address). */
export interface DerivedSolKey extends DerivedKeyBase {
  chain: 'sol';
  /** Ed25519 public key, 32 bytes, lowercase hex. */
  publicKeyHex: string;
  /** Base58 address (what the user shares). */
  address: string;
}

/** Bitcoin key material. `address` is a BIP-84 native SegWit (P2WPKH) address. */
export interface DerivedBtcKey extends DerivedKeyBase {
  chain: 'btc';
  /** secp256k1 compressed public key (33 bytes), hex. */
  publicKeyHex: string;
  /** Mainnet bech32 address (bc1…). Testnet uses tb1… and is derived by the BTC adapter later. */
  address: string;
}

/** XRP key material. `hexAddress` is an intermediate form; the r-address is encoded later. */
export interface DerivedXrpKey extends DerivedKeyBase {
  chain: 'xrp';
  /** secp256k1 compressed public key (33 bytes), hex. */
  publicKeyHex: string;
}

export type DerivedMultichainKey =
  DerivedTonKey | DerivedTronKey | DerivedEvmKey | DerivedSolKey | DerivedBtcKey | DerivedXrpKey;

export interface ChainDerivationOptions {
  /** Account type of the sealed wallet. Defaults to `bip39-multichain`. */
  accountType?: AccountType | undefined;
  /** Hardened account index for TON/TRON/SOL. Defaults to 0. */
  accountIndex?: number | undefined;
  /** Non-hardened address index for EVM/BTC/XRP. Defaults to 0. */
  addressIndex?: number | undefined;
}

const MAX_INDEX = 0x7fffffff;

function assertIndex(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0 || value > MAX_INDEX) {
    throw new Error(`INVALID_${name.toUpperCase()}`);
  }
}

function assertChainSupported(chain: DerivableChain, accountType: AccountType): void {
  if (!supportedChainsForAccountType(accountType).includes(chain)) {
    throw new UnsupportedChainForAccountError(chain, accountType);
  }
}

function secp256k1Child(seed: Uint8Array, path: string): Uint8Array {
  const child = HDKey.fromMasterSeed(seed).derive(path);
  if (!child.privateKey) throw new Error(`FAILED_TO_DERIVE_KEY: ${path}`);
  return child.privateKey;
}

/** EVM at the standard address index: m/44'/60'/0'/0/{addressIndex}. */
function deriveEvmAtAddressIndex(seed: Uint8Array, addressIndex: number): DerivedEvmKey {
  if (addressIndex === 0) return deriveEvmKey(seed, 0);
  assertIndex(addressIndex, 'address_index');
  const path = `m/44'/60'/0'/0/${String(addressIndex)}`;
  const privateKey = secp256k1Child(seed, path);
  const hash = keccak_256(secp256k1.getPublicKey(privateKey, false).slice(1));
  return {
    chain: 'evm',
    path,
    privateKey,
    publicKeyHex: bytesToHex(secp256k1.getPublicKey(privateKey, true)),
    rawAddress: `0x${bytesToHex(hash.slice(-20))}`,
  };
}

/** BIP-84 P2WPKH address: bech32(hrp, 0, ripemd160(sha256(compressedPubKey))). */
function p2wpkhAddress(compressedPublicKey: Uint8Array, hrp: 'bc' | 'tb' = 'bc'): string {
  const hash160 = ripemd160(sha256(compressedPublicKey));
  return bech32.encode(hrp, [0, ...bech32.toWords(hash160)]);
}

/** Solana address: base58 of the 32-byte Ed25519 public key. */
function solanaAddress(publicKey: Uint8Array): string {
  return base58.encode(publicKey);
}

/**
 * Derive a key for one chain. Throws UnsupportedChainForAccountError when the account type cannot
 * derive that chain (only `ton-native-only` hits this, and only for non-TON chains).
 */
export function deriveChainKey(
  seed: Uint8Array,
  chain: DerivableChain,
  options: ChainDerivationOptions = {},
): DerivedMultichainKey {
  const accountType = options.accountType ?? DEFAULT_ACCOUNT_TYPE;
  const accountIndex = options.accountIndex ?? 0;
  const addressIndex = options.addressIndex ?? 0;
  assertChainSupported(chain, accountType);

  switch (chain) {
    case 'ton':
      return deriveTonKey(seed, accountIndex, accountType);
    case 'tron':
      assertIndex(accountIndex, 'account_index');
      return deriveTronKey(seed, accountIndex);
    case 'evm':
      return deriveEvmAtAddressIndex(seed, addressIndex);
    case 'sol': {
      assertIndex(accountIndex, 'account_index');
      const path = `m/44'/501'/${String(accountIndex)}'/0'`;
      const { privateKey } = deriveSlip10Node(seed, path);
      const publicKey = ed25519.getPublicKey(privateKey);
      return {
        chain: 'sol',
        path,
        privateKey,
        publicKeyHex: bytesToHex(publicKey),
        address: solanaAddress(publicKey),
      };
    }
    case 'btc': {
      assertIndex(addressIndex, 'address_index');
      const path = `m/84'/0'/0'/0/${String(addressIndex)}`;
      const privateKey = secp256k1Child(seed, path);
      const publicKey = secp256k1.getPublicKey(privateKey, true);
      return {
        chain: 'btc',
        path,
        privateKey,
        publicKeyHex: bytesToHex(publicKey),
        address: p2wpkhAddress(publicKey),
      };
    }
    case 'xrp': {
      assertIndex(addressIndex, 'address_index');
      const path = `m/44'/144'/0'/0/${String(addressIndex)}`;
      const privateKey = secp256k1Child(seed, path);
      return {
        chain: 'xrp',
        path,
        privateKey,
        publicKeyHex: bytesToHex(secp256k1.getPublicKey(privateKey, true)),
      };
    }
  }
}

/**
 * Derive a key, hand it to `fn`, and zero-fill the private key in `finally` even if `fn` throws.
 * This is the preferred entry point for any code that only needs to sign or read a public key.
 */
export async function withDerivedChainKey<T>(
  seed: Uint8Array,
  chain: DerivableChain,
  options: ChainDerivationOptions,
  fn: (key: DerivedMultichainKey) => T | Promise<T>,
): Promise<T> {
  const key = deriveChainKey(seed, chain, options);
  try {
    return await fn(key);
  } finally {
    key.privateKey.fill(0);
  }
}

/** Public-only projection of a derived key. Contains no private key by construction. */
export interface PublicChainKey {
  chain: DerivableChain;
  path: string;
  publicKeyHex: string;
  /** Chain-native address when this module can encode it (SOL/BTC today). */
  address?: string | undefined;
}

/** Derive a public key for one chain and zero-fill the private half before returning. */
export function derivePublicChainKey(
  seed: Uint8Array,
  chain: DerivableChain,
  options: ChainDerivationOptions = {},
): PublicChainKey {
  const key = deriveChainKey(seed, chain, options);
  try {
    return {
      chain: key.chain,
      path: key.path,
      publicKeyHex: key.publicKeyHex,
      ...('address' in key ? { address: key.address } : {}),
    };
  } finally {
    key.privateKey.fill(0);
  }
}

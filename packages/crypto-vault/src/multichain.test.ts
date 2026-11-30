/**
 * Multichain derivation vectors and the account-type boundary.
 *
 * Sources for the published constants:
 * - BIP-84 test vector (fetched 2026-11-30):
 *   https://github.com/bitcoin/bips/blob/master/bip-0084.mediawiki
 *   mnemonic "abandon … about", path m/84'/0'/0'/0/0 -> bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu
 * - Solana (Trust Wallet vectors, fetched 2026-11-30):
 *   https://github.com/trustwallet/wallet-core/blob/master/tests/chains/Solana/TWSolanaAddressTests.cpp
 *   mnemonic "shoot island … above" -> 2bUBiBNZyD29gP1oV6de7nxowMLoDBtopMMTGgMvjG5m.
 *   Trust Wallet derives Solana at m/44'/501'/0' (account only). This package uses the
 *   Phantom/Solflare-standard m/44'/501'/{account}'/0' required by the PR spec, so the published
 *   vector pins the Ed25519 + base58 pipeline at Trust Wallet's path, and the spec path is
 *   cross-checked against Node/OpenSSL (an independent implementation).
 * - EVM/BTC/XRP BIP-32 paths are cross-checked against ethers/viem (independent implementations).
 * - The SLIP-10 Ed25519 primitive itself is pinned by the official SLIP-10 vectors in
 *   vectors.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { Buffer } from 'node:buffer';
import { createHmac, createPrivateKey, createPublicKey } from 'node:crypto';
import { HDNodeWallet } from 'ethers';
import { mnemonicToAccount } from 'viem/accounts';
import { bytesToHex } from '@noble/hashes/utils';
import { base58 } from '@scure/base';
import { ed25519 } from '@noble/curves/ed25519';
import { mnemonicToSeed } from './mnemonic';
import { deriveSlip10Node, deriveTonKey, deriveEvmKey } from './derivation';
import {
  MULTICHAIN_SUPPORTED_CHAINS,
  TON_NATIVE_SUPPORTED_CHAINS,
  UnsupportedChainForAccountError,
  deriveChainKey,
  derivePublicChainKey,
  supportedChainsForAccountType,
  withDerivedChainKey,
  type DerivableChain,
} from './multichain';
import { MNEMONIC_12_ABANDON, MNEMONIC_12_HARDHAT } from './fixtures/mnemonics';

const SOL_MNEMONIC =
  'shoot island position soft burden budget tooth cruel issue economy destroy above';
const SOL_FIRST_ADDRESS = '2bUBiBNZyD29gP1oV6de7nxowMLoDBtopMMTGgMvjG5m';
const BIP84_FIRST_ADDRESS = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';

const abandonSeed = (): Uint8Array => mnemonicToSeed(MNEMONIC_12_ABANDON);

/**
 * Independent Solana address reference: SLIP-10 Ed25519 via Node's HMAC and the public key via
 * OpenSSL (PKCS8 import of the raw 32-byte seed), then base58. Tests only — never shipped.
 */
function referenceSolanaAddress(seed: Uint8Array, path: string): string {
  const hmac = (key: Uint8Array, data: Uint8Array): Uint8Array =>
    new Uint8Array(createHmac('sha512', key).update(data).digest());
  let digest = hmac(new TextEncoder().encode('ed25519 seed'), seed);
  let key = digest.slice(0, 32);
  let chainCode = digest.slice(32, 64);
  for (const segment of path.slice(2).split('/')) {
    if (!segment.endsWith("'")) throw new Error(`hardened derivation only: ${segment}`);
    const index = Number.parseInt(segment.slice(0, -1), 10) + 0x80000000;
    const data = new Uint8Array(37);
    data.set(key, 1);
    new DataView(data.buffer).setUint32(33, index, false);
    digest = hmac(chainCode, data);
    key = digest.slice(0, 32);
    chainCode = digest.slice(32, 64);
  }
  const pkcs8Prefix = Uint8Array.from([
    0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20,
  ]);
  const der = new Uint8Array(pkcs8Prefix.length + 32);
  der.set(pkcs8Prefix);
  der.set(key, pkcs8Prefix.length);
  const privateKey = createPrivateKey({ key: Buffer.from(der), format: 'der', type: 'pkcs8' });
  const spki = createPublicKey(privateKey).export({ format: 'der', type: 'spki' });
  return base58.encode(new Uint8Array(spki).slice(-32));
}

describe('multichain: supportedChains metadata', () => {
  it('a bip39-multichain account derives every supported chain', () => {
    expect(supportedChainsForAccountType('bip39-multichain')).toEqual(MULTICHAIN_SUPPORTED_CHAINS);
    expect(MULTICHAIN_SUPPORTED_CHAINS).toEqual(['ton', 'tron', 'evm', 'sol', 'btc', 'xrp']);
  });

  it('a ton-native-only account is restricted to TON', () => {
    expect(supportedChainsForAccountType('ton-native-only')).toEqual(TON_NATIVE_SUPPORTED_CHAINS);
    expect(TON_NATIVE_SUPPORTED_CHAINS).toEqual(['ton']);
  });

  it('the exported lists are frozen (read-only)', () => {
    expect(Object.isFrozen(MULTICHAIN_SUPPORTED_CHAINS)).toBe(true);
    expect(Object.isFrozen(TON_NATIVE_SUPPORTED_CHAINS)).toBe(true);
  });
});

describe('multichain: TON stays byte-identical', () => {
  it.each([MNEMONIC_12_ABANDON, MNEMONIC_12_HARDHAT])(
    'deriveChainKey(ton) equals the live deriveTonKey for fixture %#',
    (mnemonic) => {
      const seed = mnemonicToSeed(mnemonic);
      const live = deriveTonKey(seed, 0);
      const multi = deriveChainKey(seed, 'ton');
      expect(multi.chain).toBe('ton');
      expect(multi.path).toBe(live.path);
      expect(bytesToHex(multi.privateKey)).toBe(bytesToHex(live.privateKey));
      expect(multi.publicKeyHex).toBe(live.publicKeyHex);
    },
  );
});

describe("multichain: EVM m/44'/60'/0'/0/{index}", () => {
  it('index 0 matches the published Hardhat account and viem', () => {
    const seed = mnemonicToSeed(MNEMONIC_12_HARDHAT);
    const key = deriveChainKey(seed, 'evm');
    expect(key.path).toBe("m/44'/60'/0'/0/0");
    expect(key.chain === 'evm' ? key.rawAddress : '').toBe(
      mnemonicToAccount(MNEMONIC_12_HARDHAT).address.toLowerCase(),
    );
  });

  it('index 1 follows the standard address index, not the account index', () => {
    const seed = mnemonicToSeed(MNEMONIC_12_HARDHAT);
    const key = deriveChainKey(seed, 'evm', { addressIndex: 1 });
    expect(key.path).toBe("m/44'/60'/0'/0/1");
    expect(key.chain === 'evm' ? key.rawAddress : '').toBe(
      mnemonicToAccount(MNEMONIC_12_HARDHAT, { addressIndex: 1 }).address.toLowerCase(),
    );
    // The legacy account-index helper is a different derivation for index > 0.
    expect(bytesToHex(key.privateKey)).not.toBe(bytesToHex(deriveEvmKey(seed, 1).privateKey));
  });
});

describe("multichain: Solana m/44'/501'/{account}'/0'", () => {
  it("the published Trust Wallet vector pins the Ed25519 + base58 pipeline at Trust Wallet's path", () => {
    const seed = mnemonicToSeed(SOL_MNEMONIC);
    const node = deriveSlip10Node(seed, "m/44'/501'/0'");
    expect(base58.encode(ed25519.getPublicKey(node.privateKey))).toBe(SOL_FIRST_ADDRESS);
  });

  it('the spec path matches an independent Node/OpenSSL derivation', () => {
    const seed = mnemonicToSeed(SOL_MNEMONIC);
    const key = deriveChainKey(seed, 'sol');
    expect(key.path).toBe("m/44'/501'/0'/0'");
    expect(key.chain === 'sol' ? key.address : '').toBe(
      referenceSolanaAddress(seed, "m/44'/501'/0'/0'"),
    );
  });

  it('is deterministic and index-sensitive', () => {
    const seed = abandonSeed();
    const a = deriveChainKey(seed, 'sol');
    const b = deriveChainKey(seed, 'sol');
    const c = deriveChainKey(seed, 'sol', { accountIndex: 1 });
    expect(a.publicKeyHex).toBe(b.publicKeyHex);
    expect(a.publicKeyHex).not.toBe(c.publicKeyHex);
    expect(c.path).toBe("m/44'/501'/1'/0'");
  });
});

describe("multichain: Bitcoin BIP-84 m/84'/0'/0'/0/{index}", () => {
  it('matches the BIP-84 published first receiving address', () => {
    const key = deriveChainKey(abandonSeed(), 'btc');
    expect(key.path).toBe("m/84'/0'/0'/0/0");
    expect(key.chain === 'btc' ? key.address : '').toBe(BIP84_FIRST_ADDRESS);
  });

  it('public key matches ethers at the same path', () => {
    const key = deriveChainKey(abandonSeed(), 'btc', { addressIndex: 2 });
    const reference = HDNodeWallet.fromPhrase(MNEMONIC_12_ABANDON, '', "m/84'/0'/0'/0/2");
    expect(key.publicKeyHex).toBe(reference.publicKey.replace(/^0x/, ''));
  });
});

describe("multichain: XRP m/44'/144'/0'/0/{index}", () => {
  it('public key matches ethers at the same path', () => {
    for (const index of [0, 1]) {
      const key = deriveChainKey(abandonSeed(), 'xrp', { addressIndex: index });
      const reference = HDNodeWallet.fromPhrase(
        MNEMONIC_12_ABANDON,
        '',
        `m/44'/144'/0'/0/${String(index)}`,
      );
      expect(key.path).toBe(`m/44'/144'/0'/0/${String(index)}`);
      expect(key.publicKeyHex).toBe(reference.publicKey.replace(/^0x/, ''));
    }
  });
});

describe('multichain: ton-native-only boundary fails closed', () => {
  const nonTon: DerivableChain[] = ['tron', 'evm', 'sol', 'btc', 'xrp'];

  it.each(nonTon)('rejects %s with UnsupportedChainForAccountError', (chain) => {
    expect(() => deriveChainKey(abandonSeed(), chain, { accountType: 'ton-native-only' })).toThrow(
      UnsupportedChainForAccountError,
    );
    try {
      deriveChainKey(abandonSeed(), chain, { accountType: 'ton-native-only' });
    } catch (error) {
      expect(error).toBeInstanceOf(UnsupportedChainForAccountError);
      expect((error as UnsupportedChainForAccountError).chain).toBe(chain);
      expect((error as UnsupportedChainForAccountError).accountType).toBe('ton-native-only');
    }
  });

  it('still derives TON for a ton-native-only account', () => {
    const key = deriveChainKey(abandonSeed(), 'ton', { accountType: 'ton-native-only' });
    expect(key.chain).toBe('ton');
    expect(key.path).toBe('ton-native');
  });
});

describe('multichain: zeroization', () => {
  it('withDerivedChainKey zero-fills the private key after the callback', async () => {
    const seed = abandonSeed();
    let captured: Uint8Array | null = null;
    await withDerivedChainKey(seed, 'sol', {}, (key) => {
      captured = key.privateKey;
      expect(key.privateKey.some((byte) => byte !== 0)).toBe(true);
    });
    expect(captured).not.toBeNull();
    const bytes = captured as Uint8Array | null;
    expect(bytes?.every((byte) => byte === 0)).toBe(true);
  });

  it('withDerivedChainKey zero-fills even when the callback throws', async () => {
    let captured: Uint8Array | null = null;
    await expect(
      withDerivedChainKey(abandonSeed(), 'btc', {}, (key) => {
        captured = key.privateKey;
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const bytes = captured as Uint8Array | null;
    expect(bytes?.every((byte) => byte === 0)).toBe(true);
  });

  it('derivePublicChainKey returns no private key', () => {
    const pub = derivePublicChainKey(abandonSeed(), 'btc');
    expect(Object.keys(pub).sort()).toEqual(['address', 'chain', 'path', 'publicKeyHex']);
    expect(JSON.stringify(pub)).not.toMatch(/"privateKey"/);
  });
});

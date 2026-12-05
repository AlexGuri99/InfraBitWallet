/**
 * TRON signing inside the sealed vault: a TRX transfer and a TRC-20 transfer are built like the
 * API builds them (txID + raw_data_hex), signed with the derived m/44'/195'/0'/0/0 key, and the
 * resulting 65-byte signature is verified against the derived public key.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { secp256k1 } from '@noble/curves/secp256k1';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { VaultManager } from './vault-manager';
import { InMemoryStorage } from './storage';
import { lockSession } from './session';
import { deriveTronKey } from './derivation';
import { mnemonicToSeed } from './mnemonic';
import { MNEMONIC_12_HARDHAT } from './fixtures/mnemonics';

const FAST = { argon2TimeCost: 2, argon2MemoryCost: 19456, argon2Parallelism: 1 };
const PASS = '2580';

async function unlocked(): Promise<VaultManager> {
  const manager = new VaultManager({ sealStorage: new InMemoryStorage(), config: FAST });
  const imported = await manager.importWallet(MNEMONIC_12_HARDHAT, PASS);
  expect(imported.ok).toBe(true);
  expect((await manager.unlock(PASS)).success).toBe(true);
  return manager;
}

/** Minimal protobuf-ish payload; the vault never parses it, it signs the txID. */
const RAW_DATA_HEX = '0a02a1b21a0fe8690e4304207e8b9c10a1';

function transaction(): { txID: string; raw_data_hex: string; visible: boolean } {
  const raw_data_hex = RAW_DATA_HEX;
  const txID = bytesToHex(sha256(hexToBytes(raw_data_hex)));
  return { txID, raw_data_hex, visible: true };
}

function verifySignature(signatureHex: string, txIdHex: string, addressHex: string): boolean {
  const sig = hexToBytes(signatureHex);
  expect(sig).toHaveLength(65);
  // TRON uses v = 27/28 on top of the recovery id.
  const recovery = (sig[64] ?? 0) - 27;
  expect([0, 1]).toContain(recovery);
  /* eslint-disable @typescript-eslint/no-deprecated -- compact/recovery helpers are still shipped
     by this @noble/curves version; the test only needs them to verify the signature. */
  const signature = secp256k1.Signature.fromCompact(sig.slice(0, 64)).addRecoveryBit(recovery);
  const publicKey = signature.recoverPublicKey(hexToBytes(txIdHex)).toRawBytes(true);
  /* eslint-enable @typescript-eslint/no-deprecated */
  return bytesToHex(publicKey) === addressHex;
}

afterEach(() => {
  lockSession();
});

describe('vault TRON signing', () => {
  it('signs a native TRX transfer with the derived key', async () => {
    const manager = await unlocked();
    const session = manager.getSession();
    const info = session?.getPublicInfo(0);
    if (!session || !info) throw new Error('no session');

    const result = session.signTronTransaction(0, transaction());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.signed.signature).toHaveLength(1);
    expect(result.signed.txID).toBe(transaction().txID);

    const seed = mnemonicToSeed(MNEMONIC_12_HARDHAT);
    const key = deriveTronKey(seed, 0);
    try {
      expect(
        verifySignature(result.signed.signature[0] ?? '', transaction().txID, key.publicKeyHex),
      ).toBe(true);
    } finally {
      key.privateKey.fill(0);
      seed.fill(0);
    }
  });

  it('signs a TRC-20 transfer payload identically (same key, different txID)', async () => {
    const manager = await unlocked();
    const session = manager.getSession();
    if (!session) throw new Error('no session');

    const trc20Raw = '0a02b1c31a0fe8690e4304208e8b9c10a2f102';
    const txId = bytesToHex(sha256(hexToBytes(trc20Raw)));
    const result = session.signTronTransaction(0, { txID: txId, raw_data_hex: trc20Raw });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const seed = mnemonicToSeed(MNEMONIC_12_HARDHAT);
    const key = deriveTronKey(seed, 0);
    try {
      expect(verifySignature(result.signed.signature[0] ?? '', txId, key.publicKeyHex)).toBe(true);
    } finally {
      key.privateKey.fill(0);
      seed.fill(0);
    }
  });

  it('rejects malformed transactions and a locked vault', async () => {
    const manager = await unlocked();
    const session = manager.getSession();
    if (!session) throw new Error('no session');
    expect(session.signTronTransaction(0, { txID: 'nope', raw_data_hex: 'zz' })).toEqual({
      ok: false,
      error: 'invalid_transaction',
    });
    lockSession();
    expect(session.signTronTransaction(0, transaction())).toEqual({
      ok: false,
      error: 'locked',
    });
  });
});

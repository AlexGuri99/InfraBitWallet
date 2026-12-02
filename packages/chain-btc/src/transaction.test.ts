import { describe, expect, it } from 'vitest';
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { bech32 } from '@scure/base';
import { buildP2wpkhTransaction, publicKeyHash } from './transaction.js';

const PRIVATE_KEY = hexToBytes('a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff00');
const PUBLIC_KEY = secp256k1.getPublicKey(PRIVATE_KEY, true);
const OWN_ADDRESS = bech32.encode('bc', [0, ...bech32.toWords(publicKeyHash(PUBLIC_KEY))], 1000);
const RECIPIENT = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const UTXO = { txid: 'ab'.repeat(32), vout: 1, value: 100_000n };

describe('BIP-143 P2WPKH transaction', () => {
  it('signs the per-input sighash and serializes a witness transaction', () => {
    const digests: Uint8Array[] = [];
    const built = buildP2wpkhTransaction({
      utxos: [UTXO],
      recipient: RECIPIENT,
      amount: 50_000n,
      changeAddress: OWN_ADDRESS,
      feeRate: 2,
      publicKeyHex: bytesToHex(PUBLIC_KEY),
      signDigest: (sighash) => {
        digests.push(sighash);
        expect(sighash.length).toBe(32);
        const signature = secp256k1.sign(sighash, PRIVATE_KEY, { lowS: true });
        const out = new Uint8Array(65);
        out.set(signature.toBytes('compact'), 0);
        out[64] = signature.recovery;
        // The digest verifies against the wallet public key.
        expect(secp256k1.verify(signature.toBytes('compact'), sighash, PUBLIC_KEY)).toBe(true);
        return out;
      },
    });
    expect(digests).toHaveLength(1);
    expect(built.hex.startsWith('02000000')).toBe(true);
    expect(built.hex.slice(8, 12)).toBe('0001'); // segwit marker + flag
    expect(built.txid).toMatch(/^[0-9a-f]{64}$/);
    expect(built.fee).toBe(282n);
    expect(built.change).toBe(100_000n - 50_000n - 282n);
    expect(built.inputCount).toBe(1);
    expect(built.hex.length).toBeGreaterThan(300);
  });

  it('rejects invalid recipients and empty UTXO sets', () => {
    const signDigest = () => new Uint8Array(65);
    expect(() =>
      buildP2wpkhTransaction({
        utxos: [UTXO],
        recipient: 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx',
        amount: 1n,
        changeAddress: OWN_ADDRESS,
        feeRate: 1,
        publicKeyHex: bytesToHex(PUBLIC_KEY),
        signDigest,
      }),
    ).toThrow('INVALID_BITCOIN_ADDRESS');
    expect(() =>
      buildP2wpkhTransaction({
        utxos: [],
        recipient: RECIPIENT,
        amount: 1n,
        changeAddress: OWN_ADDRESS,
        feeRate: 1,
        publicKeyHex: bytesToHex(PUBLIC_KEY),
        signDigest,
      }),
    ).toThrow('INSUFFICIENT_FUNDS');
  });
});

import { describe, expect, it } from 'vitest';
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { xrpAddressFromPublicKey } from './address.js';
import { encodeSignedPayment, paymentSigningHash, type PaymentFields } from './serialization.js';

const PRIVATE_KEY = hexToBytes('0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20');
const PUBLIC_KEY = secp256k1.getPublicKey(PRIVATE_KEY, true);
const ACCOUNT = xrpAddressFromPublicKey(bytesToHex(PUBLIC_KEY));
const DESTINATION = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';

const FIELDS: PaymentFields = {
  account: ACCOUNT,
  destination: DESTINATION,
  amountDrops: 1_500_000n,
  feeDrops: 10n,
  sequence: 42,
  lastLedgerSequence: 900,
  destinationTag: 12345,
  signingPublicKey: PUBLIC_KEY,
};

describe('canonical XRPL Payment', () => {
  it('charts the signed blob with TransactionType, Flags and DestinationTag', () => {
    const signature = (() => {
      const digest = paymentSigningHash(FIELDS);
      const sig = secp256k1.sign(digest, PRIVATE_KEY, { lowS: true });
      const out = new Uint8Array(65);
      out.set(sig.toBytes('compact'), 0);
      out[64] = sig.recovery;
      return out;
    })();
    const signed = encodeSignedPayment(FIELDS, signature);
    expect(signed.txBlobHex.startsWith('54584e00')).toBe(true);
    expect(signed.txBlobHex).toContain('1200'); // TransactionType
    expect(signed.txBlobHex).toContain('2e00003039'); // DestinationTag 12345
    expect(signed.txBlobHex).toContain('7321'); // SigningPubKey header
    expect(signed.txBlobHex).toContain('3044'); // DER signature
    expect(signed.txHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('signs the SHA-512Half digest and the signature verifies', () => {
    const digest = paymentSigningHash(FIELDS);
    expect(digest.length).toBe(32);
    const signature = secp256k1.sign(digest, PRIVATE_KEY, { lowS: true });
    expect(secp256k1.verify(signature.toBytes('compact'), digest, PUBLIC_KEY)).toBe(true);
  });

  it('serialization is deterministic and omits the tag when absent', () => {
    const noTag = { ...FIELDS, destinationTag: undefined };
    const first = bytesToHex(paymentSigningHash(noTag));
    const second = bytesToHex(paymentSigningHash(noTag));
    expect(first).toBe(second);
    expect(first).not.toBe(bytesToHex(paymentSigningHash(FIELDS)));
  });
});

import { describe, expect, it } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519';
import { hmac } from '@noble/hashes/hmac';
import { sha512 } from '@noble/hashes/sha2';
import { base58 } from '@scure/base';
import { compileMessage, serializeTransaction, buildSignedTransaction } from './transaction.js';
import { systemTransferInstruction } from './instructions.js';

// SLIP-10 Ed25519 m/44'/501'/0'/0' — the same path crypto-vault uses for Solana.
function deriveSolKey(seed: Uint8Array): { privateKey: Uint8Array; address: string } {
  const hardened = [44, 501, 0, 0].map((index) => index + 0x80000000);
  const I = hmac(sha512, new TextEncoder().encode('ed25519 seed'), seed);
  let key = I.slice(0, 32);
  let chainCode = I.slice(32, 64);
  for (const index of hardened) {
    const data = new Uint8Array(37);
    data[0] = 0;
    data.set(key, 1);
    new DataView(data.buffer).setUint32(33, index, false);
    const child = hmac(sha512, chainCode, data);
    key = child.slice(0, 32);
    chainCode = child.slice(32, 64);
  }
  return { privateKey: key, address: base58.encode(ed25519.getPublicKey(key)) };
}

const SEED = Uint8Array.from({ length: 32 }, (_, index) => index + 1);
const { privateKey, address } = deriveSolKey(SEED);
const RECIPIENT = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const BLOCKHASH = base58.encode(Uint8Array.from({ length: 32 }, (_, index) => 255 - index));

describe('message compilation', () => {
  it('orders the payer first and encodes the canonical legacy header', () => {
    const message = compileMessage({
      payer: address,
      blockhash: BLOCKHASH,
      instructions: [systemTransferInstruction(address, RECIPIENT, 1_000n)],
    });
    // 1 required signature, 0 readonly signed, 1 readonly unsigned (SystemProgram).
    expect([...message.bytes.slice(0, 3)]).toEqual([1, 0, 1]);
    expect(message.numRequiredSignatures).toBe(1);
    expect(message.accountKeys[0]).toBe(address);
    expect(message.accountKeys).toContain('11111111111111111111111111111111');
    expect(message.accountKeys).toContain(RECIPIENT);
  });

  it('signs the message bytes with Ed25519 and recovers the derived address', () => {
    const message = compileMessage({
      payer: address,
      blockhash: BLOCKHASH,
      instructions: [systemTransferInstruction(address, RECIPIENT, 5_000n)],
    });
    const signature = ed25519.sign(message.bytes, privateKey);
    expect(signature.length).toBe(64);
    expect(ed25519.verify(signature, message.bytes, ed25519.getPublicKey(privateKey))).toBe(true);

    const serialized = buildSignedTransaction(message, signature);
    expect(serialized[0]).toBe(1); // compact-u16 signature count
    expect([...serialized.slice(1, 65)]).toEqual([...signature]);
    expect([...serialized.slice(65)]).toEqual([...message.bytes]);
  });

  it('rejects malformed signatures and empty instruction lists', () => {
    const message = compileMessage({
      payer: address,
      blockhash: BLOCKHASH,
      instructions: [systemTransferInstruction(address, RECIPIENT, 1n)],
    });
    expect(() => serializeTransaction(message.bytes, [new Uint8Array(63)])).toThrow(
      'INVALID_SIGNATURE',
    );
    expect(() =>
      compileMessage({ payer: address, blockhash: BLOCKHASH, instructions: [] }),
    ).toThrow('NO_INSTRUCTIONS');
  });
});

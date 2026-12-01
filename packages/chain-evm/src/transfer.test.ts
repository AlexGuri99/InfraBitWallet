import { describe, expect, it } from 'vitest';
import { secp256k1 } from '@noble/curves/secp256k1';
import { keccak_256 } from '@noble/hashes/sha3';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { parseTransaction, recoverTransactionAddress } from 'viem';
import {
  applyTransactionSignature,
  buildEip1559Transaction,
  serializeUnsignedTransaction,
  transactionDigest,
  transactionHash,
  transferCallData,
} from './transfer.js';

// Publicly known test key (Hardhat account #0). Testnet/test-only; never funded.
const TEST_PRIVATE_KEY = hexToBytes(
  'ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
);
const TEST_ADDRESS = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const RECIPIENT = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';

function addressFromPrivateKey(privateKey: Uint8Array): string {
  const publicKey = secp256k1.getPublicKey(privateKey, false).slice(1);
  return `0x${bytesToHex(keccak_256(publicKey).slice(-20))}`;
}

function signDigest(digest: Uint8Array): Uint8Array {
  const signature = secp256k1.sign(digest, TEST_PRIVATE_KEY, { lowS: true });
  const out = new Uint8Array(65);
  out.set(signature.toBytes('compact'), 0);
  out[64] = signature.recovery;
  return out;
}

const BASE_TX = {
  chainId: 8453,
  nonce: 7,
  to: RECIPIENT,
  value: 1_000_000_000_000_000n,
  gas: 21_000n,
  maxFeePerGas: 30_000_000_000n,
  maxPriorityFeePerGas: 1_000_000_000n,
} as const;

describe('EIP-1559 transfer serialization', () => {
  it('serializes a typed transaction with a 0x02 envelope', () => {
    const tx = buildEip1559Transaction(BASE_TX);
    const unsigned = serializeUnsignedTransaction(tx);
    expect(unsigned.startsWith('0x02')).toBe(true);
    const parsed = parseTransaction(unsigned);
    expect(parsed.chainId).toBe(8453);
    expect(parsed.nonce).toBe(7);
    expect(parsed.value).toBe(1_000_000_000_000_000n);
    expect(parsed.gas).toBe(21_000n);
  });

  it('produces a 32-byte digest that is keccak256 of the unsigned payload', () => {
    const tx = buildEip1559Transaction(BASE_TX);
    const digest = transactionDigest(tx);
    expect(digest.length).toBe(32);
    expect(bytesToHex(digest)).toBe(
      bytesToHex(keccak_256(hexToBytes(serializeUnsignedTransaction(tx).slice(2)))),
    );
  });

  it('recovers the signer address from the signed transaction', async () => {
    expect(addressFromPrivateKey(TEST_PRIVATE_KEY).toLowerCase()).toBe(TEST_ADDRESS.toLowerCase());
    const tx = buildEip1559Transaction(BASE_TX);
    const signed = applyTransactionSignature(tx, signDigest(transactionDigest(tx)));
    const recovered = await recoverTransactionAddress({
      serializedTransaction: signed as `0x02${string}`,
    });
    expect(recovered).toBe(TEST_ADDRESS);
    expect(transactionHash(signed)).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it('rejects malformed signatures', () => {
    const tx = buildEip1559Transaction(BASE_TX);
    expect(() => applyTransactionSignature(tx, new Uint8Array(64))).toThrow('INVALID_SIGNATURE');
    const badRecovery = new Uint8Array(65);
    badRecovery[64] = 9;
    expect(() => applyTransactionSignature(tx, badRecovery)).toThrow('INVALID_RECOVERY');
  });

  it('rejects unsafe fee and gas values', () => {
    expect(() => buildEip1559Transaction({ ...BASE_TX, gas: 0n })).toThrow('INVALID_GAS_LIMIT');
    expect(() => buildEip1559Transaction({ ...BASE_TX, gas: 10_000_000n })).toThrow(
      'INVALID_GAS_LIMIT',
    );
    expect(() => buildEip1559Transaction({ ...BASE_TX, maxFeePerGas: 0n })).toThrow(
      'INVALID_MAX_FEE',
    );
    expect(() =>
      buildEip1559Transaction({
        ...BASE_TX,
        maxPriorityFeePerGas: 40_000_000_000n,
      }),
    ).toThrow('INVALID_PRIORITY_FEE');
  });
});

describe('transferCallData', () => {
  it('builds a native value transfer', () => {
    const call = transferCallData({ chainId: 1, to: RECIPIENT, value: 5n });
    expect(call.to).toBe(RECIPIENT);
    expect(call.value).toBe(5n);
    expect(call.data).toBeUndefined();
  });

  it('builds an ERC-20 transfer call', () => {
    const token = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
    const call = transferCallData({
      chainId: 1,
      to: RECIPIENT,
      value: 0n,
      tokenAddress: token,
      tokenAmount: 2_500_000n,
    });
    expect(call.to).toBe(token);
    expect(call.value).toBe(0n);
    expect(call.data?.startsWith('0xa9059cbb')).toBe(true);
  });

  it('rejects zero and invalid amounts', () => {
    expect(() => transferCallData({ chainId: 1, to: RECIPIENT, value: 0n })).toThrow(
      'INVALID_AMOUNT',
    );
    expect(() =>
      transferCallData({
        chainId: 1,
        to: RECIPIENT,
        value: 0n,
        tokenAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
        tokenAmount: 0n,
      }),
    ).toThrow('INVALID_AMOUNT');
  });
});

import { describe, expect, it } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519';
import { hmac } from '@noble/hashes/hmac';
import { sha512 } from '@noble/hashes/sha2';
import { base58, base64 } from '@scure/base';
import type { ChainSigner } from '@onezerowallet/core';
import { SolChainAdapter, type SolChainAdapterOptions } from './adapter.js';
import { SOL_TOKENS } from './constants.js';
import type { SolFeeEstimate, SolPortfolio } from './types.js';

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

const SEED = Uint8Array.from({ length: 32 }, (_, index) => index + 100);
const { privateKey, address } = deriveSolKey(SEED);
const RECIPIENT = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const USDC = SOL_TOKENS[0]?.mint ?? '';
const BLOCKHASH = base58.encode(Uint8Array.from({ length: 32 }, (_, index) => index + 7));

const signer: ChainSigner = {
  signDigest(chainId, accountIndex, digest) {
    if (chainId !== 'sol' || accountIndex !== 0) return { ok: false, error: 'invalid_chain' };
    return { ok: true, signature: ed25519.sign(digest, privateKey) };
  },
};

const portfolio: SolPortfolio = {
  address,
  assets: [
    {
      assetId: 'native',
      symbol: 'SOL',
      name: 'Solana',
      decimals: 9,
      standard: 'native',
      balanceRaw: '1500000000',
      balance: '1.5',
      priceUsd: 20,
      usdValue: 30,
      pinned: true,
    },
  ],
  totalUsd: 30,
  updatedAt: 1,
};

const estimate: SolFeeEstimate = {
  recentBlockhash: BLOCKHASH,
  lastValidBlockHeight: 100,
  baseFeeRaw: '5000',
  ataRentRaw: '0',
  feeRaw: '5000',
  requiresAtaCreation: false,
  nativeSymbol: 'SOL',
  usdValue: 0.0001,
};

function makeAdapter(overrides: SolChainAdapterOptions = {}): SolChainAdapter {
  return new SolChainAdapter({
    provider: {
      getPortfolio: () => Promise.resolve(portfolio),
      getActivity: () => Promise.resolve([]),
    },
    estimateFee: () => Promise.resolve(estimate),
    broadcastRawTransaction: () =>
      Promise.resolve({ signature: base58.encode(new Uint8Array(64).fill(9)) }),
    accountContext: () => ({ recentBlockhash: BLOCKHASH, recipientAtaExists: false }),
    ...overrides,
  });
}

interface Compact {
  value: number;
  size: number;
}

function readCompact(bytes: Uint8Array, offset: number): Compact {
  let index = offset;
  let value = 0;
  let shift = 0;
  for (;;) {
    const byte = bytes[index];
    if (byte === undefined) throw new Error('EOF');
    index += 1;
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) break;
    shift += 7;
  }
  return { value, size: index - offset };
}

/** Read the instruction count from a legacy message (header + accounts + blockhash). */
function instructionCount(message: Uint8Array): number {
  let offset = 3;
  const accounts = readCompact(message, offset);
  offset += accounts.size + accounts.value * 32 + 32;
  return readCompact(message, offset).value;
}

function decodeSigned(payload: string): { signature: Uint8Array; message: Uint8Array } {
  const bytes = base64.decode(payload);
  const count = readCompact(bytes, 0);
  expect(count.value).toBe(1);
  const signature = bytes.slice(count.size, count.size + 64);
  return { signature, message: bytes.slice(count.size + 64) };
}

describe('SolChainAdapter', () => {
  it('reports Solana metadata', () => {
    const adapter = makeAdapter();
    expect(adapter.metadata.id).toBe('sol');
    expect(adapter.metadata.family).toBe('solana');
    expect(adapter.metadata.nativeSymbol).toBe('SOL');
    expect(adapter.metadata.capabilities.swap).toBe(false);
  });

  it('validates Base58 addresses', () => {
    const adapter = makeAdapter();
    expect(adapter.validateAddress(address)).toEqual({
      valid: true,
      normalized: address,
      warnings: [],
    });
    expect(adapter.validateAddress('0x1234').valid).toBe(false);
  });

  it('fails closed without providers', async () => {
    const bare = new SolChainAdapter();
    await expect(bare.getPortfolio(address)).rejects.toThrow('READ_PROVIDER_REQUIRED');
    await expect(bare.getActivity(address)).rejects.toThrow('READ_PROVIDER_REQUIRED');
    await expect(
      bare.estimateFee({ from: address, to: RECIPIENT, amountRaw: '1', assetId: 'native' }),
    ).rejects.toThrow('FEE_ESTIMATOR_REQUIRED');
    await expect(
      bare.buildTransfer({ from: address, to: RECIPIENT, amountRaw: '1', assetId: 'native' }),
    ).rejects.toThrow('ACCOUNT_CONTEXT_REQUIRED');
  });

  it('maps the portfolio into the chain-agnostic shape', async () => {
    const result = await makeAdapter().getPortfolio(address);
    expect(result.chainId).toBe('sol');
    expect(result.assets[0]?.assetId).toBe('native');
    expect(result.totalUsd).toBe(30);
  });

  it('signs a native SOL transfer that verifies against the derived address', async () => {
    const adapter = makeAdapter();
    const request = { from: address, to: RECIPIENT, amountRaw: '1000000', assetId: 'native' };
    const draft = await adapter.buildTransfer(request);
    expect(draft.summary).toBe(`Send 0.001 SOL on Solana to ${RECIPIENT}`);
    const signed = await adapter.signTransfer(draft, signer);
    const { signature, message } = decodeSigned(signed.payload);
    expect(ed25519.verify(signature, message, ed25519.getPublicKey(privateKey))).toBe(true);
    expect(signed.localHash).toBe(base58.encode(signature));
    expect(instructionCount(message)).toBe(1);
  });

  it('prepends idempotent ATA creation only when the recipient lacks one', async () => {
    const request = { from: address, to: RECIPIENT, amountRaw: '1000000', assetId: USDC };

    const needsAta = makeAdapter();
    const without = await needsAta.signTransfer(await needsAta.buildTransfer(request), signer);
    expect(instructionCount(decodeSigned(without.payload).message)).toBe(2);

    const hasAta = makeAdapter({
      accountContext: () => ({ recentBlockhash: BLOCKHASH, recipientAtaExists: true }),
    });
    const withAta = await hasAta.signTransfer(await hasAta.buildTransfer(request), signer);
    expect(instructionCount(decodeSigned(withAta.payload).message)).toBe(1);
  });

  it('rejects tokens outside the curated allowlist', async () => {
    await expect(
      makeAdapter().buildTransfer({
        from: address,
        to: RECIPIENT,
        amountRaw: '1',
        assetId: 'So11111111111111111111111111111111111111112',
      }),
    ).rejects.toThrow('TOKEN_NOT_ALLOWLISTED');
  });

  it('broadcasts and returns a Solscan explorer URL', async () => {
    const signature = base58.encode(new Uint8Array(64).fill(3));
    const adapter = makeAdapter({
      broadcastRawTransaction: () => Promise.resolve({ signature }),
    });
    const signed = await adapter.signTransfer(
      await adapter.buildTransfer({
        from: address,
        to: RECIPIENT,
        amountRaw: '1',
        assetId: 'native',
      }),
      signer,
    );
    const result = await adapter.broadcast(signed);
    expect(result.txHash).toBe(signature);
    expect(result.explorerUrl).toBe(`https://solscan.io/tx/${signature}`);
  });

  it('fails closed without a broadcaster', async () => {
    const adapter = makeAdapter({ broadcastRawTransaction: undefined });
    const signed = await adapter.signTransfer(
      await adapter.buildTransfer({
        from: address,
        to: RECIPIENT,
        amountRaw: '1',
        assetId: 'native',
      }),
      signer,
    );
    await expect(adapter.broadcast(signed)).rejects.toThrow('BROADCAST_NOT_CONFIGURED');
  });
});

import { describe, expect, it } from 'vitest';
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import type { ChainSigner } from '@onezerowallet/core';
import { XrpChainAdapter, type XrpChainAdapterOptions } from './adapter.js';
import { xrpAddressFromPublicKey } from './address.js';
import type { XrpPortfolio } from './types.js';

const PRIVATE_KEY = hexToBytes('0f0e0d0c0b0a09080706050403020100112233445566778899aabbccddeeff00');
const PUBLIC_KEY = secp256k1.getPublicKey(PRIVATE_KEY, true);
const PUBLIC_KEY_HEX = bytesToHex(PUBLIC_KEY);
const ACCOUNT = xrpAddressFromPublicKey(PUBLIC_KEY_HEX);
const DESTINATION = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';

const signer: ChainSigner = {
  signDigest(chainId, accountIndex, digest) {
    if (chainId !== 'xrp' || accountIndex !== 0) return { ok: false, error: 'invalid_chain' };
    const signature = secp256k1.sign(digest, PRIVATE_KEY, { lowS: true });
    const out = new Uint8Array(65);
    out.set(signature.toBytes('compact'), 0);
    out[64] = signature.recovery;
    return { ok: true, signature: out };
  },
};

const portfolio: XrpPortfolio = {
  address: ACCOUNT,
  balanceRaw: '5000000',
  balance: '5',
  priceUsd: 2,
  usdValue: 10,
  totalUsd: 10,
  activated: true,
  updatedAt: 1,
};

function makeAdapter(overrides: Partial<XrpChainAdapterOptions> = {}): XrpChainAdapter {
  return new XrpChainAdapter({
    provider: {
      getPortfolio: () => Promise.resolve(portfolio),
      getActivity: () => Promise.resolve([]),
    },
    estimateFee: () =>
      Promise.resolve({
        sequence: 7,
        feeDrops: '10',
        lastLedgerSequence: 900,
        recipientActivated: true,
        reserveDrops: '1000000',
        balanceDrops: '5000000',
        usdValue: 0.00002,
      }),
    broadcastTxBlob: () => Promise.resolve({ txHash: 'ab'.repeat(32).toUpperCase() }),
    accountContext: () => ({
      sequence: 7,
      feeDrops: 10n,
      lastLedgerSequence: 900,
      recipientActivated: true,
      balanceDrops: 5_000_000n,
      publicKeyHex: PUBLIC_KEY_HEX,
      accountIndex: 0,
    }),
    ...overrides,
  });
}

describe('XrpChainAdapter', () => {
  it('reports XRP metadata with destination-tag capability', () => {
    const adapter = makeAdapter();
    expect(adapter.metadata.id).toBe('xrp');
    expect(adapter.metadata.family).toBe('xrpl');
    expect(adapter.metadata.nativeSymbol).toBe('XRP');
    expect(adapter.metadata.capabilities.destinationTag).toBe(true);
    expect(adapter.validateAddress(DESTINATION).valid).toBe(true);
    expect(adapter.validateAddress('rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTi').valid).toBe(false);
  });

  it('fails closed without providers', async () => {
    const bare = new XrpChainAdapter();
    await expect(bare.getPortfolio(ACCOUNT)).rejects.toThrow('READ_PROVIDER_REQUIRED');
    await expect(
      bare.estimateFee({ from: ACCOUNT, to: DESTINATION, amountRaw: '1', assetId: 'native' }),
    ).rejects.toThrow('FEE_ESTIMATOR_REQUIRED');
    await expect(
      bare.buildTransfer({ from: ACCOUNT, to: DESTINATION, amountRaw: '1', assetId: 'native' }),
    ).rejects.toThrow('ACCOUNT_CONTEXT_REQUIRED');
  });

  it('signs a Payment with a Destination Tag and broadcasts it', async () => {
    const adapter = makeAdapter();
    const request = {
      from: ACCOUNT,
      to: DESTINATION,
      amountRaw: '1000000',
      assetId: 'native',
      destinationTag: '12345',
    };
    const draft = await adapter.buildTransfer(request);
    expect(draft.summary).toBe(`Send 1 XRP to ${DESTINATION} (tag 12345)`);
    const signed = await adapter.signTransfer(draft, signer);
    expect(signed.payload.startsWith('54584e00')).toBe(true);
    expect(signed.localHash).toMatch(/^[0-9a-f]{64}$/);
    const result = await adapter.broadcast(signed);
    expect(result.explorerUrl).toBe(`https://xrpscan.com/tx/${'ab'.repeat(32).toUpperCase()}`);
  });

  it('rejects invalid destination tags and unsafe reserve spends', async () => {
    const adapter = makeAdapter();
    await expect(
      adapter.buildTransfer({
        from: ACCOUNT,
        to: DESTINATION,
        amountRaw: '1',
        assetId: 'native',
        destinationTag: '-1',
      }),
    ).rejects.toThrow('INVALID_DESTINATION_TAG');
    await expect(
      adapter.buildTransfer({
        from: ACCOUNT,
        to: DESTINATION,
        amountRaw: '4500000',
        assetId: 'native',
      }),
    ).rejects.toThrow('INSUFFICIENT_RESERVE');
  });

  it('fails closed without a broadcaster', async () => {
    const adapter = makeAdapter({ broadcastTxBlob: undefined });
    const signed = await adapter.signTransfer(
      await adapter.buildTransfer({
        from: ACCOUNT,
        to: DESTINATION,
        amountRaw: '1000000',
        assetId: 'native',
      }),
      signer,
    );
    await expect(adapter.broadcast(signed)).rejects.toThrow('BROADCAST_NOT_CONFIGURED');
  });
});

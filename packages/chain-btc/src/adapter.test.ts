import { describe, expect, it } from 'vitest';
import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { bech32 } from '@scure/base';
import type { ChainSigner } from '@onezerowallet/core';
import { BtcChainAdapter, type BtcChainAdapterOptions } from './adapter.js';
import { publicKeyHash } from './transaction.js';
import type { BtcPortfolio } from './types.js';

const PRIVATE_KEY = hexToBytes('1f1e1d1c1b1a191817161514131211100f0e0d0c0b0a09080706050403020100');
const PUBLIC_KEY = secp256k1.getPublicKey(PRIVATE_KEY, true);
const PUBLIC_KEY_HEX = bytesToHex(PUBLIC_KEY);
const OWN_ADDRESS = bech32.encode('bc', [0, ...bech32.toWords(publicKeyHash(PUBLIC_KEY))], 1000);
const RECIPIENT = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';

const signer: ChainSigner = {
  signDigest(chainId, accountIndex, digest) {
    if (chainId !== 'btc' || accountIndex !== 0) return { ok: false, error: 'invalid_chain' };
    const signature = secp256k1.sign(digest, PRIVATE_KEY, { lowS: true });
    const out = new Uint8Array(65);
    out.set(signature.toBytes('compact'), 0);
    out[64] = signature.recovery;
    return { ok: true, signature: out };
  },
};

const portfolio: BtcPortfolio = {
  address: OWN_ADDRESS,
  balanceRaw: '100000',
  balance: '0.001',
  priceUsd: 50000,
  usdValue: 50,
  totalUsd: 50,
  updatedAt: 1,
};

function makeAdapter(overrides: Partial<BtcChainAdapterOptions> = {}): BtcChainAdapter {
  return new BtcChainAdapter({
    provider: {
      getPortfolio: () => Promise.resolve(portfolio),
      getActivity: () => Promise.resolve([]),
    },
    estimateFee: () =>
      Promise.resolve({
        utxos: [{ txid: 'ab'.repeat(32), vout: 0, value: '100000' }],
        feeRate: 2,
        feeRaw: '282',
        changeRaw: '49718',
        changeAddress: OWN_ADDRESS,
        inputCount: 1,
        vbytes: 141,
        nativeSymbol: 'BTC' as const,
        usdValue: 0.14,
      }),
    broadcastRawTransaction: () => Promise.resolve({ txid: 'cd'.repeat(32) }),
    accountContext: () => ({
      utxos: [{ txid: 'ab'.repeat(32), vout: 0, value: 100_000n }],
      feeRate: 2,
      changeAddress: OWN_ADDRESS,
      publicKeyHex: PUBLIC_KEY_HEX,
      accountIndex: 0,
    }),
    ...overrides,
  });
}

describe('BtcChainAdapter', () => {
  it('reports Bitcoin metadata and validates mainnet addresses', () => {
    const adapter = makeAdapter();
    expect(adapter.metadata.id).toBe('btc');
    expect(adapter.metadata.family).toBe('utxo');
    expect(adapter.metadata.nativeSymbol).toBe('BTC');
    expect(adapter.validateAddress(RECIPIENT).valid).toBe(true);
    expect(adapter.validateAddress('tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx').valid).toBe(false);
  });

  it('fails closed without providers', async () => {
    const bare = new BtcChainAdapter();
    await expect(bare.getPortfolio(OWN_ADDRESS)).rejects.toThrow('READ_PROVIDER_REQUIRED');
    await expect(
      bare.estimateFee({ from: OWN_ADDRESS, to: RECIPIENT, amountRaw: '1', assetId: 'native' }),
    ).rejects.toThrow('FEE_ESTIMATOR_REQUIRED');
    await expect(
      bare.buildTransfer({ from: OWN_ADDRESS, to: RECIPIENT, amountRaw: '1', assetId: 'native' }),
    ).rejects.toThrow('ACCOUNT_CONTEXT_REQUIRED');
  });

  it('maps the portfolio and signs/broadcasts a transfer', async () => {
    const adapter = makeAdapter();
    const portfolioResult = await adapter.getPortfolio(OWN_ADDRESS);
    expect(portfolioResult.chainId).toBe('btc');
    expect(portfolioResult.assets[0]?.assetId).toBe('native');

    const request = { from: OWN_ADDRESS, to: RECIPIENT, amountRaw: '50000', assetId: 'native' };
    const draft = await adapter.buildTransfer(request);
    expect(draft.summary).toBe(`Send 0.0005 BTC to ${RECIPIENT}`);
    const signed = await adapter.signTransfer(draft, signer);
    expect(signed.payload.startsWith('02000000')).toBe(true);
    expect(signed.localHash).toMatch(/^[0-9a-f]{64}$/);

    const result = await adapter.broadcast(signed);
    expect(result.txHash).toBe('cd'.repeat(32));
    expect(result.explorerUrl).toBe(`https://mempool.space/tx/${'cd'.repeat(32)}`);
  });

  it('fails closed without a broadcaster', async () => {
    const adapter = makeAdapter({ broadcastRawTransaction: undefined });
    const signed = await adapter.signTransfer(
      await adapter.buildTransfer({
        from: OWN_ADDRESS,
        to: RECIPIENT,
        amountRaw: '50000',
        assetId: 'native',
      }),
      signer,
    );
    await expect(adapter.broadcast(signed)).rejects.toThrow('BROADCAST_NOT_CONFIGURED');
  });
});

/**
 * TonChainAdapter — contract conformance and real signed-payload round trips.
 *
 * The signer is a throwaway Ed25519 key (0x11 × 32), never a user key. Signing real V5R1 payloads
 * and decoding them back proves the adapter wraps the live builders without altering them.
 */
import { describe, it, expect } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import type { ChainSigner, ChainTransferRequest } from '@onezerowallet/core';
import {
  TON_CHAIN_ID,
  TonChainAdapter,
  toChainActivityItem,
  toChainAsset,
  type TonTransferContext,
} from './adapter.js';
import { decodeSignedTransfer, v5r1WalletAddress } from './wallet.js';
import type { TonActivityItem, TonPortfolio, TonReadProvider } from './types.js';

const TEST_SEED = new Uint8Array(32).fill(0x11);
const PUBLIC_KEY_HEX = bytesToHex(ed25519.getPublicKey(TEST_SEED));
const SIGNER: ChainSigner = {
  signDigest: (chainId, _accountIndex, digest) => {
    if (chainId !== 'ton') return { ok: false, error: 'invalid_chain' };
    return { ok: true, signature: ed25519.sign(digest, TEST_SEED) };
  },
};

const CONTEXT: TonTransferContext = {
  publicKeyHex: PUBLIC_KEY_HEX,
  seqno: 3,
  network: 'testnet',
  deploy: true,
  validUntil: Math.floor(Date.now() / 1000) + 300,
};

const PORTFOLIO: TonPortfolio = {
  address: '0:debd442a01d7562dfa3f37c44d9d420e39aa2ef4f9f7a402ed1e3b9c0e389287',
  network: 'testnet',
  status: 'active',
  balanceRaw: '1500000000',
  balance: '1.5',
  priceUsd: 1.5,
  change24h: 2,
  totalUsd: 2.25,
  assets: [
    {
      id: 'ton',
      symbol: 'TON',
      name: 'Toncoin',
      decimals: 9,
      standard: 'native',
      balanceRaw: '1500000000',
      balance: '1.5',
      usdValue: 2.25,
    },
    {
      id: '-1:abc',
      symbol: 'USDT',
      name: 'Tether USD',
      decimals: 6,
      standard: 'jetton',
      balanceRaw: '2500000',
      balance: '2.5',
      usdValue: null,
      jettonWalletAddress: '0:jettonwallet',
    },
  ],
  updatedAt: 1,
  source: 'toncenter',
};

const ACTIVITY: TonActivityItem = {
  id: 'a1',
  direction: 'in',
  standard: 'native',
  symbol: 'TON',
  decimals: 9,
  amountRaw: '2000000000',
  amount: '2',
  counterparty: '0:counterparty',
  timestamp: 1_700_000_000,
  feeRaw: '0',
  fee: '0',
  status: 'ok',
  hash: 'abc=',
  comment: null,
  isScam: false,
};

function provider(): TonReadProvider {
  return {
    getPortfolio: () => Promise.resolve(PORTFOLIO),
    getActivity: () => Promise.resolve([ACTIVITY]),
  };
}

function request(overrides: Partial<ChainTransferRequest> = {}): ChainTransferRequest {
  return {
    from: '0:sender',
    to: v5r1WalletAddress(PUBLIC_KEY_HEX, 'testnet').testnetNonBounceable,
    amountRaw: '1500000000',
    assetId: 'native',
    ...overrides,
  };
}

describe('TonChainAdapter: metadata and validation', () => {
  it('describes TON without guessing the coin symbol', () => {
    const adapter = new TonChainAdapter({ network: 'testnet' });
    expect(adapter.metadata.id).toBe('ton');
    expect(adapter.metadata.family).toBe('ton');
    expect(adapter.metadata.nativeSymbol).toBe('GRAM');
    expect(adapter.metadata.nativeDecimals).toBe(9);
    expect(adapter.metadata.capabilities).toMatchObject({ send: true, memo: true, dns: true });
    expect(adapter.metadata.explorerTxUrl('ff')).toBe(
      'https://testnet.tonviewer.com/transaction/ff',
    );
  });

  it('validates TON addresses and normalizes them to raw form', () => {
    const adapter = new TonChainAdapter({ network: 'testnet' });
    const address = v5r1WalletAddress(PUBLIC_KEY_HEX, 'testnet').testnetNonBounceable;
    const result = adapter.validateAddress(address);
    expect(result.valid).toBe(true);
    expect(result.normalized).toMatch(/^0:[0-9a-f]{64}$/);
    expect(result.warnings).toContain('testnet_address');
    expect(adapter.validateAddress('not-an-address').valid).toBe(false);
  });
});

describe('TonChainAdapter: read models', () => {
  it('tags portfolio assets with chainId and native/token standards', async () => {
    const adapter = new TonChainAdapter({ network: 'testnet', provider: provider() });
    const portfolio = await adapter.getPortfolio(PORTFOLIO.address);
    expect(portfolio.chainId).toBe('ton');
    expect(portfolio.assets.map((asset) => asset.standard)).toEqual(['native', 'token']);
    expect(portfolio.assets[0]?.assetId).toBe('native');
    expect(portfolio.assets[1]?.assetId).toBe('-1:abc');
    expect(portfolio.totalUsd).toBe(2.25);
  });

  it('tags activity with chainId', async () => {
    const adapter = new TonChainAdapter({ network: 'testnet', provider: provider() });
    const items = await adapter.getActivity(PORTFOLIO.address);
    expect(items).toHaveLength(1);
    expect(items[0]?.chainId).toBe('ton');
    expect(items[0]?.standard).toBe('native');
  });

  it('fails closed without a read provider', async () => {
    const adapter = new TonChainAdapter({ network: 'testnet' });
    await expect(adapter.getPortfolio('0:x')).rejects.toThrow('READ_PROVIDER_REQUIRED');
    await expect(adapter.getActivity('0:x')).rejects.toThrow('READ_PROVIDER_REQUIRED');
  });

  it('maps TON asset/activity models directly', () => {
    const token = PORTFOLIO.assets[1];
    expect(token).toBeDefined();
    if (!token) return;
    const asset = toChainAsset(token);
    expect(asset).toMatchObject({ chainId: 'ton', standard: 'token', assetId: '-1:abc' });
    const item = toChainActivityItem(ACTIVITY);
    expect(item).toMatchObject({ chainId: 'ton', id: 'a1', standard: 'native' });
  });
});

describe('TonChainAdapter: transfer lifecycle', () => {
  it('builds a summary and signs a real V5R1 native transfer', async () => {
    const adapter = new TonChainAdapter({
      network: 'testnet',
      accountContext: () => CONTEXT,
      broadcastBoc: () => Promise.resolve({ hash: 'deadbeef' }),
    });
    const draft = await adapter.buildTransfer(request());
    expect(draft.chainId).toBe('ton');
    expect(draft.summary).toContain('1.5 GRAM');
    expect(draft.summary).toContain(request().to);

    const signed = await adapter.signTransfer(draft, SIGNER);
    expect(signed.chainId).toBe('ton');
    expect(signed.localHash).toMatch(/^[0-9a-f]{64}$/);

    const decoded = decodeSignedTransfer(signed.payload);
    expect(decoded.recipient).toBe(v5r1WalletAddress(PUBLIC_KEY_HEX, 'testnet').raw);
    expect(decoded.amountRaw).toBe('1500000000');
    expect(decoded.hasStateInit).toBe(true);

    const broadcast = await adapter.broadcast(signed);
    expect(broadcast.txHash).toBe('deadbeef');
    expect(broadcast.explorerUrl).toBe('https://testnet.tonviewer.com/transaction/deadbeef');
  });

  it('rejects an invalid recipient before signing', async () => {
    const adapter = new TonChainAdapter({ network: 'testnet', accountContext: () => CONTEXT });
    await expect(adapter.buildTransfer(request({ to: 'bogus' }))).rejects.toThrow(
      'INVALID_TON_ADDRESS',
    );
  });

  it('rejects an invalid amount and missing token context', async () => {
    const adapter = new TonChainAdapter({ network: 'testnet', accountContext: () => CONTEXT });
    await expect(adapter.buildTransfer(request({ amountRaw: '1.5' }))).rejects.toThrow(
      'INVALID_AMOUNT',
    );
    await expect(adapter.buildTransfer(request({ assetId: '-1:abc' }))).rejects.toThrow(
      'MISSING_JETTON_WALLET',
    );
  });

  it('fails closed without broadcast or fee estimator', async () => {
    const adapter = new TonChainAdapter({ network: 'testnet', accountContext: () => CONTEXT });
    await expect(
      adapter.broadcast({ chainId: 'ton', payload: 'boc', summary: 'x' }),
    ).rejects.toThrow('BROADCAST_NOT_CONFIGURED');
    await expect(adapter.estimateFee(request())).rejects.toThrow('FEE_ESTIMATOR_REQUIRED');
  });

  it('delegates fee estimation and refuses non-TON drafts', async () => {
    const adapter = new TonChainAdapter({
      network: 'mainnet',
      accountContext: () => CONTEXT,
      estimateFee: () =>
        Promise.resolve({ nativeAssetAmount: 50_000_000n, usdValue: null, breakdown: {} }),
    });
    const fee = await adapter.estimateFee(request());
    expect(fee.nativeAssetAmount).toBe(50_000_000n);
    await expect(
      adapter.signTransfer({ chainId: 'evm', request: request(), summary: 'x' }, SIGNER),
    ).rejects.toThrow('WRONG_CHAIN');
  });

  it('surfaces a signer refusal as SIGN_FAILED', async () => {
    const adapter = new TonChainAdapter({ network: 'testnet', accountContext: () => CONTEXT });
    const draft = await adapter.buildTransfer(request());
    const refusing: ChainSigner = { signDigest: () => ({ ok: false, error: 'locked' }) };
    await expect(adapter.signTransfer(draft, refusing)).rejects.toThrow('SIGN_FAILED: locked');
  });

  it('exposes the stable chain id', () => {
    expect(TON_CHAIN_ID).toBe('ton');
  });
});

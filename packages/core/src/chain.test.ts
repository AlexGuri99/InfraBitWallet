/**
 * ChainRegistry and the chain-agnostic contract.
 *
 * A minimal fake adapter proves the registry is genuinely chain-agnostic (no TON assumptions) and
 * that enabled/disabled chains are distinguishable.
 */
import { describe, it, expect } from 'vitest';
import {
  ChainRegistry,
  type ChainAdapter,
  type ChainMetadata,
  type ChainTransferDraft,
} from './chain.js';

function metadata(id: ChainMetadata['id'], name: string): ChainMetadata {
  return {
    id,
    family: id === 'ton' ? 'ton' : id === 'evm' ? 'evm' : 'utxo',
    name,
    nativeSymbol: name.toUpperCase(),
    nativeDecimals: 9,
    explorerTxUrl: (hash) => `https://explorer.test/${id}/${hash}`,
    capabilities: {
      send: true,
      receive: true,
      swap: false,
      stake: false,
      memo: false,
      destinationTag: false,
      dns: false,
    },
  };
}

function fakeAdapter(meta: ChainMetadata): ChainAdapter {
  return {
    metadata: meta,
    validateAddress: (address) => ({ valid: address !== '', warnings: [] }),
    getPortfolio: () =>
      Promise.resolve({
        chainId: meta.id,
        address: 'addr',
        assets: [],
        totalUsd: null,
        updatedAt: 0,
      }),
    getActivity: () => Promise.resolve([]),
    estimateFee: () => Promise.resolve({ nativeAssetAmount: 0n, usdValue: null, breakdown: {} }),
    buildTransfer: (request): Promise<ChainTransferDraft> =>
      Promise.resolve({ chainId: meta.id, request, summary: `send ${request.amountRaw}` }),
    signTransfer: (draft) =>
      Promise.resolve({ chainId: draft.chainId, payload: 'signed', summary: draft.summary }),
    broadcast: (signed) =>
      Promise.resolve({
        txHash: 'tx',
        explorerUrl: meta.explorerTxUrl(signed.localHash ?? 'tx'),
      }),
  };
}

describe('ChainRegistry', () => {
  it('registers, gets and lists adapters in registration order', () => {
    const registry = new ChainRegistry();
    const ton = fakeAdapter(metadata('ton', 'Ton'));
    const evm = fakeAdapter(metadata('evm', 'Ethereum'));
    registry.register(ton).register(evm);

    expect(registry.get('ton')).toBe(ton);
    expect(registry.get('evm')).toBe(evm);
    expect(registry.get('sol')).toBeUndefined();
    expect(registry.has('ton')).toBe(true);
    expect(registry.listAll()).toEqual([ton, evm]);
    expect(registry.listEnabled()).toEqual([ton, evm]);
  });

  it('keeps disabled adapters out of listEnabled but available via get', () => {
    const registry = new ChainRegistry();
    const ton = fakeAdapter(metadata('ton', 'Ton'));
    const evm = fakeAdapter(metadata('evm', 'Ethereum'));
    registry.register(ton).register(evm, { enabled: false });

    expect(registry.listEnabled()).toEqual([ton]);
    expect(registry.listAll()).toEqual([ton, evm]);
    expect(registry.get('evm')).toBe(evm);
    expect(registry.getEnabled('evm')).toBeUndefined();
    expect(registry.getEnabled('ton')).toBe(ton);
  });

  it('refuses to silently override a registered chain', () => {
    const registry = new ChainRegistry();
    registry.register(fakeAdapter(metadata('ton', 'Ton')));
    expect(() => registry.register(fakeAdapter(metadata('ton', 'Other Ton')))).toThrow(
      /CHAIN_ALREADY_REGISTERED/,
    );
  });

  it('exposes metadata capabilities the UI can gate actions on', () => {
    const registry = new ChainRegistry();
    const ton = fakeAdapter(metadata('ton', 'Ton'));
    registry.register(ton);
    const found = registry.getEnabled('ton');
    expect(found?.metadata.nativeSymbol).toBe('TON');
    expect(found?.metadata.explorerTxUrl('abc')).toBe('https://explorer.test/ton/abc');
    expect(found?.metadata.capabilities.send).toBe(true);
    expect(found?.metadata.capabilities.swap).toBe(false);
  });
});

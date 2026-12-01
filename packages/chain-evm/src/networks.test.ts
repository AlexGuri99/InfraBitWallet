import { describe, expect, it } from 'vitest';
import {
  EVM_NETWORKS,
  EVM_NETWORK_IDS,
  evmNetworkByChainId,
  findEvmToken,
  getEvmNetwork,
  isEvmNetworkId,
  isPinnedEvmAsset,
  parseEvmChainAssetId,
  toEvmChainAssetId,
} from './networks.js';
import { isValidAddress } from './address.js';

describe('EVM network registry', () => {
  it('lists the five supported networks with the expected chain ids', () => {
    expect([...EVM_NETWORK_IDS]).toEqual(['ethereum', 'base', 'arbitrum', 'bsc', 'polygon']);
    expect(EVM_NETWORKS.map((network) => network.chainId)).toEqual([1, 8453, 42161, 56, 137]);
    expect(evmNetworkByChainId(8453)?.id).toBe('base');
    expect(evmNetworkByChainId(999_999)).toBeUndefined();
  });

  it('uses the network native coin symbols', () => {
    expect(getEvmNetwork('ethereum').nativeSymbol).toBe('ETH');
    expect(getEvmNetwork('bsc').nativeSymbol).toBe('BNB');
    expect(getEvmNetwork('polygon').nativeSymbol).toBe('POL');
  });

  it('keeps every allowlisted token address EIP-55 valid', () => {
    for (const network of EVM_NETWORKS) {
      for (const token of network.tokens) {
        expect(isValidAddress(token.address), `${network.id} ${token.symbol}`).toBe(true);
      }
    }
  });

  it('finds canonical tokens case-insensitively', () => {
    expect(findEvmToken('ethereum', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48')?.symbol).toBe(
      'USDC',
    );
    expect(findEvmToken('ethereum', '0x0000000000000000000000000000000000000001')).toBeUndefined();
  });

  it('pins ETH and USDC on Ethereum and Base only', () => {
    expect(isPinnedEvmAsset('ethereum', 'native')).toBe(true);
    expect(isPinnedEvmAsset('ethereum', '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48')).toBe(true);
    expect(isPinnedEvmAsset('base', 'native')).toBe(true);
    expect(isPinnedEvmAsset('base', '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')).toBe(true);
    expect(isPinnedEvmAsset('arbitrum', 'native')).toBe(false);
    expect(isPinnedEvmAsset('polygon', 'native')).toBe(false);
  });

  it('round-trips chain-tagged asset ids', () => {
    expect(toEvmChainAssetId('base', 'native')).toBe('base:native');
    expect(toEvmChainAssetId('base', '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')).toBe(
      'base:0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
    );
    expect(parseEvmChainAssetId('base:0x833589fcd6edb6e08f4c7c32d4f71b54bda02913')).toEqual({
      network: 'base',
      assetId: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
    });
    expect(parseEvmChainAssetId('ethereum:native')).toEqual({
      network: 'ethereum',
      assetId: 'native',
    });
  });

  it('rejects unknown networks and malformed asset ids', () => {
    expect(isEvmNetworkId('solana')).toBe(false);
    expect(() => parseEvmChainAssetId('solana:native')).toThrow('INVALID_EVM_NETWORK');
    expect(() => parseEvmChainAssetId('native')).toThrow('INVALID_EVM_ASSET_ID');
    expect(() => getEvmNetwork('solana' as never)).toThrow('UNKNOWN_EVM_NETWORK');
  });
});

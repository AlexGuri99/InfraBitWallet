import { describe, expect, it } from 'vitest';
import { EVM_NETWORKS } from '@onezerowallet/chain-evm';
import { DEFAULT_EXPLORER_API_BASE, DEFAULT_PRICE_API_BASE, loadEvmConfig } from './config.js';

describe('loadEvmConfig', () => {
  it('uses the public RPC defaults when no env is set', () => {
    const config = loadEvmConfig({});
    for (const network of EVM_NETWORKS) {
      expect(config.rpcUrls[network.id]).toBe(network.defaultRpcUrl);
    }
    expect(config.enabledNetworks).toEqual(['ethereum', 'base', 'arbitrum', 'bsc', 'polygon']);
    expect(config.explorerApiBase).toBe(DEFAULT_EXPLORER_API_BASE);
    expect(config.priceApiBase).toBe(DEFAULT_PRICE_API_BASE);
    expect(config.explorerApiKey).toBeUndefined();
  });

  it('honours per-network RPC overrides', () => {
    const config = loadEvmConfig({
      EVM_RPC_ETHEREUM: 'https://my-rpc.example/eth',
      EVM_RPC_BASE: 'https://my-rpc.example/base',
    });
    expect(config.rpcUrls.ethereum).toBe('https://my-rpc.example/eth');
    expect(config.rpcUrls.base).toBe('https://my-rpc.example/base');
    expect(config.rpcUrls.polygon).toBe(
      EVM_NETWORKS.find((network) => network.id === 'polygon')?.defaultRpcUrl,
    );
  });

  it('treats an invalid URL as not configured for that network', () => {
    const config = loadEvmConfig({ EVM_RPC_ETHEREUM: 'not a url' });
    expect(config.rpcUrls.ethereum).toBe(
      EVM_NETWORKS.find((network) => network.id === 'ethereum')?.defaultRpcUrl,
    );
  });

  it('parses the enabled network list and ignores unknown entries', () => {
    const config = loadEvmConfig({ EVM_ENABLED_NETWORKS: 'ethereum, solana ,polygon' });
    expect(config.enabledNetworks).toEqual(['ethereum', 'polygon']);
    expect(loadEvmConfig({ EVM_ENABLED_NETWORKS: 'nope' }).enabledNetworks).toHaveLength(5);
  });

  it('never exposes an empty explorer key', () => {
    expect(loadEvmConfig({ EVM_EXPLORER_API_KEY: '   ' }).explorerApiKey).toBeUndefined();
    expect(loadEvmConfig({ EVM_EXPLORER_API_KEY: 'KEY' }).explorerApiKey).toBe('KEY');
  });
});

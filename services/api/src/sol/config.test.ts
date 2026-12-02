import { describe, expect, it } from 'vitest';
import { DEFAULT_SOL_RPC_URL, loadSolConfig } from './config.js';
import { DEFAULT_PRICE_API_BASE } from '../evm/config.js';

describe('loadSolConfig', () => {
  it('uses public defaults when no env is set', () => {
    const config = loadSolConfig({});
    expect(config.rpcUrl).toBe(DEFAULT_SOL_RPC_URL);
    expect(config.priceApiBase).toBe(DEFAULT_PRICE_API_BASE);
  });

  it('honours SOL_RPC_URL and SOL_PRICE_API_BASE overrides', () => {
    const config = loadSolConfig({
      SOL_RPC_URL: 'https://rpc.example/sol',
      SOL_PRICE_API_BASE: 'https://prices.example',
    });
    expect(config.rpcUrl).toBe('https://rpc.example/sol');
    expect(config.priceApiBase).toBe('https://prices.example');
  });

  it('ignores invalid URLs', () => {
    expect(loadSolConfig({ SOL_RPC_URL: 'not a url' }).rpcUrl).toBe(DEFAULT_SOL_RPC_URL);
    expect(loadSolConfig({ SOL_RPC_URL: '   ' }).rpcUrl).toBe(DEFAULT_SOL_RPC_URL);
  });
});

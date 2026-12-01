import { describe, expect, it } from 'vitest';
import * as evm from './index.js';

describe('chain-evm public surface', () => {
  it('exports the adapter, registry and transaction helpers', () => {
    expect(typeof evm.EvmChainAdapter).toBe('function');
    expect(typeof evm.isValidAddress).toBe('function');
    expect(typeof evm.encodeErc20Transfer).toBe('function');
    expect(typeof evm.buildEip1559Transaction).toBe('function');
    expect(evm.EVM_NETWORKS).toHaveLength(5);
    expect(evm.ERC20_TRANSFER_SELECTOR).toBe('0xa9059cbb');
  });
});

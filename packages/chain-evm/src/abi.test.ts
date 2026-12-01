import { describe, expect, it } from 'vitest';
import {
  ERC20_TRANSFER_SELECTOR,
  decodeUint256Result,
  encodeErc20BalanceOf,
  encodeErc20Transfer,
} from './abi.js';

const RECIPIENT = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const OWNER = '0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb';

describe('ERC-20 calldata', () => {
  it('uses the canonical transfer selector', () => {
    expect(ERC20_TRANSFER_SELECTOR).toBe('0xa9059cbb');
  });

  it('encodes transfer(address,uint256)', () => {
    const data = encodeErc20Transfer(RECIPIENT, 1_500_000n);
    expect(data.startsWith(ERC20_TRANSFER_SELECTOR)).toBe(true);
    // 4-byte selector + 32-byte address word + 32-byte amount word.
    expect(data.length).toBe(2 + 8 + 64 + 64);
    expect(data.slice(10, 74)).toBe(
      '0000000000000000000000005aaeb6053f3e94c9b9a09f33669435e7ef1beaed',
    );
    expect(data.slice(74)).toBe('000000000000000000000000000000000000000000000000000000000016e360');
  });

  it('encodes balanceOf(address)', () => {
    const data = encodeErc20BalanceOf(OWNER);
    expect(data.startsWith('0x70a08231')).toBe(true);
    expect(data.slice(10)).toBe('000000000000000000000000d1220a0cf47c7b9be7a2e6ba89f429762e7b9adb');
  });

  it('decodes a uint256 balance result', () => {
    const encoded = '0x00000000000000000000000000000000000000000000000000000000000003e8' as const;
    expect(decodeUint256Result(encoded)).toBe(1000n);
  });

  it('rejects negative amounts', () => {
    expect(() => encodeErc20Transfer(RECIPIENT, -1n)).toThrow('INVALID_AMOUNT');
  });
});

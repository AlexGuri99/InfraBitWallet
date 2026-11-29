/** Home amount formatting: three decimals, with `<0.001` for non-zero dust. */
import { describe, expect, it } from 'vitest';
import { formatHomeAmount } from '../ui/asset';

describe('formatHomeAmount', () => {
  it('uses exactly three decimals', () => {
    expect(formatHomeAmount('0.855067165')).toBe('0.855');
    expect(formatHomeAmount('1.5')).toBe('1.500');
    expect(formatHomeAmount('0.289')).toBe('0.289');
    expect(formatHomeAmount('2')).toBe('2.000');
  });

  it('never shows non-zero dust as 0.000', () => {
    expect(formatHomeAmount('0.0004')).toBe('<0.001');
    expect(formatHomeAmount('0.000000001')).toBe('<0.001');
    expect(formatHomeAmount('0')).toBe('0.000');
  });

  it('leaves unparsable values untouched', () => {
    expect(formatHomeAmount('—')).toBe('—');
  });
});

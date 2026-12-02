import { describe, expect, it } from 'vitest';
import { DUST_LIMIT_SATS, estimateVbytes, selectUtxos, type BtcUtxo } from './utxo.js';

function utxo(txid: string, vout: number, value: bigint): BtcUtxo {
  return { txid, vout, value };
}

describe('UTXO selection', () => {
  it('selects largest-first and produces change with two outputs', () => {
    const selection = selectUtxos({
      utxos: [utxo('aa', 0, 50_000n), utxo('bb', 0, 200_000n), utxo('cc', 0, 100_000n)],
      amount: 250_000n,
      feeRate: 2,
    });
    expect(selection.inputs.map((entry) => entry.txid)).toEqual(['bb', 'cc']);
    expect(selection.outputCount).toBe(2);
    expect(selection.change).toBeGreaterThan(DUST_LIMIT_SATS);
    expect(selection.fee).toBe(BigInt(2 * selection.vbytes));
  });

  it('absorbs a dust change output into the fee', () => {
    // One 10,000 sat input; 9,000 sent leaves a change below 546 at 1 sat/vB.
    const selection = selectUtxos({
      utxos: [utxo('aa', 0, 10_000n)],
      amount: 9_700n,
      feeRate: 1,
    });
    expect(selection.outputCount).toBe(1);
    expect(selection.change).toBe(0n);
    expect(selection.fee).toBe(300n);
    expect(selection.fee).toBeGreaterThanOrEqual(BigInt(estimateVbytes(1, 1)));
  });

  it('fails closed when the balance cannot cover amount plus fee', () => {
    expect(() =>
      selectUtxos({ utxos: [utxo('aa', 0, 1_000n)], amount: 1_000n, feeRate: 5 }),
    ).toThrow('INSUFFICIENT_FUNDS');
    expect(() => selectUtxos({ utxos: [], amount: 1n, feeRate: 1 })).toThrow('INSUFFICIENT_FUNDS');
  });

  it('uses the P2WPKH virtual-size model', () => {
    expect(estimateVbytes(1, 2)).toBe(141); // ceil(10.5 + 68 + 62)
    expect(estimateVbytes(2, 2)).toBe(209);
  });
});

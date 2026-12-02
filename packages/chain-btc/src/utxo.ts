/**
 * Deterministic largest-first UTXO selection with a dust guard.
 *
 * Virtual size model (P2WPKH): ~10.5 vB overhead + 68 vB per input + 31 vB per output. Change
 * below the 546 sat dust limit is absorbed into the fee instead of creating an unspendable output.
 */
export const DUST_LIMIT_SATS = 546n;
export const INPUT_VBYTES = 68;
export const OUTPUT_VBYTES = 31;

export interface BtcUtxo {
  txid: string;
  vout: number;
  value: bigint;
}

export interface UtxoSelection {
  inputs: BtcUtxo[];
  total: bigint;
  fee: bigint;
  change: bigint;
  outputCount: number;
  vbytes: number;
}

/** Virtual size rounded up; the 10.5 vB overhead is represented exactly then ceil'd. */
export function estimateVbytes(inputCount: number, outputCount: number): number {
  return Math.ceil(10.5 + INPUT_VBYTES * inputCount + OUTPUT_VBYTES * outputCount);
}

export function selectUtxos(params: {
  utxos: readonly BtcUtxo[];
  amount: bigint;
  feeRate: number;
}): UtxoSelection {
  if (params.amount <= 0n) throw new Error('INVALID_AMOUNT');
  if (!(params.feeRate > 0)) throw new Error('INVALID_FEE_RATE');
  const sorted = [...params.utxos].sort((a, b) => {
    if (a.value !== b.value) return a.value > b.value ? -1 : 1;
    return a.txid === b.txid ? a.vout - b.vout : a.txid < b.txid ? -1 : 1;
  });
  const selected: BtcUtxo[] = [];
  let total = 0n;
  for (const utxo of sorted) {
    selected.push(utxo);
    total += utxo.value;
    const vbytes = estimateVbytes(selected.length, 2);
    const fee = BigInt(Math.ceil(params.feeRate * vbytes));
    if (total >= params.amount + fee) {
      const change = total - params.amount - fee;
      if (change < DUST_LIMIT_SATS) {
        // Absorb dust into the fee and drop the change output.
        const singleVbytes = estimateVbytes(selected.length, 1);
        const singleFee = BigInt(Math.ceil(params.feeRate * singleVbytes));
        const absorbed = total - params.amount;
        if (absorbed < singleFee) {
          // Not enough to cover the one-output fee; keep accumulating.
          continue;
        }
        return {
          inputs: selected,
          total,
          fee: absorbed,
          change: 0n,
          outputCount: 1,
          vbytes: singleVbytes,
        };
      }
      return {
        inputs: selected,
        total,
        fee,
        change,
        outputCount: 2,
        vbytes,
      };
    }
  }
  throw new Error('INSUFFICIENT_FUNDS');
}

/**
 * Integer-only amount formatting. EVM balances are bigint smallest-unit values (wei / token
 * base units); the UI receives decimal strings, never floats.
 */

/** Raw smallest-unit amount → human decimal string (trailing zeros trimmed). */
export function formatUnits(raw: bigint | string, decimals: number): string {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error('INVALID_DECIMALS');
  }
  const amount = typeof raw === 'string' ? BigInt(raw) : raw;
  const negative = amount < 0n;
  const absolute = negative ? -amount : amount;
  const base = 10n ** BigInt(decimals);
  const whole = absolute / base;
  const fraction = absolute % base;
  const fractionText =
    fraction === 0n ? '' : `.${fraction.toString().padStart(decimals, '0').replace(/0+$/, '')}`;
  return `${negative ? '-' : ''}${whole.toString()}${fractionText}`;
}

/** Human decimal string → smallest-unit bigint. Returns null on invalid input. */
export function parseUnits(value: string, decimals: number): bigint | null {
  const trimmed = value.trim();
  if (!/^\d*(\.\d*)?$/.test(trimmed) || trimmed === '' || trimmed === '.') return null;
  const [whole = '', fraction = ''] = trimmed.split('.');
  if (fraction.length > decimals) return null;
  const digits = `${whole === '' ? '0' : whole}${fraction.padEnd(decimals, '0')}`;
  try {
    return BigInt(digits);
  } catch {
    return null;
  }
}

/** USD value with two decimals, or an em dash when the price is unknown. */
export function formatUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(value);
}

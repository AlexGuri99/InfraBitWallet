/** XRP Ledger units and limits. */
export const DROPS_PER_XRP = 1_000_000n;
export const BASE_RESERVE_DROPS = 1_000_000n;
export const MAX_DESTINATION_TAG = 4_294_967_295; // 2^32 - 1
export const XRP_EXPLORER_TX_BASE = 'https://xrpscan.com/tx/';
export const DEFAULT_FEE_DROPS = 10n;

/** Validate an optional Destination Tag (unsigned 32-bit integer). */
export function parseDestinationTag(value: string | number | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  const text = typeof value === 'number' ? String(value) : value.trim();
  if (!/^\d+$/.test(text)) throw new Error('INVALID_DESTINATION_TAG');
  const tag = Number(text);
  if (!Number.isSafeInteger(tag) || tag < 0 || tag > MAX_DESTINATION_TAG) {
    throw new Error('INVALID_DESTINATION_TAG');
  }
  return tag;
}

export interface ReserveParams {
  balanceDrops: bigint;
  amountDrops: bigint;
  feeDrops: bigint;
  recipientActivated: boolean;
}

/**
 * Fail closed when the spend would drop the sender below the 1 XRP account reserve. Warn (not
 * reject) when an unactivated recipient would receive less than the 1 XRP activation amount.
 */
export function checkReserve(params: ReserveParams): { ok: true; warnings: string[] } {
  const warnings: string[] = [];
  const remaining = params.balanceDrops - params.amountDrops - params.feeDrops;
  if (remaining < BASE_RESERVE_DROPS) {
    throw new Error('INSUFFICIENT_RESERVE');
  }
  if (!params.recipientActivated && params.amountDrops < BASE_RESERVE_DROPS) {
    warnings.push('The destination account is not activated; send at least 1 XRP to activate it.');
  }
  return { ok: true, warnings };
}

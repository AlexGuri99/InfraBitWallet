/**
 * Optimistic pending rows (submitted transfers and swaps).
 *
 * A local "Pending" entry is cleared only when the chain's own activity feed reports the matching
 * transfer. A wallet seqno bump, a balance change or an unrelated new row is NOT confirmation —
 * a swap in particular confirms as two rows (out + in) that can land minutes apart.
 */
import type { ChainActivityItem } from '@onezerowallet/core';

/** Give up (and mark the row failed) after five minutes without a matching activity item. */
export const PENDING_TTL_MS = 5 * 60_000;

/**
 * Refresh ladder while a pending row is open: quick first checks, then a long tail. After the
 * last rung the 5-minute TTL takes over, so a slow confirmation is still caught.
 */
export const PENDING_POLL_LADDER_MS = [5_000, 15_000, 45_000, 120_000] as const;

/** Number of scheduled refreshes (one per ladder rung). */
export const PENDING_MAX_POLLS = PENDING_POLL_LADDER_MS.length;

/** Delay before refresh `polls + 1` (the last rung repeats if polled again). */
export function pendingPollDelay(polls: number): number {
  const index = Math.max(0, Math.min(polls, PENDING_POLL_LADDER_MS.length - 1));
  return PENDING_POLL_LADDER_MS[index] ?? 120_000;
}

/** Timestamps within this window are considered the same submission. */
const TIMESTAMP_TOLERANCE_SECONDS = 10 * 60;

/** Display-ticker aliases that refer to the same asset (registry rename TON → GRAM). */
const SYMBOL_ALIASES: Readonly<Record<string, string>> = { GRAM: 'TON' };

function normalizeSymbol(symbol: string): string {
  const upper = symbol.trim().toUpperCase();
  return SYMBOL_ALIASES[upper] ?? upper;
}

function normalizedHash(value: string | undefined): string | null {
  if (value === undefined || value === '') return null;
  return value.trim().toLowerCase();
}

/**
 * True when `item` is the chain-side confirmation of `pending`.
 *
 * Hash match (tx hash, BOC/message hash, or a provider id embedding it) wins; otherwise the same
 * direction + same asset inside a generous time window is accepted, which covers providers that
 * report a different hash shape (e.g. message hash vs transaction hash).
 */
export function matchesPending(pending: ChainActivityItem, item: ChainActivityItem): boolean {
  if (item.status === 'pending') return false;
  const pendingHash = normalizedHash(pending.hash);
  if (pendingHash !== null) {
    const itemHash = normalizedHash(item.hash);
    if (itemHash !== null && (itemHash === pendingHash || itemHash.includes(pendingHash))) {
      return true;
    }
    if (item.id.toLowerCase().includes(pendingHash)) return true;
  }
  if (item.direction !== pending.direction) return false;
  // Native assets match on the chain, not the display ticker: the registry renamed TON → GRAM,
  // so an optimistic "GRAM" row must match the provider's "TON" row.
  const bothNative = item.standard === 'native' && pending.standard === 'native';
  if (!bothNative && normalizeSymbol(item.symbol) !== normalizeSymbol(pending.symbol)) return false;
  return Math.abs(item.timestamp - pending.timestamp) <= TIMESTAMP_TOLERANCE_SECONDS;
}

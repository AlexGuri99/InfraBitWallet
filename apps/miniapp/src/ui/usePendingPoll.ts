/**
 * Bounded single-chain poll while an optimistic pending row is open.
 *
 * Only the chain that owns the pending item is refreshed (`refresh('ton')`), so a pending TON
 * transfer never re-fetches EVM/Solana/Bitcoin/XRP. Intervals back off 4s → 8s → 12s and the
 * budget is capped; the effect stops the moment the row is confirmed, expired or unmounted.
 */
import { useEffect } from 'react';
import type { ChainActivityItem } from '@onezerowallet/core';
import { PENDING_MAX_POLLS, pendingPollDelay } from './pending';

export function usePendingPoll(
  pending: ChainActivityItem | null,
  refresh: (only?: 'ton') => void | Promise<void>,
): void {
  const active = pending !== null && pending.status === 'pending';

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    let polls = 0;
    let timer: number | undefined;
    const schedule = (): void => {
      if (cancelled || polls >= PENDING_MAX_POLLS) return;
      timer = window.setTimeout(() => {
        if (cancelled) return;
        polls += 1;
        void refresh('ton');
        schedule();
      }, pendingPollDelay(polls));
    };
    schedule();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [active, refresh]);
}

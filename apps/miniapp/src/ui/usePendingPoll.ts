/**
 * Bounded single-chain poll while an optimistic pending row is open.
 *
 * Only the chain that owns the pending item is refreshed, so a pending TON transfer never
 * re-fetches the other chains. The refresh ladder is `[5s, 15s, 45s, 120s]` (M1): quick first
 * checks, then a long tail instead of twenty short polls. The effect stops the moment the row is
 * confirmed, expired or unmounted.
 */
import { useEffect } from 'react';
import type { ChainActivityItem, ChainId } from '@onezerowallet/core';
import { PENDING_MAX_POLLS, pendingPollDelay } from './pending';

/** Chains a pending row can live on — each is polled on its own. */
export type PendingChainId = ChainId;

export function usePendingPoll(
  pending: ChainActivityItem | null,
  refresh: (only?: PendingChainId) => void | Promise<void>,
): void {
  const active = pending !== null && pending.status === 'pending';
  const chain: PendingChainId = pending?.chainId ?? 'ton';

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
        void refresh(chain);
        schedule();
      }, pendingPollDelay(polls));
    };
    schedule();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [active, chain, refresh]);
}

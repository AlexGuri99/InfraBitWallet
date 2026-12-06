/**
 * Optimistic pending rows: matching, TTL policy and the bounded single-chain poll.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ChainActivityItem } from '@onezerowallet/core';
import {
  PENDING_MAX_POLLS,
  PENDING_POLL_LADDER_MS,
  PENDING_TTL_MS,
  matchesPending,
  pendingPollDelay,
} from '../ui/pending';
import { usePendingPoll } from '../ui/usePendingPoll';

function item(overrides: Partial<ChainActivityItem> = {}): ChainActivityItem {
  return {
    id: 'item-1',
    chainId: 'ton',
    direction: 'out',
    standard: 'native',
    symbol: 'TON',
    decimals: 9,
    amountRaw: '100000000',
    amount: '0.1',
    counterparty: 'UQrecipient',
    timestamp: 1_700_000_000,
    feeRaw: '0',
    fee: '0',
    status: 'ok',
    hash: 'qquq',
    comment: null,
    isScam: false,
    isBounce: false,
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('pendingPollDelay', () => {
  it('follows the [5s, 15s, 45s, 120s] ladder and then holds the last rung', () => {
    expect([0, 1, 2, 3, 4, 10].map(pendingPollDelay)).toEqual([
      5_000, 15_000, 45_000, 120_000, 120_000, 120_000,
    ]);
    expect(PENDING_POLL_LADDER_MS).toEqual([5_000, 15_000, 45_000, 120_000]);
  });

  it('keeps the policy bounded', () => {
    expect(PENDING_MAX_POLLS).toBe(4);
    expect(PENDING_TTL_MS).toBe(5 * 60_000);
  });
});

describe('matchesPending', () => {
  it('matches on the transaction hash', () => {
    expect(matchesPending(item(), item({ hash: 'qquq', timestamp: 1 }))).toBe(true);
    expect(matchesPending(item(), item({ id: 'tx-qquq:1', hash: 'other', timestamp: 1 }))).toBe(
      true,
    );
  });

  it('falls back to direction + asset inside the time window when hashes differ', () => {
    expect(
      matchesPending(item(), item({ hash: 'different', timestamp: 1_700_000_000 + 300 })),
    ).toBe(true);
  });

  it('matches the optimistic native ticker (GRAM) to the provider symbol (TON)', () => {
    expect(
      matchesPending(
        item({ symbol: 'GRAM', hash: 'optimistic' }),
        item({ symbol: 'TON', hash: 'provider' }),
      ),
    ).toBe(true);
  });

  it('never matches a still-pending row, the other direction or another asset', () => {
    expect(matchesPending(item(), item({ status: 'pending' }))).toBe(false);
    expect(matchesPending(item(), item({ direction: 'in', hash: 'different' }))).toBe(false);
    expect(
      matchesPending(item(), item({ symbol: 'USDT', standard: 'token', hash: 'different' })),
    ).toBe(false);
    expect(matchesPending(item(), item({ hash: 'different', timestamp: 1_700_100_000 }))).toBe(
      false,
    );
  });
});

describe('usePendingPoll', () => {
  it('polls only the pending chain with bounded backoff and stops when resolved', () => {
    vi.useFakeTimers();
    const refresh = vi.fn(() => Promise.resolve());
    const pending = item({ status: 'pending' });
    const { rerender } = renderHook(
      ({ value }: { value: ChainActivityItem | null }) => {
        usePendingPoll(value, refresh);
      },
      { initialProps: { value: pending } },
    );

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenLastCalledWith('ton');

    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    expect(refresh).toHaveBeenCalledTimes(2);

    act(() => {
      vi.advanceTimersByTime(45_000);
    });
    expect(refresh).toHaveBeenCalledTimes(3);

    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(refresh).toHaveBeenCalledTimes(4);

    // Resolving the row stops the poller immediately.
    rerender({ value: item({ status: 'ok' }) });
    const calls = refresh.mock.calls.length;
    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(refresh).toHaveBeenCalledTimes(calls);
  });

  it('never exceeds the poll budget', () => {
    vi.useFakeTimers();
    const refresh = vi.fn(() => Promise.resolve());
    renderHook(() => {
      usePendingPoll(item({ status: 'pending' }), refresh);
    });
    act(() => {
      vi.advanceTimersByTime(10 * 60_000);
    });
    expect(refresh).toHaveBeenCalledTimes(PENDING_MAX_POLLS);
    expect(PENDING_MAX_POLLS).toBe(4);
  });
});

describe('usePendingPoll chain routing', () => {
  it('polls only the chain that owns the pending row', () => {
    vi.useFakeTimers();
    const refresh = vi.fn(() => Promise.resolve());
    renderHook(() => {
      usePendingPoll(item({ status: 'pending', chainId: 'evm' }), refresh);
    });
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(refresh).toHaveBeenCalledWith('evm');
  });
});

/**
 * Coin Detail (DESIGN.md §5.4) — live balance and activity only.
 *
 * Inert previews (fake chart, tokenomics, Buy/Sell) were removed: every action shown here works.
 */
import { useMemo } from 'react';
import { formatChange, formatUsd } from '@onezerowallet/chain-ton';
import type { ChainActivityItem } from '@onezerowallet/core';
import { getEvmNetwork, type EvmActivityItem } from '@onezerowallet/chain-evm';
import { t } from '../i18n';
import type { AssetView } from './asset';
import {
  activityStatusLabel,
  clockTime,
  dateLabel,
  displaySymbol,
  groupActivity,
  shortAddress,
} from './asset';
import { usePreferences } from './preferences';
import { Card, PhoneFrame, ScreenHeader, SectionHeader, TokenAvatar } from './common';
import { ArrowDownIcon, SendIcon, SwapIcon } from './icons';

export function CoinDetailScreen({
  asset,
  activity,
  change24h = null,
  onBack,
  onDeposit,
  onSend,
  onSwap,
  onOpenTx,
}: {
  asset: AssetView;
  activity: ChainActivityItem[];
  change24h?: number | null;
  onBack: () => void;
  onDeposit: () => void;
  onSend: (asset: AssetView) => void;
  onSwap: (asset: AssetView) => void;
  onOpenTx: (item: ChainActivityItem) => void;
}) {
  const { guard, masked } = usePreferences();

  const filtered = useMemo(
    () =>
      activity.filter((item) => {
        if (item.chainId !== asset.chain) return false;
        if (displaySymbol(item.symbol).toUpperCase() !== asset.symbol.toUpperCase()) return false;
        // EVM: the same symbol (e.g. USDC, ETH) exists on several networks — match the network too.
        if (asset.chain === 'evm') {
          return (item as EvmActivityItem).network === asset.network;
        }
        return true;
      }),
    [activity, asset.symbol, asset.chain, asset.network],
  );
  const groups = groupActivity(filtered);

  const balanceText = asset.live ? `${asset.balance} ${asset.symbol}` : '—';
  const fiatText = asset.usdValue === null ? '—' : formatUsd(asset.usdValue);
  const chainLabel =
    asset.chain === 'evm' && asset.network
      ? getEvmNetwork(asset.network).name
      : asset.chain === 'sol'
        ? 'Solana'
        : asset.chain === 'btc'
          ? 'Bitcoin'
          : asset.chain === 'xrp'
            ? 'XRP Ledger'
            : 'TON';

  return (
    <PhoneFrame>
      <ScreenHeader title={asset.name} onBack={onBack} />
      <main className="flex flex-1 flex-col gap-4 px-4 pb-10">
        <section className="flex flex-col items-center gap-2 pt-1 text-center">
          <TokenAvatar
            symbol={asset.symbol}
            address={asset.chain === 'ton' && asset.standard !== 'native' ? asset.id : undefined}
            size={56}
            chainBadge={asset.showChainBadge ? asset.chainBadge : undefined}
            chainLabel={asset.badge}
          />
          <p
            data-testid="coin-balance"
            className="tabular text-[34px] font-extrabold tracking-[-0.025em] text-ink"
          >
            {guard(balanceText)}
          </p>
          <span className="rounded-full bg-surface-secondary px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.02em] text-ink-2">
            {asset.badge}
          </span>
          <div className="flex items-center gap-2">
            <span className="tabular text-[13px] font-medium text-ink-2">{guard(fiatText)}</span>
            {change24h !== null ? (
              <span
                className={`tabular rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  change24h >= 0
                    ? 'bg-positive-bg text-positive'
                    : 'bg-surface-secondary text-negative'
                }`}
              >
                {formatChange(change24h)}
              </span>
            ) : null}
          </div>
        </section>

        <div className={`grid gap-2 ${asset.chain === 'ton' ? 'grid-cols-3' : 'grid-cols-2'}`}>
          {(
            [
              {
                id: 'receive',
                label: 'Receive',
                icon: <ArrowDownIcon size={19} />,
                run: onDeposit,
              },
              // Swaps are TON-only in v1 (EVM swaps are out of scope for PR 4).
              ...(asset.chain === 'ton'
                ? [
                    {
                      id: 'swap',
                      label: 'Swap',
                      icon: <SwapIcon size={19} />,
                      run: () => {
                        onSwap(asset);
                      },
                    },
                  ]
                : []),
              {
                id: 'send',
                label: 'Send',
                icon: <SendIcon size={19} />,
                run: () => {
                  onSend(asset);
                },
              },
            ] as const
          ).map((action) => (
            <button
              key={action.id}
              type="button"
              onClick={action.run}
              aria-label={action.label}
              className="pressable flex flex-col items-center gap-1.5 rounded-2xl bg-surface py-3 text-ink shadow-card focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)]"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-secondary text-ink">
                {action.icon}
              </span>
              <span className="text-[11.5px] font-semibold text-ink-2">{action.label}</span>
            </button>
          ))}
        </div>

        <Card className="flex flex-col gap-3 p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-bold text-ink">Info & Tokenomics</h2>
            <span className="rounded-full bg-surface-secondary px-2 py-1 text-[10px] font-bold uppercase tracking-[0.02em] text-ink-muted">
              Preview
            </span>
          </div>
          <p className="text-[12.5px] leading-relaxed text-ink-2">
            {asset.name} is a {chainLabel} asset. Market statistics appear here once the live market
            feed ships.
          </p>
          <div className="flex flex-wrap gap-2">
            {['𝕏 X', 'Telegram', 'Website'].map((label) => (
              <span
                key={label}
                className="rounded-full bg-surface-secondary px-3 py-1.5 text-[11.5px] font-semibold text-ink-2"
              >
                {label}
              </span>
            ))}
          </div>
          <div className="h-px bg-hairline" />
          <div className="flex flex-col gap-2 text-[13px]">
            <div className="flex items-center justify-between">
              <span className="text-ink-2">Market Cap</span>
              <span className="font-semibold text-ink">—</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink-2">Circulating Supply</span>
              <span className="font-semibold text-ink">—</span>
            </div>
          </div>
        </Card>

        <div>
          <SectionHeader>Activity</SectionHeader>
          <Card>
            {filtered.length === 0 ? (
              <p className="px-4 py-6 text-center text-[13px] text-ink-muted">
                {t('home.activityEmpty')}
              </p>
            ) : (
              groups.map((group, groupIndex) => (
                <div key={`${group.label}-${String(groupIndex)}`}>
                  <div className="flex justify-center bg-surface-secondary py-1.5">
                    <span className="rounded-full bg-surface-elevated px-3 py-1 text-[10.5px] font-semibold uppercase tracking-[0.02em] text-ink-2">
                      {group.label}
                    </span>
                  </div>
                  {group.items.map((item, index) => (
                    <div key={item.id}>
                      {index > 0 ? (
                        <div className="ml-16 h-px bg-hairline" aria-hidden="true" />
                      ) : null}
                      <button
                        type="button"
                        data-testid={`coin-activity-${item.id}`}
                        onClick={() => {
                          onOpenTx(item);
                        }}
                        className="pressable flex w-full items-center gap-3 px-4 py-[14px] text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--accent-link)]"
                      >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-secondary text-[14px] font-bold text-ink-2">
                          {item.direction === 'in' ? '↙' : '↗'}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[14.5px] font-semibold text-ink">
                            {activityStatusLabel(item)}
                          </span>
                          <span className="block truncate text-[12.5px] text-ink-2">
                            {shortAddress(item.counterparty)} · {clockTime(item.timestamp)} ·{' '}
                            {dateLabel(item.timestamp)}
                          </span>
                        </span>
                        <span
                          className={`tabular text-[14.5px] font-semibold ${
                            item.direction === 'in' ? 'text-positive' : 'text-ink'
                          }`}
                        >
                          {item.direction === 'in' ? '+' : '-'}
                          {guard(item.amount)} {displaySymbol(item.symbol)}
                        </span>
                      </button>
                    </div>
                  ))}
                </div>
              ))
            )}
          </Card>
        </div>

        {masked ? (
          <p className="text-center text-[11.5px] text-ink-muted">
            Balances are hidden by privacy mode.
          </p>
        ) : null}
      </main>
    </PhoneFrame>
  );
}

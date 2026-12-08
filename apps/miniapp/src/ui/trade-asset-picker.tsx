/**
 * Trade asset picker: a compact trigger that opens a grouped, rank-ordered list.
 *
 * A native `<select>` cannot carry branded marks or coin group headers, so the list is a custom
 * listbox: one subtle header per canonical coin (`TON`, `USDT`, `BTC`, …) with its multi-chain
 * variants underneath, ordered by market volume rank (see `trade-asset-groups.ts`). Tokens and
 * networks render the branded inline-SVG marks from `ui/coin-icons`.
 */
import { useEffect, useRef, useState } from 'react';
import type { SwapAssetOption } from '../swap/assets';
import { groupTradeAssets } from './trade-asset-groups';
import { TokenAvatar } from '../components/TokenAvatar';
import { ChevronDownIcon } from './icons';

export interface TradeAssetPickerProps {
  /** `data-testid` of the trigger; option rows append `-option-<key>`. */
  testId: string;
  label: string;
  value: string;
  assets: SwapAssetOption[];
  /** Chain badge ticker for the selected asset, when one should be shown. */
  badgeFor?: ((asset: SwapAssetOption | undefined) => string | undefined) | undefined;
  onChange: (key: string) => void;
}

export function TradeAssetPicker({
  testId,
  label,
  value,
  assets,
  badgeFor,
  onChange,
}: TradeAssetPickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const selected = assets.find((asset) => asset.key === value);
  const groups = groupTradeAssets(assets);

  // Close on an outside pointer press or Escape; the listbox is a popover, not a modal.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        data-testid={testId}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setOpen((current) => !current);
        }}
        className="pressable flex items-center gap-1.5 rounded-full bg-surface-secondary py-1 pl-1.5 pr-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)]"
      >
        <TokenAvatar symbol={selected?.symbol ?? '—'} chainBadge={badgeFor?.(selected)} size={20} />
        <span className="text-[12px] font-bold text-ink">
          {selected ? `${selected.symbol} · ${selected.chain}` : '—'}
        </span>
        <ChevronDownIcon size={13} className="text-ink-2" />
      </button>

      {open ? (
        <>
          <button
            type="button"
            aria-hidden="true"
            tabIndex={-1}
            onClick={() => {
              setOpen(false);
            }}
            className="fixed inset-0 z-20 cursor-default bg-transparent"
          />
          <div
            role="listbox"
            aria-label={`${label} options`}
            className="absolute right-0 z-30 mt-2 max-h-[340px] w-[240px] overflow-y-auto rounded-[18px] bg-surface p-1.5 shadow-card ring-1 ring-hairline"
          >
            {groups.map((group) => (
              <div key={group.coin} role="group" aria-label={group.coin}>
                <p className="px-2 pb-0.5 pt-2 text-[10.5px] font-extrabold uppercase tracking-[0.08em] text-ink-muted">
                  {group.coin}
                </p>
                {group.assets.map((asset) => {
                  const active = asset.key === value;
                  return (
                    <button
                      key={asset.key}
                      type="button"
                      role="option"
                      aria-selected={active}
                      data-testid={`${testId}-option-${asset.key}`}
                      data-value={asset.key}
                      onClick={() => {
                        onChange(asset.key);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center gap-2 rounded-[13px] px-2 py-1.5 text-left ${
                        active ? 'bg-surface-elevated' : 'hover:bg-surface-secondary'
                      }`}
                    >
                      <TokenAvatar symbol={asset.symbol} chainBadge={badgeFor?.(asset)} size={24} />
                      <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-ink">
                        {asset.symbol} · {asset.chain}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

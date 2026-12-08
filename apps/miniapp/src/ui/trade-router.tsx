/**
 * Unified Trade screen. One pair picker covers every enabled asset; the engine is chosen
 * automatically: TON ↔ TON uses STON.fi DEX v2, any cross-chain pair uses the provider.
 *
 * The two-card layout (You sell + amount, ⇅, You buy + quoted output) is owned here so both
 * engines render identically; engines only add quote details, fees and the action button.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PublicAccountInfo, VaultManager } from '@onezerowallet/crypto-vault';
import { normalizeTokenSymbol, type TonNetwork, type TonPortfolio } from '@onezerowallet/chain-ton';
import { formatUnits } from '@onezerowallet/chain-evm';
import type { SwapAssetOption } from '../swap/assets';
import type { CrossSwapApi } from '../swap/api';
import type { TonReadApi, TonStakeApi, TonSwapApi, TonWriteApi } from '../ton/api';
import type { EvmApi } from '../evm/api';
import type { SolApi } from '../sol/api';
import type { BtcApi } from '../btc/api';
import type { XrpApi } from '../xrp/api';
import { Notice, ScreenHeader } from './common';
import { StonTradeScreen } from './trade';
import { CrossChainTradeScreen } from './crosschain-trade';
import { sanitizeDecimal } from './amount-input';
import { orderedTradeAssets } from './trade-asset-groups';
import { TradeAssetPicker } from './trade-asset-picker';

export interface TradeScreenProps {
  signingDisabled: boolean;
  manager: VaultManager;
  info: PublicAccountInfo;
  portfolio: TonPortfolio;
  api: TonReadApi & TonWriteApi & TonSwapApi & TonStakeApi;
  network: TonNetwork;
  prefillOfferId?: string | undefined;
  onBack: () => void;
  onSubmitted: (
    decoded: Parameters<Parameters<typeof StonTradeScreen>[0]['onSubmitted']>[0],
    asset: { symbol: string; decimals: number; amountRaw?: string | undefined },
  ) => void;
  swapAssets: SwapAssetOption[];
  evmApi: EvmApi;
  solApi: SolApi;
  btcApi: BtcApi;
  xrpApi: XrpApi;
  swapApi: CrossSwapApi;
}

const CHAIN_BADGE: Record<string, string | undefined> = {
  ton: 'TON',
  ethereum: 'ETH',
  base: 'BASE',
  arbitrum: 'ARB',
  bsc: 'BNB',
  polygon: 'POL',
  solana: 'SOL',
  bitcoin: 'BTC',
  xrp: 'XRP',
  tron: 'TRON',
};

/** L1 native coins omit the badge; L2 native ETH and every token keep it. */
export function badgeFor(asset: SwapAssetOption | undefined): string | undefined {
  if (!asset) return undefined;
  if (asset.assetId === 'native' && asset.chain !== 'base' && asset.chain !== 'arbitrum') {
    return undefined;
  }
  return CHAIN_BADGE[asset.chain];
}

function swapKeyForPrefill(
  assets: SwapAssetOption[],
  prefillOfferId: string | undefined,
): string | undefined {
  if (!prefillOfferId) return undefined;
  return assets.find((asset) => asset.key === prefillOfferId || asset.assetId === prefillOfferId)
    ?.key;
}

function defaultBuyKey(assets: SwapAssetOption[], fromKey: string): string {
  // Prefer USD₮ on TON so web and mobile open with the same default pair. STON.fi labels Tether
  // `USD₮`, so compare the normalized symbol rather than the raw provider string.
  const usdt = assets.find(
    (asset) =>
      asset.key !== fromKey &&
      asset.chain === 'ton' &&
      normalizeTokenSymbol(asset.symbol) === 'USDT',
  );
  return usdt?.key ?? assets.find((asset) => asset.key !== fromKey)?.key ?? '';
}

function maxAmountFor(asset: SwapAssetOption | undefined): string {
  if (!asset) return '';
  try {
    return formatUnits(BigInt(asset.balanceRaw), asset.decimals);
  } catch {
    return '';
  }
}

export function TradeScreen(props: TradeScreenProps) {
  // Grouped by canonical coin and ranked by market volume (TON ecosystem first), so the first
  // row is native TON and every multi-chain coin reads top-to-bottom in one block.
  const assets = useMemo(() => orderedTradeAssets(props.swapAssets), [props.swapAssets]);
  const initialFrom = swapKeyForPrefill(assets, props.prefillOfferId) ?? assets[0]?.key ?? '';
  const [fromKey, setFromKey] = useState(initialFrom);
  const [toKey, setToKey] = useState(defaultBuyKey(assets, initialFrom));
  const [amount, setAmount] = useState('');
  const [buyOutput, setBuyOutput] = useState<{ toAmount: string; symbol: string } | null>(null);
  /** Why the TON quote failed, so a 0.0 "You buy" is never silently disabled. */
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const from = useMemo(() => assets.find((asset) => asset.key === fromKey), [assets, fromKey]);
  const to = useMemo(() => assets.find((asset) => asset.key === toKey), [assets, toKey]);

  // The pair picker is populated asynchronously. If the Trade screen mounts before the asset
  // list arrives (or a key disappears after a refresh), re-seat the selection so the You sell /
  // You buy cards always show a real asset instead of a blank pair.
  useEffect(() => {
    if (assets.length === 0) return;
    if (!assets.some((asset) => asset.key === fromKey)) {
      const nextFrom = assets[0]?.key ?? '';
      setFromKey(nextFrom);
      setToKey(defaultBuyKey(assets, nextFrom));
      setBuyOutput(null);
      return;
    }
    if (!assets.some((asset) => asset.key === toKey)) {
      setToKey(defaultBuyKey(assets, fromKey));
      setBuyOutput(null);
    }
  }, [assets, fromKey, toKey]);

  const bothTon = from?.chain === 'ton' && to?.chain === 'ton';
  const crossSupported =
    from !== undefined &&
    to !== undefined &&
    from.key !== to.key &&
    from.crossChain &&
    to.crossChain;

  const handleQuoteError = useCallback((message: string | null) => {
    setQuoteError(message);
  }, []);

  const handleQuote = useCallback((out: { toAmount: string; symbol: string } | null) => {
    setBuyOutput((current) => {
      if (out === null) return current === null ? current : null;
      if (current?.toAmount === out.toAmount && current.symbol === out.symbol) return current;
      return out;
    });
  }, []);

  const flip = (): void => {
    setFromKey(toKey);
    setToKey(fromKey);
    setAmount('');
    setBuyOutput(null);
  };

  return (
    <div className="bg-canvas">
      <div className="mx-auto w-full max-w-[430px]">
        <ScreenHeader title="Trade" onBack={props.onBack} />

        <main className="flex flex-col gap-2 px-4 pt-3">
          <div data-testid="trade-sell-card" className="rounded-[22px] bg-surface p-4 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-semibold text-ink-2">You sell</span>
              <div className="flex items-center gap-2">
                <TradeAssetPicker
                  testId="trade-from"
                  label="You sell asset"
                  value={fromKey}
                  assets={assets}
                  badgeFor={badgeFor}
                  onChange={(key) => {
                    setFromKey(key);
                    setAmount('');
                    setBuyOutput(null);
                  }}
                />
              </div>
            </div>
            <div className="mt-3 flex items-center gap-2">
              <input
                id="trade-amount"
                data-testid="trade-amount"
                aria-label="Amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={amount}
                onChange={(event) => {
                  setAmount(sanitizeDecimal(event.target.value));
                }}
                placeholder="0.0"
                className="tabular min-w-0 flex-1 bg-transparent font-mono text-[30px] font-extrabold tracking-[-0.02em] text-ink placeholder:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)]"
              />
              <button
                type="button"
                onClick={() => {
                  setAmount(maxAmountFor(from));
                }}
                className="pressable rounded-full bg-surface-secondary px-3 py-1.5 text-[11.5px] font-bold text-accent-link"
              >
                Max
              </button>
            </div>
            <p className="mt-1 text-[12px] text-ink-muted">
              Balance{' '}
              {from
                ? `${from.symbol} ${formatUnits(BigInt(from.balanceRaw || '0'), from.decimals)}`
                : '—'}
            </p>
          </div>

          <div className="relative flex h-0 items-center justify-center">
            <button
              type="button"
              aria-label="Flip assets"
              data-testid="trade-flip"
              onClick={flip}
              className="pressable absolute -top-5 flex h-10 w-10 items-center justify-center rounded-full bg-swap text-[16px] font-bold text-white shadow-card"
            >
              ⇅
            </button>
          </div>

          <div data-testid="trade-buy-card" className="rounded-[22px] bg-surface p-4 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-semibold text-ink-2">You buy</span>
              <div className="flex items-center gap-2">
                <TradeAssetPicker
                  testId="trade-to"
                  label="You buy asset"
                  value={toKey}
                  assets={assets}
                  badgeFor={badgeFor}
                  onChange={(key) => {
                    setToKey(key);
                    setBuyOutput(null);
                  }}
                />
              </div>
            </div>
            <p
              data-testid="trade-output"
              className="tabular mt-3 truncate text-[30px] font-extrabold tracking-[-0.02em] text-ink-muted"
            >
              {buyOutput && Number.parseFloat(buyOutput.toAmount) > 0
                ? `${buyOutput.toAmount} ${buyOutput.symbol}`
                : '0.0'}
            </p>
          </div>

          {from && to && from.key === to.key ? (
            <Notice tone="warning">Choose two different assets.</Notice>
          ) : null}

          {bothTon &&
          quoteError !== null &&
          (buyOutput === null || !(Number.parseFloat(buyOutput.toAmount) > 0)) ? (
            <p
              data-testid="trade-quote-error"
              className="px-1 text-[12px] font-semibold text-negative"
            >
              {quoteError}
            </p>
          ) : null}

          {bothTon ? (
            <StonTradeScreen
              signingDisabled={props.signingDisabled}
              manager={props.manager}
              info={props.info}
              portfolio={props.portfolio}
              api={props.api}
              network={props.network}
              onBack={props.onBack}
              onSubmitted={props.onSubmitted}
              hideHeader
              hideSelectors
              hideCards
              amountOverride={amount}
              onQuoteChange={handleQuote}
              onQuoteError={handleQuoteError}
              offerIdOverride={from.assetId}
              askIdOverride={to.assetId}
            />
          ) : crossSupported ? (
            <CrossChainTradeScreen
              manager={props.manager}
              info={props.info}
              network={props.network}
              assets={assets}
              tonApi={props.api}
              evmApi={props.evmApi}
              solApi={props.solApi}
              btcApi={props.btcApi}
              xrpApi={props.xrpApi}
              swapApi={props.swapApi}
              signingDisabled={props.signingDisabled}
              onBack={props.onBack}
              onTonPair={() => {}}
              hideHeader
              hideSelectors
              hideCards
              amountOverride={amount}
              onUseMin={setAmount}
              onQuoteChange={handleQuote}
              fromOverride={fromKey}
              toOverride={toKey}
            />
          ) : from && to && from.key !== to.key ? (
            <Notice tone="warning">
              This asset is available for TON swaps only. Choose another asset for a cross-chain
              swap.
            </Notice>
          ) : null}
        </main>
      </div>
    </div>
  );
}

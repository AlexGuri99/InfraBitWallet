/**
 * Unified Trade screen. One pair picker covers every enabled asset; the engine is chosen
 * automatically: TON ↔ TON uses STON.fi DEX v2, any cross-chain pair uses the provider.
 */
import { useMemo, useState } from 'react';
import type { PublicAccountInfo, VaultManager } from '@onezerowallet/crypto-vault';
import type { TonNetwork, TonPortfolio } from '@onezerowallet/chain-ton';
import type { SwapAssetOption } from '../swap/assets';
import type { CrossSwapApi } from '../swap/api';
import type { TonReadApi, TonStakeApi, TonSwapApi, TonWriteApi } from '../ton/api';
import type { EvmApi } from '../evm/api';
import type { SolApi } from '../sol/api';
import type { BtcApi } from '../btc/api';
import type { XrpApi } from '../xrp/api';
import { Notice, ScreenHeader, TokenAvatar } from './common';
import { StonTradeScreen } from './trade';
import { CrossChainTradeScreen } from './crosschain-trade';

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

export function TradeScreen(props: TradeScreenProps) {
  const assets = props.swapAssets;
  const initialFrom = swapKeyForPrefill(assets, props.prefillOfferId) ?? assets[0]?.key ?? '';
  const [fromKey, setFromKey] = useState(initialFrom);
  const [toKey, setToKey] = useState(assets.find((asset) => asset.key !== initialFrom)?.key ?? '');

  const from = useMemo(() => assets.find((asset) => asset.key === fromKey), [assets, fromKey]);
  const to = useMemo(() => assets.find((asset) => asset.key === toKey), [assets, toKey]);

  const bothTon = from?.chain === 'ton' && to?.chain === 'ton';
  const crossSupported =
    from !== undefined &&
    to !== undefined &&
    from.key !== to.key &&
    from.crossChain &&
    to.crossChain;

  const flip = (): void => {
    setFromKey(toKey);
    setToKey(fromKey);
  };

  return (
    <div className="bg-canvas">
      <div className="mx-auto w-full max-w-[430px]">
        <ScreenHeader title="Trade" onBack={props.onBack} />
        <div className="flex flex-col gap-2 px-4 pt-3">
          <label className="text-[12.5px] font-semibold text-ink-2" htmlFor="trade-from">
            You sell
          </label>
          <div className="flex items-center gap-3 rounded-2xl border border-hairline bg-surface px-3 py-2">
            <TokenAvatar symbol={from?.symbol ?? 'TON'} chainBadge={badgeFor(from)} size={32} />
            <select
              id="trade-from"
              data-testid="trade-from"
              className="min-h-10 flex-1 bg-transparent text-[15px] font-semibold text-ink focus:outline-none"
              value={fromKey}
              onChange={(event) => {
                setFromKey(event.target.value);
              }}
            >
              {assets.map((asset) => (
                <option key={asset.key} value={asset.key}>
                  {asset.symbol} · {asset.chain}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-center">
            <button
              type="button"
              aria-label="Flip assets"
              data-testid="trade-flip"
              onClick={flip}
              className="pressable flex h-9 w-9 items-center justify-center rounded-full bg-swap text-[16px] font-bold text-white shadow-card"
            >
              ⇅
            </button>
          </div>

          <label className="text-[12.5px] font-semibold text-ink-2" htmlFor="trade-to">
            You buy
          </label>
          <div className="flex items-center gap-3 rounded-2xl border border-hairline bg-surface px-3 py-2">
            <TokenAvatar symbol={to?.symbol ?? 'ETH'} chainBadge={badgeFor(to)} size={32} />
            <select
              id="trade-to"
              data-testid="trade-to"
              className="min-h-10 flex-1 bg-transparent text-[15px] font-semibold text-ink focus:outline-none"
              value={toKey}
              onChange={(event) => {
                setToKey(event.target.value);
              }}
            >
              {assets.map((asset) => (
                <option key={asset.key} value={asset.key}>
                  {asset.symbol} · {asset.chain}
                </option>
              ))}
            </select>
          </div>
        </div>
        {from && to && from.key === to.key ? (
          <div className="px-4 pt-3">
            <Notice tone="warning">Choose two different assets.</Notice>
          </div>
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
            fromOverride={fromKey}
            toOverride={toKey}
          />
        ) : from && to && from.key !== to.key ? (
          <div className="px-4 pt-3">
            <Notice tone="warning">
              This asset is available for TON swaps only. Choose another asset for a cross-chain
              swap.
            </Notice>
          </div>
        ) : null}
      </div>
    </div>
  );
}

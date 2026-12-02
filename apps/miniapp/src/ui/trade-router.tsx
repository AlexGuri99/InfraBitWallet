/**
 * Trade entry point. TON ↔ TON pairs use the STON.fi DEX route; every other pair uses the
 * non-custodial cross-chain provider. The pair picker lives in the cross-chain view and hands
 * TON-only pairs back to STON.fi automatically.
 */
import { useState } from 'react';
import type { PublicAccountInfo, VaultManager } from '@onezerowallet/crypto-vault';
import type { TonNetwork, TonPortfolio } from '@onezerowallet/chain-ton';
import type { SwapAssetOption } from '../swap/assets';
import type { CrossSwapApi } from '../swap/api';
import type { TonReadApi, TonStakeApi, TonSwapApi, TonWriteApi } from '../ton/api';
import type { EvmApi } from '../evm/api';
import type { SolApi } from '../sol/api';
import type { BtcApi } from '../btc/api';
import type { XrpApi } from '../xrp/api';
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

export function TradeScreen(props: TradeScreenProps) {
  const [mode, setMode] = useState<'ston' | 'cross'>('ston');
  const [stonPrefill, setStonPrefill] = useState<string | undefined>(props.prefillOfferId);

  return (
    <div className="bg-canvas">
      <div className="mx-auto w-full max-w-[430px]">
        <div className="flex gap-2 px-4 pt-3" role="tablist" aria-label="Swap mode">
          {(
            [
              { id: 'ston', label: 'TON · STON.fi' },
              { id: 'cross', label: 'Cross-chain' },
            ] as const
          ).map((option) => (
            <button
              key={option.id}
              type="button"
              role="tab"
              aria-selected={mode === option.id}
              data-testid={`trade-mode-${option.id}`}
              onClick={() => {
                setMode(option.id);
              }}
              className={`pressable flex-1 rounded-full px-4 py-2 text-[13px] font-semibold ${
                mode === option.id
                  ? 'bg-accent-primary text-accent-ink'
                  : 'bg-surface-secondary text-ink-2'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        {mode === 'ston' ? (
          <StonTradeScreen
            signingDisabled={props.signingDisabled}
            manager={props.manager}
            info={props.info}
            portfolio={props.portfolio}
            api={props.api}
            network={props.network}
            onBack={props.onBack}
            onSubmitted={props.onSubmitted}
            {...(stonPrefill !== undefined ? { prefillOfferId: stonPrefill } : {})}
          />
        ) : (
          <CrossChainTradeScreen
            manager={props.manager}
            info={props.info}
            network={props.network}
            assets={props.swapAssets}
            tonApi={props.api}
            evmApi={props.evmApi}
            solApi={props.solApi}
            btcApi={props.btcApi}
            xrpApi={props.xrpApi}
            swapApi={props.swapApi}
            signingDisabled={props.signingDisabled}
            onBack={props.onBack}
            onTonPair={(from) => {
              setStonPrefill(from.assetId === 'native' ? 'ton' : from.assetId);
              setMode('ston');
            }}
          />
        )}
      </div>
    </div>
  );
}

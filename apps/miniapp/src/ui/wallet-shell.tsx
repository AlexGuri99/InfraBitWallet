/**
 * Wallet shell: owns live TON data, tab state and drill-in routing.
 *
 * Data comes only from the same-origin `/api/ton/*` proxy. The shell keeps no secret — only the
 * vault manager it was handed and public chain data.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { VaultManager } from '@onezerowallet/crypto-vault';
import type { ChainActivityItem } from '@onezerowallet/core';
import {
  filterActivity,
  formatDecimal,
  toChainActivityItem,
  type DecodedSignedTransfer,
  type TonPortfolio,
} from '@onezerowallet/chain-ton';
import type { AssetView } from './asset';
import { tonAssetView } from './asset';
import type { Load } from './home';
import { WalletHome } from './home';
import type { WalletTab } from './nav';
import { createChainRegistry, primaryChain } from './chains';
import { PhoneFrame } from './common';
import { DepositScreen } from './deposit';
import { SendScreen, type SendPrefill } from './send';
import { TradeScreen } from './trade';
import { EarnScreen } from './earn';
import { CoinDetailScreen } from './coin-detail';
import { TxDetailScreen } from './tx-detail';
import { MarketScreen } from './market';
import { AssistantScreen } from './assistant';
import { SettingsTab } from './wallet';
import { WalletManagerScreen } from './wallets';
import type { TonReadApi, TonStakeApi, TonSwapApi, TonWriteApi } from '../ton/api';
import type { BiometryApi } from '../adapters/biometry';
import { FEATURES } from './features';
import { useToast } from './toast';
import { FullscreenProvider } from '../telegram/fullscreen';
import { t } from '../i18n';
import { activeTonAddress, DEFAULT_TON_CONFIG, type TonConfig } from './network';

/** Test/fixture default only — the runtime network always comes from `/api/ton/config`. */
export const UI_TON_NETWORK = 'testnet' as const;

type Route =
  | { kind: 'root' }
  | { kind: 'wallets' }
  | { kind: 'deposit' }
  | { kind: 'send'; prefill: SendPrefill }
  | { kind: 'trade'; prefillOfferId?: string | undefined }
  | { kind: 'earn' }
  | { kind: 'coin'; asset: AssetView }
  | { kind: 'tx'; item: ChainActivityItem };

function placeholderAssets(
  state: 'loading' | 'error',
  nativeSymbol: string,
  nativeDecimals: number,
): AssetView[] {
  const mark = state === 'error' ? '—' : '…';
  const rows: AssetView[] = [
    {
      key: 'placeholder-ton',
      id: 'ton',
      symbol: nativeSymbol,
      name: 'Gram',
      decimals: nativeDecimals,
      standard: 'native',
      balanceRaw: '0',
      balance: mark,
      usdValue: null,
      chain: 'ton',
      badge: 'TON',
      live: false,
      trust: 'verified',
      testId: 'asset-TON',
    },
    {
      key: 'placeholder-usdt',
      id: 'usdt',
      symbol: 'USDT',
      name: 'Tether USD',
      decimals: 6,
      standard: 'jetton',
      balanceRaw: '0',
      balance: mark,
      usdValue: null,
      chain: 'ton',
      badge: 'TON · Jetton',
      live: false,
      trust: 'verified',
      testId: 'asset-USDT',
    },
  ];
  return rows;
}

function WalletShellContent({
  manager,
  api,
  biometry,
  tonConfig = DEFAULT_TON_CONFIG,
  tab,
  onTabChange,
  onLock,
  onRevealPhrase,
  onTestBackup,
  onWiped,
}: {
  manager: VaultManager;
  api: TonReadApi & TonWriteApi & TonSwapApi & TonStakeApi;
  biometry: BiometryApi;
  tonConfig?: TonConfig | undefined;
  tab: WalletTab;
  onTabChange: (tab: WalletTab) => void;
  onLock: () => void;
  onRevealPhrase: () => void;
  onTestBackup: () => void;
  onWiped: () => void;
}) {
  const [, setWalletVersion] = useState(0);
  const network = tonConfig.network;
  // Chains are looked up through the registry; TON is the only enabled adapter in PR 3.
  const registry = useMemo(() => createChainRegistry(network), [network]);
  const chainMetadata = primaryChain(registry)?.metadata;
  const nativeSymbol = chainMetadata?.nativeSymbol ?? 'GRAM';
  const session = manager.getSession();
  const info = session?.getPublicInfo(0) ?? null;
  const tonAddress = info ? activeTonAddress(info.ton, network) : '';
  const activeWalletLabel =
    session?.listWallets().find((wallet) => wallet.active)?.label ?? t('home.wallets');
  const toast = useToast();
  const [route, setRoute] = useState<Route>({ kind: 'root' });
  const [portfolio, setPortfolio] = useState<Load<TonPortfolio>>({ state: 'loading' });
  const [activity, setActivity] = useState<Load<ChainActivityItem[]>>({ state: 'loading' });
  const [pending, setPending] = useState<ChainActivityItem | null>(null);
  const baselineRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    if (!tonAddress) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPortfolio({ state: 'loading' });
    setActivity({ state: 'loading' });
    const [portfolioResult, activityResult] = await Promise.allSettled([
      api.getPortfolio(tonAddress, network, controller.signal),
      api.getActivity(tonAddress, network, 20, controller.signal),
    ]);
    if (controller.signal.aborted) return;
    setPortfolio(
      portfolioResult.status === 'fulfilled'
        ? { state: 'ready', value: portfolioResult.value }
        : { state: 'error' },
    );
    setActivity(
      activityResult.status === 'fulfilled'
        ? {
            state: 'ready',
            value: filterActivity(activityResult.value).map(toChainActivityItem),
          }
        : { state: 'error' },
    );
  }, [api, tonAddress, network]);

  useEffect(() => {
    void refresh();
    return () => {
      abortRef.current?.abort();
    };
  }, [refresh]);

  // While a submitted transfer is pending, poll and clear when Activity grows or after 60s.
  useEffect(() => {
    if (!pending) return;
    const interval = window.setInterval(() => {
      void refresh();
    }, 5000);
    const timeout = window.setTimeout(() => {
      setPending(null);
    }, 60_000);
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(timeout);
    };
  }, [pending, refresh]);

  useEffect(() => {
    if (!pending) return;
    if (activity.state === 'ready' && activity.value.length > baselineRef.current) {
      setPending(null);
    }
  }, [activity, pending]);

  const portfolioReady = portfolio.state === 'ready' ? portfolio.value : null;
  // v1 is a focused TON wallet: no TRON/EVM rows (deposit traps are hidden at source).
  const assets: AssetView[] = portfolioReady
    ? portfolioReady.assets.map(tonAssetView)
    : placeholderAssets(
        portfolio.state === 'error' ? 'error' : 'loading',
        nativeSymbol,
        chainMetadata?.nativeDecimals ?? 9,
      );
  const activityItems = activity.state === 'ready' ? activity.value : [];

  const openSend = (prefill: SendPrefill): void => {
    if (!portfolioReady) {
      toast.show(t('send.syncFirst'));
      return;
    }
    setRoute({ kind: 'send', prefill });
  };

  const handleSubmitted = (
    decoded: DecodedSignedTransfer,
    submittedAsset: { symbol: string; decimals: number; amountRaw?: string | undefined },
  ): void => {
    baselineRef.current = activity.state === 'ready' ? activity.value.length : 0;
    setPending({
      id: `pending-${decoded.messageHash.hex.slice(0, 12)}`,
      chainId: 'ton',
      direction: 'out',
      standard: decoded.asset.type === 'ton' ? 'native' : 'token',
      symbol: submittedAsset.symbol,
      decimals: submittedAsset.decimals,
      amountRaw: submittedAsset.amountRaw ?? decoded.amountRaw,
      amount: formatDecimal(submittedAsset.amountRaw ?? decoded.amountRaw, submittedAsset.decimals),
      counterparty: decoded.recipient,
      timestamp: Math.floor(Date.now() / 1000),
      feeRaw: '0',
      fee: '0',
      status: 'pending',
      hash: decoded.messageHash.base64,
      comment: decoded.comment,
      isScam: false,
      isBounce: false,
    });
  };

  const findAssetForItem = (item: ChainActivityItem): AssetView | undefined =>
    assets.find(
      (asset) =>
        asset.symbol.toUpperCase() === item.symbol.toUpperCase() &&
        (item.standard === 'native' ? asset.standard === 'native' : asset.standard === 'jetton'),
    );

  if (route.kind === 'wallets') {
    return (
      <WalletManagerScreen
        manager={manager}
        biometry={biometry}
        onBack={() => {
          setRoute({ kind: 'root' });
        }}
        onChanged={() => {
          setWalletVersion((value) => value + 1);
        }}
      />
    );
  }
  if (route.kind === 'deposit' && info) {
    return (
      <DepositScreen
        tonAddress={tonAddress}
        nativeSymbol={nativeSymbol}
        onBack={() => {
          setRoute({ kind: 'root' });
        }}
      />
    );
  }
  if (route.kind === 'send' && info && portfolioReady) {
    return (
      <SendScreen
        signingDisabled={tonConfig.signingDisabled}
        manager={manager}
        info={info}
        portfolio={portfolioReady}
        api={api}
        network={network}
        prefill={route.prefill}
        onBack={() => {
          setRoute({ kind: 'root' });
        }}
        onSubmitted={handleSubmitted}
      />
    );
  }
  if (route.kind === 'trade' && info && portfolioReady) {
    return (
      <TradeScreen
        signingDisabled={tonConfig.signingDisabled}
        manager={manager}
        info={info}
        portfolio={portfolioReady}
        api={api}
        network={network}
        onBack={() => {
          setRoute({ kind: 'root' });
        }}
        onSubmitted={handleSubmitted}
      />
    );
  }
  if (route.kind === 'earn' && info && portfolioReady) {
    return (
      <EarnScreen
        signingDisabled={tonConfig.signingDisabled}
        manager={manager}
        info={info}
        portfolio={portfolioReady}
        api={api}
        network={network}
        onBack={() => {
          setRoute({ kind: 'root' });
        }}
        onSubmitted={handleSubmitted}
      />
    );
  }
  if (route.kind === 'coin') {
    return (
      <CoinDetailScreen
        asset={route.asset}
        activity={activityItems}
        change24h={route.asset.standard === 'native' ? (portfolioReady?.change24h ?? null) : null}
        onBack={() => {
          setRoute({ kind: 'root' });
        }}
        onDeposit={() => {
          setRoute({ kind: 'deposit' });
        }}
        onSend={(asset) => {
          openSend({ assetId: asset.id });
        }}
        onSwap={(asset) => {
          setRoute({ kind: 'trade', prefillOfferId: asset.id });
        }}
        onOpenTx={(item) => {
          setRoute({ kind: 'tx', item });
        }}
      />
    );
  }
  if (route.kind === 'tx') {
    return (
      <TxDetailScreen
        item={route.item}
        network={network}
        onBack={() => {
          setRoute({ kind: 'root' });
        }}
        onRepeat={(item) => {
          const asset = findAssetForItem(item);
          openSend({ assetId: asset?.id, recipient: item.counterparty });
        }}
      />
    );
  }

  return (
    <div className="min-h-[100dvh] bg-canvas">
      {tonConfig.maintenanceBanner ? (
        <div
          role="status"
          className="sticky top-0 z-50 bg-hero px-4 py-2 text-center text-[12px] font-semibold text-hero-ink"
        >
          {tonConfig.maintenanceBanner}
        </div>
      ) : null}
      {tab === 'wallet' ? (
        <PhoneFrame>
          <main className="flex-1">
            <WalletHome
              tonAddress={tonAddress}
              walletLabel={activeWalletLabel}
              network={network}
              portfolio={portfolio}
              activity={activity}
              pending={pending}
              assets={assets}
              nativeSymbol={nativeSymbol}
              onRefresh={() => {
                void refresh();
              }}
              onOpenWallets={() => {
                setRoute({ kind: 'wallets' });
              }}
              onOpenDeposit={() => {
                setRoute({ kind: 'deposit' });
              }}
              onOpenSend={() => {
                openSend({});
              }}
              swapEnabled={tonConfig.swapEnabled}
              stakingEnabled={tonConfig.stakingEnabled}
              onOpenTrade={() => {
                setRoute({ kind: 'trade' });
              }}
              onOpenEarn={() => {
                setRoute({ kind: 'earn' });
              }}
              onOpenCoin={(asset) => {
                setRoute({ kind: 'coin', asset });
              }}
              onOpenTx={(item) => {
                setRoute({ kind: 'tx', item });
              }}
              onLock={onLock}
              onTabChange={onTabChange}
            />
          </main>
        </PhoneFrame>
      ) : null}

      {FEATURES.marketTab && tab === 'market' ? <MarketScreen /> : null}
      {FEATURES.assistantTab && tab === 'assistant' ? <AssistantScreen /> : null}
      {tab === 'settings' ? (
        <SettingsTab
          manager={manager}
          biometry={biometry}
          info={info}
          tonAddress={tonAddress}
          balanceUsd={portfolioReady?.totalUsd ?? null}
          walletLabel={activeWalletLabel}
          onManageWallets={() => {
            setRoute({ kind: 'wallets' });
          }}
          onBack={() => {
            onTabChange('wallet');
          }}
          onLock={onLock}
          onReveal={onRevealPhrase}
          onTestBackup={onTestBackup}
          onWiped={onWiped}
        />
      ) : null}
    </div>
  );
}

/** Fullscreen/safe-area context lives for the whole authenticated wallet shell. */
export function WalletShell(props: Parameters<typeof WalletShellContent>[0]) {
  return (
    <FullscreenProvider>
      <WalletShellContent {...props} />
    </FullscreenProvider>
  );
}

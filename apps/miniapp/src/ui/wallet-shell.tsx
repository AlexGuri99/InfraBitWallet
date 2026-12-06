/**
 * Wallet shell: owns live TON data, tab state and drill-in routing.
 *
 * Data comes only from the same-origin `/api/ton/*` proxy. The shell keeps no secret — only the
 * vault manager it was handed and public chain data.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { VaultManager } from '@onezerowallet/crypto-vault';
import type { ChainActivityItem, ChainId } from '@onezerowallet/core';
import { formatUnits } from '@onezerowallet/chain-evm';
import {
  filterActivity,
  formatDecimal,
  toChainActivityItem,
  type DecodedSignedTransfer,
  type TonPortfolio,
} from '@onezerowallet/chain-ton';
import type { EvmActivityItem, EvmAssetBalance, EvmPortfolio } from '@onezerowallet/chain-evm';
import type { SolActivityItem, SolAssetBalance, SolPortfolio } from '@onezerowallet/chain-sol';
import type { BtcActivityItem, BtcPortfolio } from '@onezerowallet/chain-btc';
import type { XrpActivityItem, XrpPortfolio } from '@onezerowallet/chain-xrp';
import type { AssetView } from './asset';
import {
  btcAssetView,
  evmAssetView,
  hasPositiveBalance,
  shouldShowEvmAsset,
  solAssetView,
  tronAssetView,
  tonAssetView,
  xrpAssetView,
} from './asset';
import type { Load } from './home';
import { WalletHome } from './home';
import type { WalletTab } from './nav';
import {
  btcChainEnabled,
  createChainRegistry,
  evmChainEnabled,
  primaryChain,
  solChainEnabled,
  xrpChainEnabled,
} from './chains';
import { PhoneFrame } from './common';
import { PENDING_TTL_MS, matchesPending } from './pending';
import { usePendingPoll } from './usePendingPoll';
import { DepositScreen } from './deposit';
import { SendScreen, type SendPrefill } from './send';
import { EvmSendScreen, type EvmSendPrefill } from './send-evm';
import { SolSendScreen, type SolSendPrefill } from './send-sol';
import { BtcSendScreen, type BtcSendPrefill } from './send-btc';
import { XrpSendScreen, type XrpSendPrefill } from './send-xrp';
import { TronSendScreen, type TronSendPrefill } from './send-tron';
import { createEvmApi, type EvmApi } from '../evm/api';
import { createSolApi, type SolApi } from '../sol/api';
import { createBtcApi, type BtcApi } from '../btc/api';
import { createXrpApi, type XrpApi } from '../xrp/api';
import {
  createTronApi,
  toTronChainActivityItem,
  type TronApi,
  type TronPortfolioApi,
} from '../tron/api';
import { createCrossSwapApi, type CrossSwapApi } from '../swap/api';
import { buildSwapAssets } from '../swap/assets';
import { TradeScreen } from './trade-router';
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

/** Same-origin EVM proxy client shared by every EVM surface. */
const defaultEvmApi = createEvmApi();

/** Same-origin Solana proxy client. */
const defaultSolApi = createSolApi();

/** Same-origin Bitcoin proxy client. */
const defaultBtcApi = createBtcApi();

/** Same-origin XRP proxy client. */
const defaultXrpApi = createXrpApi();
const defaultTronApi = createTronApi();

/** Same-origin cross-chain swap proxy client. */
const defaultSwapApi = createCrossSwapApi();

/** Abort check through a function so TypeScript does not narrow a readonly flag to `false`. */
function isAborted(signal: AbortSignal): boolean {
  return signal.aborted;
}

type Route =
  | { kind: 'root' }
  | { kind: 'wallets' }
  | { kind: 'deposit'; network?: 'ton' | 'evm' | 'sol' | 'btc' | 'xrp' | undefined }
  | { kind: 'send'; prefill: SendPrefill }
  | { kind: 'send-evm'; prefill: EvmSendPrefill }
  | { kind: 'send-sol'; prefill: SolSendPrefill }
  | { kind: 'send-btc'; prefill: BtcSendPrefill }
  | { kind: 'send-xrp'; prefill: XrpSendPrefill }
  | { kind: 'send-tron'; prefill: TronSendPrefill }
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
  evmApi = defaultEvmApi,
  solApi = defaultSolApi,
  btcApi = defaultBtcApi,
  xrpApi = defaultXrpApi,
  tronApi = defaultTronApi,
  swapApi = defaultSwapApi,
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
  /** Injectable EVM proxy client (same-origin by default). */
  evmApi?: EvmApi | undefined;
  /** Injectable Solana proxy client (same-origin by default). */
  solApi?: SolApi | undefined;
  /** Injectable Bitcoin proxy client (same-origin by default). */
  btcApi?: BtcApi | undefined;
  /** Injectable XRP proxy client (same-origin by default). */
  xrpApi?: XrpApi | undefined;
  /** Injectable TRON proxy client (same-origin by default). */
  tronApi?: TronApi | undefined;
  /** Injectable cross-chain swap proxy client (same-origin by default). */
  swapApi?: CrossSwapApi | undefined;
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
  const session = manager.getSession();
  const info = session?.getPublicInfo(0) ?? null;
  // TON is registered first and stays the primary/default network. EVM joins only when the
  // build enables it and the account type can derive an EVM key (bip39-multichain).
  const registry = useMemo(
    () => createChainRegistry(network, { supportedChains: info?.supportedChains }),
    [network, info?.supportedChains],
  );
  const chainMetadata = primaryChain(registry)?.metadata;
  const nativeSymbol = chainMetadata?.nativeSymbol ?? 'GRAM';
  const evmEnabled = evmChainEnabled(registry) && info?.evm !== undefined;
  const evmAddress = info?.evm?.address ?? null;
  const solEnabled = solChainEnabled(registry) && info?.sol !== undefined;
  const solAddress = info?.sol?.address ?? null;
  const btcEnabled = btcChainEnabled(registry) && info?.btc !== undefined;
  const btcAddress = info?.btc?.address ?? null;
  const xrpEnabled = xrpChainEnabled(registry) && info?.xrp !== undefined;
  const xrpAddress = info?.xrp?.address ?? null;
  const tronEnabled = info?.tron !== undefined;
  const tronAddress = info?.tron?.address ?? null;
  const tonAddress = info ? activeTonAddress(info.ton, network) : '';
  const activeWalletLabel =
    session?.listWallets().find((wallet) => wallet.active)?.label ?? t('home.wallets');
  const toast = useToast();
  const [route, setRoute] = useState<Route>({ kind: 'root' });
  const [portfolio, setPortfolio] = useState<Load<TonPortfolio>>({ state: 'loading' });
  const [activity, setActivity] = useState<Load<ChainActivityItem[]>>({ state: 'loading' });
  const [evmPortfolio, setEvmPortfolio] = useState<Load<EvmPortfolio> | null>(null);
  const [evmActivity, setEvmActivity] = useState<EvmActivityItem[]>([]);
  const [solPortfolio, setSolPortfolio] = useState<Load<SolPortfolio> | null>(null);
  const [solActivity, setSolActivity] = useState<SolActivityItem[]>([]);
  const [btcPortfolio, setBtcPortfolio] = useState<Load<BtcPortfolio> | null>(null);
  const [btcActivity, setBtcActivity] = useState<BtcActivityItem[]>([]);
  const [xrpPortfolio, setXrpPortfolio] = useState<Load<XrpPortfolio> | null>(null);
  const [xrpActivity, setXrpActivity] = useState<XrpActivityItem[]>([]);
  const [tronPortfolio, setTronPortfolio] = useState<TronPortfolioApi | null>(null);
  const [tronActivity, setTronActivity] = useState<ChainActivityItem[]>([]);
  const [pending, setPending] = useState<ChainActivityItem | null>(null);
  // Live Tonstakers APY for the Home "Available Funds" shortcut pill. Null until the network
  // publishes real metrics (or when staking is disabled); the pill hides rather than guessing.
  const [stakingApy, setStakingApy] = useState<number | null>(null);
  const pendingAtRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!tonConfig.stakingEnabled) {
      setStakingApy(null);
      return undefined;
    }
    const controller = new AbortController();
    api
      .getStakingInfo(network, controller.signal)
      .then((info) => {
        if (controller.signal.aborted) return;
        setStakingApy(Number.isFinite(info.apy) && info.apy > 0 ? info.apy : null);
      })
      .catch(() => {
        // No published metrics (or a transient provider failure): keep the pill hidden.
        if (!controller.signal.aborted) setStakingApy(null);
      });
    return () => {
      controller.abort();
    };
  }, [api, network, tonConfig.stakingEnabled]);

  /**
   * Refresh balances and activity.
   *
   * `only === 'ton'` is used by the pending-transaction poller: it touches ONLY the chain the
   * pending item lives on, so a pending TON send never re-fetches EVM/Solana/Bitcoin/XRP, and it
   * keeps the current data on screen instead of flashing the loading state.
   */
  const refresh = useCallback(
    async (only?: ChainId, origin: 'manual' | 'poll' = 'manual'): Promise<void> => {
      if (!tonAddress) return;
      // A pending-row poll touches ONLY the chain the item lives on.
      const want = (chain: ChainId): boolean => only === undefined || only === chain;
      // Background polls use their own controller so they can never cancel a manual refresh.
      const controller = new AbortController();
      if (origin === 'manual') {
        abortRef.current?.abort();
        abortRef.current = controller;
      } else {
        pollAbortRef.current?.abort();
        pollAbortRef.current = controller;
      }
      if (want('ton')) {
        if (only === undefined) {
          setPortfolio({ state: 'loading' });
          setActivity({ state: 'loading' });
        }
        const [portfolioResult, activityResult] = await Promise.allSettled([
          api.getPortfolio(tonAddress, network, controller.signal),
          api.getActivity(tonAddress, network, 20, controller.signal),
        ]);
        if (isAborted(controller.signal)) return;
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
      }

      if (want('evm') && evmEnabled && evmAddress) {
        // A single-chain poll keeps the current data (and the screen) mounted.
        if (only === undefined) setEvmPortfolio({ state: 'loading' });
        const [evmPortfolioResult, evmActivityResult] = await Promise.allSettled([
          evmApi.getPortfolio(evmAddress, { signal: controller.signal }),
          evmApi.getActivity(evmAddress, 20, controller.signal),
        ]);
        if (isAborted(controller.signal)) return;
        setEvmPortfolio(
          evmPortfolioResult.status === 'fulfilled'
            ? { state: 'ready', value: evmPortfolioResult.value }
            : { state: 'error' },
        );
        setEvmActivity(evmActivityResult.status === 'fulfilled' ? evmActivityResult.value : []);
      } else if (only === undefined) {
        setEvmPortfolio(null);
        setEvmActivity([]);
      }

      if (want('sol') && solEnabled && solAddress) {
        // A single-chain poll keeps the current data (and the screen) mounted.
        if (only === undefined) setSolPortfolio({ state: 'loading' });
        const [solPortfolioResult, solActivityResult] = await Promise.allSettled([
          solApi.getPortfolio(solAddress, controller.signal),
          solApi.getActivity(solAddress, 20, controller.signal),
        ]);
        if (isAborted(controller.signal)) return;
        setSolPortfolio(
          solPortfolioResult.status === 'fulfilled'
            ? { state: 'ready', value: solPortfolioResult.value }
            : { state: 'error' },
        );
        setSolActivity(solActivityResult.status === 'fulfilled' ? solActivityResult.value : []);
      } else if (only === undefined) {
        setSolPortfolio(null);
        setSolActivity([]);
      }
      if (want('btc') && btcEnabled && btcAddress) {
        // A single-chain poll keeps the current data (and the screen) mounted.
        if (only === undefined) setBtcPortfolio({ state: 'loading' });
        const [portfolioResult, activityResult] = await Promise.allSettled([
          btcApi.getPortfolio(btcAddress, controller.signal),
          btcApi.getActivity(btcAddress, 20, controller.signal),
        ]);
        if (isAborted(controller.signal)) return;
        setBtcPortfolio(
          portfolioResult.status === 'fulfilled'
            ? { state: 'ready', value: portfolioResult.value }
            : { state: 'error' },
        );
        setBtcActivity(activityResult.status === 'fulfilled' ? activityResult.value : []);
      } else if (only === undefined) {
        setBtcPortfolio(null);
        setBtcActivity([]);
      }

      if (want('xrp') && xrpEnabled && xrpAddress) {
        // A single-chain poll keeps the current data (and the screen) mounted.
        if (only === undefined) setXrpPortfolio({ state: 'loading' });
        const [portfolioResult, activityResult] = await Promise.allSettled([
          xrpApi.getPortfolio(xrpAddress, controller.signal),
          xrpApi.getActivity(xrpAddress, 20, controller.signal),
        ]);
        if (isAborted(controller.signal)) return;
        setXrpPortfolio(
          portfolioResult.status === 'fulfilled'
            ? { state: 'ready', value: portfolioResult.value }
            : { state: 'error' },
        );
        setXrpActivity(activityResult.status === 'fulfilled' ? activityResult.value : []);
      } else if (only === undefined) {
        setXrpPortfolio(null);
        setXrpActivity([]);
      }
      if (want('tron') && tronEnabled && tronAddress) {
        const [portfolioResult, activityResult] = await Promise.allSettled([
          tronApi.getPortfolio(tronAddress, controller.signal),
          tronApi.getActivity(tronAddress, 20, controller.signal),
        ]);
        if (isAborted(controller.signal)) return;
        setTronPortfolio(portfolioResult.status === 'fulfilled' ? portfolioResult.value : null);
        setTronActivity(
          activityResult.status === 'fulfilled'
            ? activityResult.value.map(toTronChainActivityItem)
            : [],
        );
      } else if (only === undefined) {
        setTronPortfolio(null);
        setTronActivity([]);
      }
    },
    [
      api,
      evmApi,
      solApi,
      btcApi,
      xrpApi,
      tonAddress,
      network,
      evmEnabled,
      evmAddress,
      solEnabled,
      solAddress,
      btcEnabled,
      btcAddress,
      xrpEnabled,
      xrpAddress,
      tronEnabled,
      tronAddress,
      tronApi,
    ],
  );

  useEffect(() => {
    void refresh();
    return () => {
      abortRef.current?.abort();
      pollAbortRef.current?.abort();
    };
  }, [refresh]);

  // Wallet switch: the active addresses change before the new data arrives. Drop every
  // per-wallet row synchronously so another wallet's activity or pending row never flashes.
  const walletIdentity = `${tonAddress}|${evmAddress ?? ''}|${solAddress ?? ''}|${btcAddress ?? ''}|${xrpAddress ?? ''}|${tronAddress ?? ''}`;
  const walletIdentityRef = useRef(walletIdentity);
  useEffect(() => {
    if (walletIdentityRef.current === walletIdentity) return;
    walletIdentityRef.current = walletIdentity;
    setPending(null);
    setActivity({ state: 'loading' });
    setEvmActivity([]);
    setSolActivity([]);
    setBtcActivity([]);
    setXrpActivity([]);
    setTronActivity([]);
    setTronPortfolio(null);
    void refresh();
  }, [walletIdentity, refresh]);

  // Keep the optimistic row until the chain actually reports it: a seqno bump or an unrelated
  // new activity row is NOT proof of confirmation. Matching is by hash first, then by
  // timestamp + asset/direction for providers that report a different hash shape.
  useEffect(() => {
    if (!pending) return;
    const source: ChainActivityItem[] | null =
      pending.chainId === 'ton'
        ? activity.state === 'ready'
          ? activity.value
          : null
        : pending.chainId === 'tron'
          ? tronActivity
          : pending.chainId === 'evm'
            ? evmActivity
            : pending.chainId === 'sol'
              ? solActivity
              : pending.chainId === 'btc'
                ? btcActivity
                : xrpActivity;
    if (source === null) return;
    const confirmed = source.some((item) => matchesPending(pending, item));
    if (confirmed) setPending(null);
  }, [activity, tronActivity, evmActivity, solActivity, btcActivity, xrpActivity, pending]);

  // Generous fallback: after PENDING_TTL_MS with no match, surface it as failed instead of
  // spinning forever.
  useEffect(() => {
    if (!pending || pending.status !== 'pending') return undefined;
    const elapsed = Date.now() - pendingAtRef.current;
    const timer = window.setTimeout(
      () => {
        setPending((current) =>
          current !== null && current.status === 'pending'
            ? { ...current, status: 'failed' }
            : current,
        );
      },
      Math.max(0, PENDING_TTL_MS - elapsed),
    );
    return () => {
      window.clearTimeout(timer);
    };
  }, [pending]);

  // [5s, 15s, 45s, 120s] ladder that touches ONLY the pending chain and never aborts a manual
  // refresh.
  const refreshPending = useCallback(
    (only?: ChainId) => refresh(only ?? pending?.chainId ?? 'ton', 'poll'),
    [refresh, pending],
  );
  usePendingPoll(pending, refreshPending);

  const portfolioReady = portfolio.state === 'ready' ? portfolio.value : null;
  const evmPortfolioReady = evmPortfolio?.state === 'ready' ? evmPortfolio.value : null;
  const evmAssetsAll: EvmAssetBalance[] = evmPortfolioReady
    ? evmPortfolioReady.networks.flatMap((entry) => entry.assets)
    : [];
  const solPortfolioReady = solPortfolio?.state === 'ready' ? solPortfolio.value : null;
  const solAssetsAll: SolAssetBalance[] = solPortfolioReady ? solPortfolioReady.assets : [];
  const btcPortfolioReady = btcPortfolio?.state === 'ready' ? btcPortfolio.value : null;
  const xrpPortfolioReady = xrpPortfolio?.state === 'ready' ? xrpPortfolio.value : null;
  // TON assets first (primary network), then non-zero EVM assets plus pinned ETH/USDC on
  // Ethereum and Base. Each EVM row carries its network badge.
  const assets: AssetView[] = [
    ...(portfolioReady
      ? portfolioReady.assets.map(tonAssetView)
      : placeholderAssets(
          portfolio.state === 'error' ? 'error' : 'loading',
          nativeSymbol,
          chainMetadata?.nativeDecimals ?? 9,
        )),
    ...evmAssetsAll.filter(shouldShowEvmAsset).map(evmAssetView),
    ...solAssetsAll.map(solAssetView),
    ...(btcPortfolioReady ? [btcAssetView(btcPortfolioReady)] : []),
    ...(xrpPortfolioReady ? [xrpAssetView(xrpPortfolioReady)] : []),
    ...(tronPortfolio ? tronAssetView(tronPortfolio) : []),
  ];
  // Available Funds on Home shows only spendable balances; Deposit/Trade/Send keep the full list.
  const homeAssets = useMemo(() => assets.filter(hasPositiveBalance), [assets]);
  const combinedActivity = useMemo(() => {
    const tonItems = activity.state === 'ready' ? activity.value : [];
    return [
      ...tonItems,
      ...evmActivity,
      ...solActivity,
      ...btcActivity,
      ...xrpActivity,
      ...tronActivity,
    ].sort((a, b) => b.timestamp - a.timestamp);
  }, [activity, evmActivity, solActivity, btcActivity, xrpActivity, tronActivity]);

  const swapAssets = useMemo(
    () =>
      info
        ? buildSwapAssets({
            info,
            network,
            tonAssets: assets.filter((asset) => asset.chain === 'ton'),
            evmAssets: evmAssetsAll,
            solAssets: solAssetsAll,
            btcBalanceRaw: btcPortfolioReady?.balanceRaw ?? null,
            btcUsd: btcPortfolioReady?.usdValue ?? null,
            xrpBalanceRaw: xrpPortfolioReady?.balanceRaw ?? null,
            xrpUsd: xrpPortfolioReady?.usdValue ?? null,
            tronAssets: tronPortfolio ? assets.filter((asset) => asset.chain === 'tron') : [],
          })
        : [],
    [
      info,
      network,
      assets,
      evmAssetsAll,
      solAssetsAll,
      btcPortfolioReady,
      xrpPortfolioReady,
      tronPortfolio,
    ],
  );

  const openSend = (prefill: SendPrefill & { tron?: boolean }): void => {
    if (prefill.tron === true) {
      setRoute({
        kind: 'send-tron',
        prefill: {
          ...(prefill.assetId !== undefined ? { assetId: prefill.assetId } : {}),
          ...(prefill.recipient !== undefined ? { recipient: prefill.recipient } : {}),
        },
      });
      return;
    }
    if (btcEnabled && prefill.btc === true) {
      setRoute({
        kind: 'send-btc',
        prefill: { ...(prefill.recipient !== undefined ? { recipient: prefill.recipient } : {}) },
      });
      return;
    }
    if (xrpEnabled && prefill.xrp === true) {
      setRoute({
        kind: 'send-xrp',
        prefill: { ...(prefill.recipient !== undefined ? { recipient: prefill.recipient } : {}) },
      });
      return;
    }
    if (solEnabled && prefill.sol === true && prefill.assetId !== undefined) {
      setRoute({
        kind: 'send-sol',
        prefill: {
          assetId: prefill.assetId,
          ...(prefill.recipient !== undefined ? { recipient: prefill.recipient } : {}),
        },
      });
      return;
    }
    // An EVM prefill (network + asset) opens the EVM flow; everything else is TON (primary).
    if (evmEnabled && prefill.network !== undefined && prefill.assetId !== undefined) {
      setRoute({
        kind: 'send-evm',
        prefill: {
          network: prefill.network,
          assetId: prefill.assetId,
          ...(prefill.recipient !== undefined ? { recipient: prefill.recipient } : {}),
        },
      });
      return;
    }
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
    pendingAtRef.current = Date.now();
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

  /** TRON submission: the server-returned txId is the confirmation handle. */
  const handleTronSubmitted = (item: ChainActivityItem): void => {
    pendingAtRef.current = Date.now();
    setPending(item);
  };

  /** EVM / Solana / Bitcoin / XRP submission: keep an optimistic row until the chain reports it. */
  const handleChainSubmitted = (
    chainId: ChainActivityItem['chainId'],
    hash: string,
    details: { symbol: string; decimals: number; amountRaw: string; recipient: string },
  ): void => {
    pendingAtRef.current = Date.now();
    setPending({
      id: `pending-${chainId}-${hash.slice(0, 12)}`,
      chainId,
      direction: 'out',
      standard: details.symbol.toUpperCase() === 'USDT' ? 'token' : 'native',
      symbol: details.symbol,
      decimals: details.decimals,
      amountRaw: details.amountRaw,
      amount: formatUnits(BigInt(details.amountRaw), details.decimals),
      counterparty: details.recipient,
      timestamp: Math.floor(Date.now() / 1000),
      feeRaw: '0',
      fee: '0',
      status: 'pending',
      hash,
      comment: null,
      isScam: false,
      isBounce: false,
    });
  };

  const findAssetForItem = (item: ChainActivityItem): AssetView | undefined => {
    if (item.chainId === 'btc' || item.chainId === 'xrp') {
      return assets.find((asset) => asset.chain === item.chainId);
    }
    if (item.chainId === 'tron') {
      return assets.find(
        (asset) =>
          asset.chain === 'tron' && asset.symbol.toUpperCase() === item.symbol.toUpperCase(),
      );
    }
    if (item.chainId === 'sol') {
      return assets.find(
        (asset) =>
          asset.chain === 'sol' && asset.symbol.toUpperCase() === item.symbol.toUpperCase(),
      );
    }
    if (item.chainId === 'evm') {
      const network = (item as EvmActivityItem).network;
      return assets.find(
        (asset) =>
          asset.chain === 'evm' &&
          asset.network === network &&
          asset.symbol.toUpperCase() === item.symbol.toUpperCase(),
      );
    }
    return assets.find(
      (asset) =>
        asset.symbol.toUpperCase() === item.symbol.toUpperCase() &&
        (item.standard === 'native' ? asset.standard === 'native' : asset.standard === 'jetton'),
    );
  };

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
        {...(evmEnabled && evmAddress ? { evmAddress } : {})}
        {...(solEnabled && solAddress ? { solAddress } : {})}
        {...(btcEnabled && btcAddress ? { btcAddress } : {})}
        {...(xrpEnabled && xrpAddress ? { xrpAddress } : {})}
        {...(tronAddress ? { tronAddress } : {})}
        {...(route.network ? { initialNetwork: route.network } : {})}
        onBack={() => {
          setRoute({ kind: 'root' });
        }}
      />
    );
  }
  if (route.kind === 'send-evm' && info) {
    return (
      <EvmSendScreen
        manager={manager}
        info={info}
        assets={evmAssetsAll}
        api={evmApi}
        signingDisabled={tonConfig.signingDisabled}
        prefill={route.prefill}
        onBack={() => {
          setRoute({ kind: 'root' });
        }}
        onSubmitted={(txHash, network, details) => {
          handleChainSubmitted('evm', txHash, details);
          void refresh('evm');
        }}
      />
    );
  }
  if (route.kind === 'send-sol' && info) {
    return (
      <SolSendScreen
        manager={manager}
        info={info}
        assets={solAssetsAll}
        api={solApi}
        signingDisabled={tonConfig.signingDisabled}
        prefill={route.prefill}
        onBack={() => {
          setRoute({ kind: 'root' });
        }}
        onSubmitted={(signature, details) => {
          handleChainSubmitted('sol', signature, details);
          void refresh('sol');
        }}
      />
    );
  }
  if (route.kind === 'send-btc' && info && btcPortfolioReady) {
    return (
      <BtcSendScreen
        manager={manager}
        info={info}
        portfolio={btcPortfolioReady}
        api={btcApi}
        signingDisabled={tonConfig.signingDisabled}
        prefill={route.prefill}
        onBack={() => {
          setRoute({ kind: 'root' });
          void refresh();
        }}
        onSubmitted={(txid, details) => {
          handleChainSubmitted('btc', txid, details);
          void refresh('btc');
        }}
      />
    );
  }
  if (route.kind === 'send-xrp' && info && xrpPortfolioReady) {
    return (
      <XrpSendScreen
        manager={manager}
        info={info}
        portfolio={xrpPortfolioReady}
        api={xrpApi}
        signingDisabled={tonConfig.signingDisabled}
        prefill={route.prefill}
        onBack={() => {
          setRoute({ kind: 'root' });
          void refresh();
        }}
        onSubmitted={(txHash, details) => {
          handleChainSubmitted('xrp', txHash, details);
          void refresh('xrp');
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
  if (route.kind === 'send-tron' && info && info.tron) {
    return (
      <TronSendScreen
        manager={manager}
        info={info}
        assets={assets.filter((asset) => asset.chain === 'tron')}
        api={tronApi}
        prefill={route.prefill}
        signingDisabled={tonConfig.signingDisabled}
        onBack={() => {
          setRoute({ kind: 'root' });
        }}
        onSubmitted={handleTronSubmitted}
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
        swapAssets={swapAssets}
        evmApi={evmApi}
        solApi={solApi}
        btcApi={btcApi}
        xrpApi={xrpApi}
        swapApi={swapApi}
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
        activity={combinedActivity}
        change24h={route.asset.standard === 'native' ? (portfolioReady?.change24h ?? null) : null}
        onBack={() => {
          setRoute({ kind: 'root' });
        }}
        onDeposit={() => {
          setRoute({
            kind: 'deposit',
            network:
              route.asset.chain === 'evm' ? 'evm' : route.asset.chain === 'sol' ? 'sol' : 'ton',
          });
        }}
        onSend={(asset) => {
          openSend({
            assetId: asset.id,
            ...(asset.network !== undefined ? { network: asset.network } : {}),
            ...(asset.chain === 'sol' ? { sol: true } : {}),
            ...(asset.chain === 'btc' ? { btc: true } : {}),
            ...(asset.chain === 'xrp' ? { xrp: true } : {}),
            ...(asset.chain === 'tron' ? { tron: true } : {}),
          });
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
        {...(route.item.chainId === 'evm'
          ? { evmNetwork: (route.item as EvmActivityItem).network }
          : {})}
        {...(route.item.chainId === 'sol' ? { sol: true } : {})}
        {...(route.item.chainId === 'btc' ? { btc: true } : {})}
        {...(route.item.chainId === 'xrp' ? { xrp: true } : {})}
        onBack={() => {
          setRoute({ kind: 'root' });
        }}
        onRepeat={(item) => {
          const asset = findAssetForItem(item);
          openSend({
            ...(asset?.id !== undefined ? { assetId: asset.id } : {}),
            ...(asset?.network !== undefined ? { network: asset.network } : {}),
            ...(asset?.chain === 'sol' ? { sol: true } : {}),
            ...(asset?.chain === 'btc' ? { btc: true } : {}),
            ...(asset?.chain === 'xrp' ? { xrp: true } : {}),
            ...(asset?.chain === 'tron' ? { tron: true } : {}),
            recipient: item.counterparty,
          });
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
              evmPortfolio={evmPortfolio}
              solPortfolio={solPortfolio}
              btcPortfolio={btcPortfolio}
              xrpPortfolio={xrpPortfolio}
              tronTotalUsd={tronPortfolio?.totalUsd ?? null}
              activity={activity}
              pending={pending}
              assets={homeAssets}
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
              stakingApy={stakingApy}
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
          multichainSupported={info?.supportedChains.includes('evm') ?? false}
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

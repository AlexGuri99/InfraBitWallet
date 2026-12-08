/**
 * Cross-chain Trade (non-custodial). Quotes/orders come from the same-origin `/api/chain/swap/*`
 * proxy; the source transfer is signed and broadcast through the chain's own adapter, so the
 * provider only ever sees a normal deposit to its `payinAddress` (+ memo/tag when provided).
 */
import { useEffect, useMemo, useState } from 'react';
import type { PublicAccountInfo, VaultManager } from '@onezerowallet/crypto-vault';
import type { ChainSigner } from '@onezerowallet/core';
import type { TonNetwork } from '@onezerowallet/chain-ton';
import {
  addressRequiresBounce,
  buildJettonTransfer,
  buildTonTransfer,
  tonAddressEquals,
} from '@onezerowallet/chain-ton';
import {
  EvmChainAdapter,
  formatUnits,
  toEvmChainAssetId,
  parseUnits,
  type EvmNetworkId,
} from '@onezerowallet/chain-evm';
import { SolChainAdapter } from '@onezerowallet/chain-sol';
import { BtcChainAdapter } from '@onezerowallet/chain-btc';
import { XrpChainAdapter } from '@onezerowallet/chain-xrp';
import {
  CrossSwapApiError,
  type CrossSwapApi,
  type CrossSwapOrderApi,
  type CrossSwapQuoteApi,
} from '../swap/api';
import type { SwapAssetOption } from '../swap/assets';
import type { TonReadApi, TonStakeApi, TonSwapApi, TonWriteApi } from '../ton/api';
import type { EvmApi } from '../evm/api';
import type { SolApi } from '../sol/api';
import type { BtcApi } from '../btc/api';
import type { XrpApi } from '../xrp/api';
import { activeTonAddress } from './network';
import { sanitizeDecimal } from './amount-input';
import { isValidAddressForChain, parseProviderAmount } from '../swap/validate';
import { Button, Card, ErrorText, Notice, PhoneFrame, ScreenHeader, TokenAvatar } from './common';
import { useToast } from './toast';

export interface CrossChainTradeProps {
  manager: VaultManager;
  info: PublicAccountInfo;
  network: TonNetwork;
  assets: SwapAssetOption[];
  tonApi: TonReadApi & TonWriteApi & TonSwapApi & TonStakeApi;
  evmApi: EvmApi;
  solApi: SolApi;
  btcApi: BtcApi;
  xrpApi: XrpApi;
  swapApi: CrossSwapApi;
  signingDisabled: boolean;
  initialFrom?: string | undefined;
  initialTo?: string | undefined;
  /** Controlled pair (used by the unified Trade screen). */
  fromOverride?: string | undefined;
  toOverride?: string | undefined;
  /** Hide the built-in pair pickers when the parent owns selection. */
  hideSelectors?: boolean | undefined;
  /** Hide the form header when embedded in the unified Trade screen. */
  hideHeader?: boolean | undefined;
  /** Hide the amount card when the parent owns the layout. */
  hideCards?: boolean | undefined;
  /** Amount controlled by the unified Trade screen. */
  amountOverride?: string | undefined;
  /** Lets the parent apply a provider minimum to its own controlled amount input. */
  onUseMin?: ((amount: string) => void) | undefined;
  /** Reports the live quote output for the unified “You buy” card. */
  onQuoteChange?: ((out: { toAmount: string; symbol: string } | null) => void) | undefined;
  /** TON ↔ TON pairs are routed to STON.fi by the wrapper. */
  onTonPair: (from: SwapAssetOption, to: SwapAssetOption) => void;
  onBack: () => void;
}

/** Actionable copy when a pair yields no quote and no exact minimum is available. */
export const NO_QUOTE_COPY =
  "Amount is too small for this network's fees, or the pair is temporarily paused. Try a larger amount.";

interface SwapErrorCopy {
  text: string;
  /** Source amount (major units) the user can apply with the "Use min" chip. */
  minAmount: string | null;
}

function describeSwapError(error: unknown, fromSymbol: string): SwapErrorCopy {
  if (error instanceof CrossSwapApiError) {
    if (error.code === 'signing_disabled') {
      return {
        text: 'Signing is temporarily disabled by the operator.',
        minAmount: null,
      };
    }
    if (error.code === 'invalid_request') {
      return {
        text:
          error.reason === 'invalid_payout_address'
            ? 'Your destination address is not available for this swap.'
            : 'This swap pair or amount is not supported.',
        minAmount: null,
      };
    }
    if (error.code === 'amount_too_small') {
      return {
        text:
          error.minAmount !== null
            ? `Minimum swap amount is ~${error.minAmount} ${fromSymbol}.`
            : 'Amount is below the cross-chain minimum.',
        minAmount: error.minAmount,
      };
    }
    if (error.code === 'amount_too_large') {
      return {
        text:
          error.maxAmount !== null
            ? `Maximum swap amount is ~${error.maxAmount} ${fromSymbol}.`
            : 'Amount is above the cross-chain maximum.',
        minAmount: null,
      };
    }
    if (error.code === 'pair_unavailable') {
      // An exact minimum (when the provider publishes one) gets the "Use min" chip above; with
      // no bound to show, give actionable guidance instead of a dead end.
      return { text: NO_QUOTE_COPY, minAmount: null };
    }
    if (error.code === 'swap_unavailable') {
      return {
        text:
          error.reason === 'not_configured'
            ? 'Cross-chain swaps are not configured on this deployment.'
            : NO_QUOTE_COPY,
        minAmount: null,
      };
    }
    return { text: 'Could not reach the swap service. Nothing was sent.', minAmount: null };
  }
  return { text: 'Could not complete the swap transfer. Nothing was sent.', minAmount: null };
}

const PROVIDER_LABEL: Record<CrossSwapQuoteApi['provider'], string> = {
  changenow: 'ChangeNOW',
  simpleswap: 'SimpleSwap',
  changelly: 'Changelly',
};

const CHAIN_BADGE: Record<string, string | undefined> = {
  ton: undefined,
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
function badgeForAsset(asset: SwapAssetOption | undefined): string | undefined {
  if (!asset) return undefined;
  if (asset.assetId === 'native' && asset.chain !== 'base' && asset.chain !== 'arbitrum') {
    return undefined;
  }
  return CHAIN_BADGE[asset.chain];
}

function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return '—';
  if (seconds < 60) return `${String(Math.round(seconds))}s`;
  return `${String(Math.round(seconds / 60))} min`;
}

export function CrossChainTradeScreen({
  manager,
  info,
  network,
  assets,
  tonApi,
  evmApi,
  solApi,
  btcApi,
  xrpApi,
  swapApi,
  signingDisabled,
  initialFrom,
  initialTo,
  fromOverride,
  toOverride,
  hideSelectors = false,
  hideCards = false,
  hideHeader = false,
  amountOverride,
  onUseMin,
  onQuoteChange,
  onTonPair,
  onBack,
}: CrossChainTradeProps) {
  const toast = useToast();
  // Embedded in the unified Trade screen: no second PhoneFrame, no full-height body.
  const embedded = hideHeader;
  const fromAssets = assets;
  const [fromKey, setFromKey] = useState(initialFrom ?? fromAssets[0]?.key ?? '');
  const [toKey, setToKey] = useState(
    initialTo ?? fromAssets.find((asset) => asset.key !== fromAssets[0]?.key)?.key ?? '',
  );
  const [amount, setAmount] = useState('');
  const [quote, setQuote] = useState<CrossSwapQuoteApi | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Provider minimum (source major units) for the actionable "Use min" chip.
  const [errorMin, setErrorMin] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<'form' | 'review' | 'deposit' | 'done'>('form');
  const [order, setOrder] = useState<CrossSwapOrderApi | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  useEffect(() => {
    if (fromOverride !== undefined) setFromKey(fromOverride);
  }, [fromOverride]);
  useEffect(() => {
    if (toOverride !== undefined) setToKey(toOverride);
  }, [toOverride]);

  const from = useMemo(
    () => fromAssets.find((asset) => asset.key === fromKey),
    [fromAssets, fromKey],
  );
  const to = useMemo(() => fromAssets.find((asset) => asset.key === toKey), [fromAssets, toKey]);
  const effectiveAmount = amountOverride ?? amount;
  useEffect(() => {
    onQuoteChange?.(quote ? { toAmount: quote.toAmount, symbol: to?.symbol ?? '' } : null);
  }, [quote, to?.symbol, onQuoteChange]);
  const sameChainTon = from?.chain === 'ton' && to?.chain === 'ton';
  const sameChain = from !== undefined && to !== undefined && from.chain === to.chain;

  /**
   * The user's own USDT address on the 2-leg bridge chain. Leg 1 delivers USDT there and it is the
   * source of leg 2, so the provider can never custody the intermediate funds.
   */
  const bridgeAddressFor = (quoted: CrossSwapQuoteApi): string | undefined => {
    if (quoted.routeType !== 'two_leg') return undefined;
    const bridgeAssetId = quoted.legs?.[0]?.toAsset.id ?? '';
    if (bridgeAssetId.startsWith('ton:')) return activeTonAddress(info.ton, network);
    if (bridgeAssetId.startsWith('tron:')) return info.tron?.address;
    if (bridgeAssetId.startsWith('sol:')) return info.sol?.address;
    if (bridgeAssetId.startsWith('evm:')) return info.evm?.address;
    return undefined;
  };

  const clearError = (): void => {
    setError(null);
    setErrorMin(null);
  };

  /** Apply a provider minimum to the amount input (or the parent's controlled amount). */
  const applyMinAmount = (value: string): void => {
    const symbol = from?.symbol ?? '';
    const decimals = from?.decimals ?? 0;
    // Provider strings are never trusted as input values: they must parse as a positive decimal
    // in the source asset's precision.
    const raw = parseProviderAmount(value, decimals);
    if (raw === null) {
      setError(`The provider minimum for ${symbol} is not a usable amount. Try a larger amount.`);
      setErrorMin(null);
      return;
    }
    const normalized = formatUnits(BigInt(raw), decimals);
    if (onUseMin) onUseMin(normalized);
    else setAmount(normalized);
    clearError();
  };

  const quoteSwap = async (): Promise<void> => {
    if (!from || !to) {
      setError('Choose what you sell and what you buy.');
      setErrorMin(null);
      return;
    }
    if (from.key === to.key) {
      setError('Choose two different assets.');
      setErrorMin(null);
      return;
    }
    if (sameChainTon) {
      onTonPair(from, to);
      return;
    }
    const raw = parseUnits(effectiveAmount, from.decimals);
    if (raw === null || raw <= 0n) {
      setError('Enter a positive amount');
      setErrorMin(null);
      return;
    }
    if (raw > BigInt(from.balanceRaw)) {
      setError('Amount exceeds balance');
      setErrorMin(null);
      return;
    }
    setBusy(true);
    clearError();
    try {
      const result = await swapApi.quote({
        fromAsset: from.swapId,
        toAsset: to.swapId,
        fromAmountRaw: raw.toString(),
      });
      setQuote(result);
      setStep('review');
    } catch (caught) {
      const copy = describeSwapError(caught, from.symbol);
      setError(copy.text);
      setErrorMin(copy.minAmount);
    } finally {
      setBusy(false);
    }
  };

  /**
   * The user's own TON jetton wallet for `master`, read from the (cached) portfolio. The TEP-74
   * transfer must be addressed to that wallet contract, not to the jetton master.
   */
  const jettonWalletForTransfer = async (owner: string, master: string): Promise<string> => {
    const portfolio = await tonApi.getPortfolio(owner, network);
    const asset = portfolio.assets.find(
      (entry) => entry.standard !== 'native' && tonAddressEquals(entry.id, master),
    );
    const wallet = asset?.jettonWalletAddress;
    if (!wallet) throw new Error('JETTON_WALLET_UNAVAILABLE');
    return wallet;
  };

  const executeSourceTransfer = async (
    source: SwapAssetOption,
    amountRaw: string,
    swapOrder: CrossSwapOrderApi,
  ): Promise<string> => {
    const session = manager.getSession();
    if (!session) throw new Error('Session locked');
    switch (source.chain) {
      case 'ton': {
        const address = activeTonAddress(info.ton, network);
        const state = await tonApi.getWalletState(address, network);
        if (state.status === 'active' && state.seqno === 0) throw new Error('SEQNO_UNAVAILABLE');
        const sign = (digest: Uint8Array): Promise<Uint8Array> => {
          const signed = session.signDigest('ton', 0, digest);
          if (!signed.ok) return Promise.reject(new Error(signed.error));
          return Promise.resolve(signed.signature);
        };
        if (source.assetId !== 'native') {
          // Selling a TON jetton (e.g. `USD₮ · ton`) needs a TEP-74 transfer signed by the
          // user's OWN jetton wallet; a plain TON transfer to the provider would send nothing.
          const jettonWallet = await jettonWalletForTransfer(address, source.assetId);
          const built = await buildJettonTransfer(
            {
              publicKeyHex: info.ton.publicKeyHex,
              network,
              seqno: state.seqno,
              jettonWallet,
              destination: swapOrder.payinAddress,
              amountRaw: BigInt(amountRaw),
              ...(swapOrder.payinExtraId !== null ? { comment: swapOrder.payinExtraId } : {}),
              deploy: state.status === 'uninit',
            },
            sign,
          );
          const result = await tonApi.broadcast(built.boc, network);
          return result.messageHash.hex;
        }
        const built = await buildTonTransfer(
          {
            publicKeyHex: info.ton.publicKeyHex,
            network,
            seqno: state.seqno,
            destination: swapOrder.payinAddress,
            amountRaw: BigInt(amountRaw),
            bounce: addressRequiresBounce(swapOrder.payinAddress),
            ...(swapOrder.payinExtraId !== null ? { comment: swapOrder.payinExtraId } : {}),
            deploy: state.status === 'uninit',
          },
          sign,
        );
        const result = await tonApi.broadcast(built.boc, network);
        return result.messageHash.hex;
      }
      case 'ethereum':
      case 'base':
      case 'arbitrum':
      case 'bsc':
      case 'polygon': {
        if (!info.evm || !source.evmNetwork) throw new Error('NO_EVM_ACCOUNT');
        const networkId: EvmNetworkId = source.evmNetwork;
        const fee = await evmApi.estimateFee({
          network: networkId,
          from: info.evm.address,
          to: swapOrder.payinAddress,
          assetId: source.assetId,
          amountRaw,
        });
        const adapter = new EvmChainAdapter({
          estimateFee: () => Promise.resolve(fee),
          broadcastRawTransaction: (raw) => evmApi.broadcast(networkId, raw),
          accountContext: () => ({
            network: networkId,
            chainId: fee.chainId,
            from: info.evm?.address ?? '',
            nonce: fee.nonce,
            gasLimit: BigInt(fee.gasLimit),
            maxFeePerGas: BigInt(fee.maxFeePerGas),
            maxPriorityFeePerGas: BigInt(fee.maxPriorityFeePerGas),
            accountIndex: 0,
          }),
        });
        const signer: ChainSigner = {
          signDigest: (chainId, index, digest) => session.signDigest('evm', index, digest),
        };
        const draft = await adapter.buildTransfer({
          from: info.evm.address,
          to: swapOrder.payinAddress,
          amountRaw,
          assetId: toEvmChainAssetId(networkId, source.assetId),
        });
        const signed = await adapter.signTransfer(draft, signer);
        const result = await evmApi.broadcast(networkId, signed.payload);
        return result.txHash;
      }
      case 'solana': {
        if (!info.sol) throw new Error('NO_SOL_ACCOUNT');
        const fee = await solApi.estimateFee({
          from: info.sol.address,
          to: swapOrder.payinAddress,
          assetId: source.assetId,
          amountRaw,
        });
        const adapter = new SolChainAdapter({
          accountContext: () => ({
            recentBlockhash: fee.recentBlockhash,
            recipientAtaExists: !fee.requiresAtaCreation,
            accountIndex: 0,
          }),
          broadcastRawTransaction: (payload) => solApi.broadcast(payload),
        });
        const signer: ChainSigner = {
          signDigest: (chainId, index, digest) => session.signDigest('sol', index, digest),
        };
        const draft = await adapter.buildTransfer({
          from: info.sol.address,
          to: swapOrder.payinAddress,
          amountRaw,
          assetId: source.assetId,
        });
        const signed = await adapter.signTransfer(draft, signer);
        const result = await solApi.broadcast(signed.payload);
        return result.signature;
      }
      case 'bitcoin': {
        if (!info.btc) throw new Error('NO_BTC_ACCOUNT');
        const fee = await btcApi.estimateFee({
          from: info.btc.address,
          to: swapOrder.payinAddress,
          amountRaw,
        });
        const adapter = new BtcChainAdapter({
          accountContext: () => ({
            utxos: fee.utxos.map((utxo) => ({ ...utxo, value: BigInt(utxo.value) })),
            feeRate: fee.feeRate,
            changeAddress: info.btc?.address ?? '',
            publicKeyHex: info.btc?.publicKeyHex ?? '',
            accountIndex: 0,
          }),
          broadcastRawTransaction: (raw) => btcApi.broadcast(raw),
        });
        const signer: ChainSigner = {
          signDigest: (chainId, index, digest) => session.signDigest('btc', index, digest),
        };
        const draft = await adapter.buildTransfer({
          from: info.btc.address,
          to: swapOrder.payinAddress,
          amountRaw,
          assetId: 'native',
        });
        const signed = await adapter.signTransfer(draft, signer);
        const result = await btcApi.broadcast(signed.payload);
        return result.txid;
      }
      case 'xrp': {
        if (!info.xrp) throw new Error('NO_XRP_ACCOUNT');
        const tag = swapOrder.payinExtraId ?? undefined;
        const fee = await xrpApi.estimateFee({
          from: info.xrp.address,
          to: swapOrder.payinAddress,
          amountRaw,
          ...(tag !== undefined ? { destinationTag: tag } : {}),
        });
        const adapter = new XrpChainAdapter({
          accountContext: () => ({
            sequence: fee.sequence,
            feeDrops: BigInt(fee.feeDrops),
            lastLedgerSequence: fee.lastLedgerSequence,
            recipientActivated: fee.recipientActivated,
            balanceDrops: BigInt(fee.balanceDrops),
            publicKeyHex: info.xrp?.publicKeyHex ?? '',
            accountIndex: 0,
          }),
          broadcastTxBlob: (blob) => xrpApi.broadcast(blob),
        });
        const signer: ChainSigner = {
          signDigest: (chainId, index, digest) => session.signDigest('xrp', index, digest),
        };
        const draft = await adapter.buildTransfer({
          from: info.xrp.address,
          to: swapOrder.payinAddress,
          amountRaw,
          assetId: 'native',
          ...(tag !== undefined ? { destinationTag: tag } : {}),
        });
        const signed = await adapter.signTransfer(draft, signer);
        const result = await xrpApi.broadcast(signed.payload);
        return result.txHash;
      }
      default:
        throw new Error('UNSUPPORTED_SOURCE_CHAIN');
    }
  };

  const confirm = async (): Promise<void> => {
    if (!from || !to || !quote || busy) return;
    if (signingDisabled) {
      setError('Signing is temporarily disabled by the operator.');
      setErrorMin(null);
      return;
    }
    if (!to.address) {
      setError('No destination address is available for the buy asset.');
      setErrorMin(null);
      return;
    }
    if (!isValidAddressForChain(to.chain, to.address)) {
      setError(`Your ${to.symbol} address does not look valid for this network. Nothing was sent.`);
      setErrorMin(null);
      return;
    }
    setBusy(true);
    clearError();
    try {
      const twoLeg = quote.routeType === 'two_leg';
      const bridgeAddress = bridgeAddressFor(quote);
      if (twoLeg && !bridgeAddress) {
        setError('No USDT address is available for the 2-step route on this account.');
        return;
      }
      const created = await swapApi.create({
        fromAsset: from.swapId,
        toAsset: to.swapId,
        fromAmountRaw: quote.fromAmountRaw,
        payoutAddress: to.address,
        provider: quote.provider,
        routeType: quote.routeType ?? 'direct',
        ...(bridgeAddress !== undefined ? { bridgeAddress } : {}),
      });
      // Fail closed on a provider deposit address that does not match the source chain, or an
      // order amount that differs from the quote we reviewed.
      if (!isValidAddressForChain(from.chain, created.payinAddress)) {
        setError('The swap provider returned an invalid deposit address. Nothing was sent.');
        return;
      }
      if (created.fromAmountRaw !== quote.fromAmountRaw) {
        setError('The swap provider changed the deposit amount. Nothing was sent.');
        return;
      }
      setOrder(created);
      // The deposit address is only known once the provider creates the order, so the final
      // human check happens on its own step with the FULL address before anything is sent.
      setStep('deposit');
    } catch (caught) {
      const copy = describeSwapError(caught, from.symbol);
      setError(copy.text);
      setErrorMin(copy.minAmount);
    } finally {
      setBusy(false);
    }
  };

  /** Second, explicit confirmation: send the source amount to the reviewed deposit address. */
  const sendDeposit = async (): Promise<void> => {
    if (!from || !quote || !order || busy) return;
    if (!isValidAddressForChain(from.chain, order.payinAddress)) {
      setError('The swap provider returned an invalid deposit address. Nothing was sent.');
      return;
    }
    if (order.fromAmountRaw !== quote.fromAmountRaw) {
      setError('The swap provider changed the deposit amount. Nothing was sent.');
      return;
    }
    setBusy(true);
    clearError();
    try {
      const hash = await executeSourceTransfer(from, quote.fromAmountRaw, order);
      setTxHash(hash);
      setStep('done');
      toast.show('Swap order created');
    } catch (caught) {
      const copy = describeSwapError(caught, from.symbol);
      setError(copy.text);
      setErrorMin(copy.minAmount);
    } finally {
      setBusy(false);
    }
  };

  const copyDepositAddress = async (address: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(address);
      toast.show('Deposit address copied');
    } catch {
      toast.show('Copy failed');
    }
  };

  if (step === 'deposit' && order && quote && from && to) {
    const sendAmount = formatUnits(BigInt(quote.fromAmountRaw), from.decimals);
    return (
      <PhoneFrame embedded={embedded}>
        <ScreenHeader
          title="Send deposit"
          onBack={() => {
            setStep('review');
          }}
        />
        <main className={`flex flex-col gap-4 px-4 pb-10 ${embedded ? '' : 'flex-1'}`}>
          <Card className="flex flex-col gap-3 p-4 text-[13px]">
            <div className="flex items-center justify-between">
              <span className="text-ink-2">You send</span>
              <span className="tabular font-semibold text-ink">
                {sendAmount} {from.symbol}
              </span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-ink-2">Deposit address ({from.chain})</span>
              <code
                data-testid="payin-address"
                className="break-all rounded-xl bg-surface-secondary px-3 py-2 font-mono text-[12px] text-ink"
              >
                {order.payinAddress}
              </code>
              <button
                type="button"
                onClick={() => {
                  void copyDepositAddress(order.payinAddress);
                }}
                className="pressable glass-pill self-start rounded-full px-3 py-1 text-[12px] font-semibold text-accent-link focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)]"
              >
                Copy address
              </button>
            </div>
            {order.payinExtraId !== null ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-2">Memo / tag</span>
                <code className="break-all font-mono text-[12px] text-ink">
                  {order.payinExtraId}
                </code>
              </div>
            ) : null}
            <div className="flex items-center justify-between">
              <span className="text-ink-2">You receive (est.)</span>
              <span className="tabular font-semibold text-positive">
                {quote.toAmount} {to.symbol}
              </span>
            </div>
          </Card>
          <Notice tone="warning">
            Send exactly {sendAmount} {from.symbol} to this address from the wallet paying for the
            swap. Any other amount or asset can be lost.
          </Notice>
          {order.routeType === 'two_leg' ? (
            <Notice tone="info">
              2-step route via USDT: this deposit completes step 1. The USDT is delivered to your
              own wallet, then step 2 continues to {to.symbol}.
            </Notice>
          ) : null}
          {error ? <ErrorText>{error}</ErrorText> : null}
          <div className={`flex flex-col gap-2.5 pt-2 ${embedded ? '' : 'mt-auto'}`}>
            <Button
              variant="secondary"
              onClick={() => {
                setStep('review');
              }}
              disabled={busy}
            >
              Back
            </Button>
            <Button onClick={() => void sendDeposit()} disabled={busy}>
              {busy ? 'Working…' : `Send ${sendAmount} ${from.symbol}`}
            </Button>
          </div>
        </main>
      </PhoneFrame>
    );
  }

  if (step === 'done' && order && txHash) {
    return (
      <PhoneFrame embedded={embedded}>
        <ScreenHeader title="Swap submitted" onBack={onBack} />
        <main className="flex flex-1 flex-col items-center gap-4 px-5 pt-6">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-positive-bg text-[26px] font-bold text-positive">
            ✓
          </div>
          <p className="text-center text-[13px] leading-relaxed text-ink-2">
            Deposit sent. The provider will deliver {order.toAsset.symbol} after confirmation.
          </p>
          <Card className="w-full break-all p-4 text-[12px] text-ink-2">
            <p>
              Order: <span className="font-mono text-ink">{order.id}</span>
            </p>
            <p className="mt-1">
              Deposit address: <span className="font-mono text-ink">{order.payinAddress}</span>
            </p>
            {order.payinExtraId !== null ? (
              <p className="mt-1">
                Memo / tag: <span className="font-mono text-ink">{order.payinExtraId}</span>
              </p>
            ) : null}
            <p className="mt-1">
              Source tx: <span className="font-mono text-ink">{txHash}</span>
            </p>
          </Card>
          <Button onClick={onBack}>Done</Button>
        </main>
      </PhoneFrame>
    );
  }

  if (step === 'review' && quote && from && to) {
    return (
      <PhoneFrame embedded={embedded}>
        <ScreenHeader
          title="Review swap"
          onBack={() => {
            setStep('form');
          }}
        />
        <main className={`flex flex-col gap-4 px-4 pb-10 ${embedded ? '' : 'flex-1'}`}>
          <Card className="flex flex-col gap-2 p-4 text-[13px]">
            <div className="flex items-center justify-between">
              <span className="text-ink-2">You sell</span>
              <span className="tabular font-semibold text-ink">
                {formatUnits(BigInt(quote.fromAmountRaw), from.decimals)} {from.symbol}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink-2">You receive (est.)</span>
              <span className="tabular font-semibold text-positive">
                {quote.toAmount} {to.symbol}
              </span>
            </div>
            {quote.minAmountRaw !== null ? (
              <div className="flex items-center justify-between">
                <span className="text-ink-2">Minimum</span>
                <span className="tabular text-ink">
                  {formatUnits(BigInt(quote.minAmountRaw), from.decimals)} {from.symbol}
                </span>
              </div>
            ) : null}
            <div className="flex items-center justify-between">
              <span className="text-ink-2">Rate</span>
              <span className="tabular text-ink">
                1 {from.symbol} ≈ {quote.rate.toFixed(6)} {to.symbol}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink-2">Provider</span>
              <span className="font-semibold text-ink">{PROVIDER_LABEL[quote.provider]}</span>
            </div>
            {quote.routeType === 'two_leg' ? (
              <div className="flex items-center justify-between">
                <span className="text-ink-2">Route</span>
                <span
                  data-testid="two-leg-badge"
                  className="rounded-full bg-swap-bg px-2 py-0.5 text-[11px] font-semibold text-swap"
                >
                  2-step route via USDT
                </span>
              </div>
            ) : null}
            <div className="flex items-center justify-between">
              <span className="text-ink-2">Estimated time</span>
              <span className="text-ink">{formatDuration(quote.estimatedTimeSeconds)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink-2">Network fee</span>
              <span className="tabular text-ink">
                {quote.networkFeeRaw !== null
                  ? `${formatUnits(BigInt(quote.networkFeeRaw), from.decimals)} ${from.symbol}`
                  : 'Included by provider'}
              </span>
            </div>
          </Card>
          <Notice tone="info">
            The provider gives you a deposit address. Your wallet sends {from.symbol} there; the
            provider delivers {to.symbol} to {to.address.slice(0, 10)}…
          </Notice>
          {error ? (
            <div className="flex flex-col items-start gap-2">
              <ErrorText>{error}</ErrorText>
              {errorMin !== null && parseProviderAmount(errorMin, from.decimals) !== null ? (
                <button
                  type="button"
                  data-testid="use-min"
                  onClick={() => {
                    applyMinAmount(errorMin);
                  }}
                  className="pressable glass-pill rounded-full px-3 py-1 text-[12px] font-semibold text-accent-link focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)]"
                >
                  Use min
                </button>
              ) : null}
            </div>
          ) : null}
          <div className={`flex flex-col gap-2.5 pt-4 ${embedded ? '' : 'mt-auto'}`}>
            <Button
              variant="secondary"
              onClick={() => {
                setStep('form');
              }}
              disabled={busy}
            >
              Back
            </Button>
            <Button onClick={() => void confirm()} disabled={busy || signingDisabled}>
              {busy ? 'Working…' : 'Confirm swap'}
            </Button>
          </div>
        </main>
      </PhoneFrame>
    );
  }

  return (
    <PhoneFrame embedded={embedded}>
      {hideHeader ? null : <ScreenHeader title="Cross-chain" onBack={onBack} />}
      <main className={`flex flex-col gap-4 px-4 pb-10 ${embedded ? '' : 'flex-1'}`}>
        <div className={`flex flex-col gap-1.5 ${hideSelectors ? 'hidden' : ''}`}>
          <label htmlFor="xc-from" className="px-1 text-[12.5px] font-semibold text-ink-2">
            You sell
          </label>
          <div className="flex items-center gap-3 rounded-2xl border border-hairline bg-surface px-3 py-2">
            <TokenAvatar
              symbol={from?.symbol ?? 'TON'}
              chainBadge={badgeForAsset(from)}
              size={36}
            />
            <select
              id="xc-from"
              data-testid="xc-from"
              className="min-h-10 flex-1 bg-transparent text-[15px] font-semibold text-ink focus:outline-none"
              value={fromKey}
              onChange={(event) => {
                setFromKey(event.target.value);
                setQuote(null);
                setError(null);
              }}
            >
              {fromAssets.map((asset) => (
                <option key={asset.key} value={asset.key}>
                  {asset.symbol} · {asset.chain} —{' '}
                  {formatUnits(BigInt(asset.balanceRaw), asset.decimals)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className={`flex flex-col gap-1.5 ${hideCards ? 'hidden' : ''}`}>
          <label htmlFor="xc-amount" className="px-1 text-[12.5px] font-semibold text-ink-2">
            Amount
          </label>
          <input
            id="xc-amount"
            data-testid="xc-amount"
            value={amount}
            onChange={(event) => {
              setAmount(sanitizeDecimal(event.target.value));
              setError(null);
            }}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.0"
            className="tabular min-h-14 w-full rounded-2xl border border-hairline bg-surface px-4 font-mono text-[20px] font-semibold text-ink placeholder:text-ink-muted focus:outline-none"
          />
        </div>

        <div className={`flex flex-col gap-1.5 ${hideSelectors ? 'hidden' : ''}`}>
          <label htmlFor="xc-to" className="px-1 text-[12.5px] font-semibold text-ink-2">
            You buy
          </label>
          <div className="flex items-center gap-3 rounded-2xl border border-hairline bg-surface px-3 py-2">
            <TokenAvatar symbol={to?.symbol ?? 'ETH'} chainBadge={badgeForAsset(to)} size={36} />
            <select
              id="xc-to"
              data-testid="xc-to"
              className="min-h-10 flex-1 bg-transparent text-[15px] font-semibold text-ink focus:outline-none"
              value={toKey}
              onChange={(event) => {
                setToKey(event.target.value);
                setQuote(null);
                setError(null);
              }}
            >
              {fromAssets.map((asset) => (
                <option key={asset.key} value={asset.key}>
                  {asset.symbol} · {asset.chain}
                </option>
              ))}
            </select>
          </div>
        </div>

        {sameChainTon ? (
          <Notice tone="info">TON ↔ TON swaps use the STON.fi DEX route automatically.</Notice>
        ) : null}
        {sameChain && !sameChainTon ? (
          <Notice tone="warning">
            Same-chain swaps are not supported by the cross-chain provider. Choose a different
            network.
          </Notice>
        ) : null}

        {error ? (
          <div className="flex flex-col items-start gap-2">
            <ErrorText>{error}</ErrorText>
            {errorMin !== null &&
            from !== undefined &&
            parseProviderAmount(errorMin, from.decimals) !== null ? (
              <button
                type="button"
                data-testid="use-min"
                onClick={() => {
                  applyMinAmount(errorMin);
                }}
                className="pressable glass-pill rounded-full px-3 py-1 text-[12px] font-semibold text-accent-link focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)]"
              >
                Use min
              </button>
            ) : null}
          </div>
        ) : null}

        <div className={`flex flex-col gap-2.5 pt-2 ${embedded ? '' : 'mt-auto'}`}>
          <Button
            onClick={() => void quoteSwap()}
            disabled={
              busy || !from || !to || (!sameChainTon && !(Number.parseFloat(effectiveAmount) > 0))
            }
          >
            {busy ? 'Working…' : sameChainTon ? 'Open STON.fi route' : 'Get quote'}
          </Button>
          <p className="text-center text-[11.5px] text-ink-muted">
            Non-custodial. Your wallet signs the deposit transfer.
          </p>
        </div>
      </main>
    </PhoneFrame>
  );
}

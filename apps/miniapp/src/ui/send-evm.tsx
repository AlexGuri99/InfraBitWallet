/**
 * EVM Send (Ethereum, Base, Arbitrum, BNB Smart Chain, Polygon).
 *
 * form → review (fee estimate from the server, transaction built and signed locally) → broadcast.
 * The vault signs the keccak256 digest of the exact EIP-1559 payload shown on the review screen;
 * the private key never leaves the session. The same 0x… account is used on every EVM network.
 */
import { useMemo, useState } from 'react';
import type { PublicAccountInfo, VaultManager } from '@onezerowallet/crypto-vault';
import {
  applyTransactionSignature,
  buildEip1559Transaction,
  formatUnits,
  formatUsd,
  getEvmNetwork,
  isValidAddress,
  parseUnits,
  toChecksumAddress,
  transactionDigest,
  transactionHash,
  transferCallData,
  type EvmAssetBalance,
  type EvmFeeEstimate,
  type EvmNetworkId,
} from '@onezerowallet/chain-evm';
import { EvmApiError, type EvmApi } from '../evm/api';
import {
  Button,
  Card,
  ErrorText,
  Field,
  Notice,
  PhoneFrame,
  ScreenHeader,
  TokenAvatar,
} from './common';
import { useToast } from './toast';
import { sanitizeDecimal } from './amount-input';

export interface EvmSendPrefill {
  network?: EvmNetworkId | undefined;
  assetId?: string | undefined;
  recipient?: string | undefined;
}

interface ReviewState {
  fee: EvmFeeEstimate;
  rawTransaction: string;
  localHash: string;
  asset: EvmAssetBalance;
  amountRaw: bigint;
  recipient: string;
}

function assetKey(asset: EvmAssetBalance): string {
  return `${asset.network}:${asset.assetId}`;
}

function errorText(error: unknown): string {
  if (error instanceof EvmApiError) {
    if (error.code === 'signing_disabled')
      return 'Signing is temporarily disabled by the operator.';
    if (error.code === 'invalid_transaction') return 'The signed transaction was rejected.';
    return 'Could not reach the network. Nothing was sent.';
  }
  return 'Could not build or sign the transfer. Nothing was sent.';
}

export function EvmSendScreen({
  manager,
  info,
  assets,
  api,
  signingDisabled = false,
  prefill,
  onBack,
  onSubmitted,
}: {
  manager: VaultManager;
  info: PublicAccountInfo;
  assets: EvmAssetBalance[];
  api: EvmApi;
  signingDisabled?: boolean | undefined;
  prefill?: EvmSendPrefill | undefined;
  onBack: () => void;
  /** Receives the broadcast hash plus the reviewed transfer details for the pending row. */
  onSubmitted?:
    | ((
        txHash: string,
        network: EvmNetworkId,
        details: { symbol: string; decimals: number; amountRaw: string; recipient: string },
      ) => void)
    | undefined;
}) {
  const toast = useToast();
  const address = info.evm?.address;
  // Only funded assets are offered, so the selector never sends from a zero balance.
  const sendable = useMemo(() => {
    const funded = assets.filter((entry) => entry.balanceRaw !== '0');
    return funded.length > 0 ? funded : assets;
  }, [assets]);
  const initialKey = prefill
    ? `${prefill.network ?? 'ethereum'}:${prefill.assetId ?? 'native'}`
    : sendable[0]
      ? assetKey(sendable[0])
      : 'ethereum:native';
  const [selectedKey, setSelectedKey] = useState(initialKey);
  const [recipient, setRecipient] = useState(prefill?.recipient ?? '');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<'form' | 'review' | 'sent'>('form');
  const [review, setReview] = useState<ReviewState | null>(null);
  const [sent, setSent] = useState<{
    txHash: string;
    explorerUrl: string;
    asset: EvmAssetBalance;
  } | null>(null);

  const asset = useMemo(
    () => sendable.find((entry) => assetKey(entry) === selectedKey) ?? sendable[0],
    [sendable, selectedKey],
  );
  const network = asset ? getEvmNetwork(asset.network) : null;

  if (!address) {
    return (
      <PhoneFrame>
        <ScreenHeader title="Send" onBack={onBack} />
        <main className="flex flex-1 flex-col gap-4 px-4 pb-10">
          <Notice tone="warning">
            This wallet was imported with a TON-only phrase. Multichain sending requires a standard
            BIP-39 wallet.
          </Notice>
        </main>
      </PhoneFrame>
    );
  }

  const validate = (): string | null => {
    if (!asset || !network) return 'No asset selected';
    const trimmed = recipient.trim();
    if (!isValidAddress(trimmed)) return 'Enter a valid 0x… address';
    const raw = parseUnits(amount, asset.decimals);
    if (raw === null || raw <= 0n) return 'Enter a positive amount';
    if (raw > BigInt(asset.balanceRaw)) return 'Amount exceeds balance';
    return null;
  };

  /**
   * Max for a native asset reserves the estimated gas fee, so the filled amount passes Review
   * validation immediately instead of failing there. Token sends keep the full token balance.
   */
  const maxAmount = async (): Promise<void> => {
    if (!asset || !network) return;
    if (asset.standard !== 'native') {
      setAmount(asset.balance);
      return;
    }
    try {
      const balance = BigInt(asset.balanceRaw);
      const fee = await api.estimateFee({
        network: asset.network,
        from: address,
        to: address,
        assetId: asset.assetId,
        amountRaw: balance.toString(),
      });
      const max = balance - BigInt(fee.estimatedFeeRaw);
      if (max > 0n) setAmount(formatUnits(max, asset.decimals));
    } catch {
      // Estimation unavailable: fall back to the full balance; Review still rejects a fee-short
      // amount rather than signing it.
      setAmount(asset.balance);
    }
  };

  const buildReview = async (): Promise<void> => {
    if (!asset || !network || busy) return;
    if (signingDisabled) {
      setError('Signing is temporarily disabled by the operator.');
      return;
    }
    const invalid = validate();
    if (invalid) {
      setError(invalid);
      return;
    }
    const session = manager.getSession();
    if (!session) {
      setError('Session locked');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const rawAmount = parseUnits(amount, asset.decimals);
      if (rawAmount === null) throw new Error('INVALID_AMOUNT');
      const destination = toChecksumAddress(recipient.trim());
      const fee = await api.estimateFee({
        network: asset.network,
        from: address,
        to: destination,
        assetId: asset.assetId,
        amountRaw: rawAmount.toString(),
      });
      if (asset.standard === 'native') {
        if (rawAmount + BigInt(fee.estimatedFeeRaw) > BigInt(asset.balanceRaw)) {
          setError('Amount exceeds balance minus the network fee');
          return;
        }
      }
      const call = transferCallData({
        chainId: network.chainId,
        to: destination,
        value: asset.standard === 'native' ? rawAmount : 0n,
        ...(asset.standard === 'native'
          ? {}
          : { tokenAddress: asset.assetId, tokenAmount: rawAmount }),
      });
      const transaction = buildEip1559Transaction({
        chainId: network.chainId,
        nonce: fee.nonce,
        to: call.to,
        value: call.value,
        ...(call.data !== undefined ? { data: call.data } : {}),
        gas: BigInt(fee.gasLimit),
        maxFeePerGas: BigInt(fee.maxFeePerGas),
        maxPriorityFeePerGas: BigInt(fee.maxPriorityFeePerGas),
      });
      const digest = transactionDigest(transaction);
      const signed = session.signDigest('evm', 0, digest);
      if (!signed.ok) {
        setError('Signing failed. Nothing was sent.');
        return;
      }
      const rawTransaction = applyTransactionSignature(transaction, signed.signature);
      setReview({
        fee,
        rawTransaction,
        localHash: transactionHash(rawTransaction),
        asset,
        amountRaw: rawAmount,
        recipient: destination,
      });
      setStep('review');
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };

  const broadcast = async (): Promise<void> => {
    if (!review || busy) return;
    if (signingDisabled) {
      setError('Signing is temporarily disabled by the operator.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.broadcast(review.asset.network, review.rawTransaction);
      setSent({ txHash: result.txHash, explorerUrl: result.explorerUrl, asset: review.asset });
      setStep('sent');
      onSubmitted?.(result.txHash, review.asset.network, {
        symbol: review.asset.symbol,
        decimals: review.asset.decimals,
        amountRaw: review.amountRaw.toString(),
        recipient: review.recipient,
      });
      toast.show('Transaction submitted');
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };

  if (step === 'sent' && sent) {
    const config = getEvmNetwork(sent.asset.network);
    return (
      <PhoneFrame>
        <ScreenHeader title="Submitted" onBack={onBack} />
        <main className="flex flex-1 flex-col items-center gap-4 px-5 pt-6">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-positive-bg text-[26px] font-bold text-positive">
            ✓
          </div>
          <p className="text-center text-[13px] leading-relaxed text-ink-2">
            Your transaction was submitted to {config.name}. It will appear in Activity when
            confirmed.
          </p>
          <Card className="w-full p-4 text-center">
            <p className="tabular text-[22px] font-extrabold tracking-[-0.02em] text-ink">
              {formatUnits(review?.amountRaw ?? 0n, sent.asset.decimals)} {sent.asset.symbol}
            </p>
            <p className="mt-1 text-[12px] font-semibold text-ink-2">
              {config.badge} · {config.name}
            </p>
            <a
              className="mt-2 block break-all text-[11.5px] font-medium text-accent-link underline"
              href={sent.explorerUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              {new URL(config.explorerTxBase).host}/{sent.txHash.slice(0, 18)}…
            </a>
          </Card>
          <Button
            onClick={() => {
              setStep('form');
              onBack();
            }}
          >
            Done
          </Button>
        </main>
      </PhoneFrame>
    );
  }

  if (step === 'review' && review) {
    const config = getEvmNetwork(review.asset.network);
    return (
      <PhoneFrame>
        <ScreenHeader
          title="Review"
          onBack={() => {
            setStep('form');
          }}
        />
        <main className="flex flex-1 flex-col gap-4 px-4 pb-10">
          <Card className="flex flex-col gap-3 p-4">
            <div>
              <p className="text-[11.5px] font-semibold uppercase tracking-[0.02em] text-ink-muted">
                Network
              </p>
              <p className="mt-1 flex items-center gap-2 text-[13px] font-semibold text-ink">
                <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.02em] text-ink-2">
                  {config.badge}
                </span>
                {config.name}
              </p>
            </div>
            <div className="h-px bg-hairline" />
            <div>
              <p className="text-[11.5px] font-semibold uppercase tracking-[0.02em] text-ink-muted">
                Recipient
              </p>
              <code className="mt-1 block break-all font-mono text-[12.5px] text-ink">
                {review.recipient}
              </code>
            </div>
            <div className="h-px bg-hairline" />
            <div>
              <p className="text-[11.5px] font-semibold uppercase tracking-[0.02em] text-ink-muted">
                Amount
              </p>
              <p className="tabular mt-1 text-[15px] font-semibold text-ink">
                {formatUnits(review.amountRaw, review.asset.decimals)} {review.asset.symbol}
              </p>
            </div>
          </Card>

          <Card className="flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-ink-2">Network fee (max)</span>
              <span className="tabular text-[13px] font-semibold text-ink">
                {formatUnits(BigInt(review.fee.estimatedFeeRaw), config.nativeDecimals)}{' '}
                {config.nativeSymbol}
                {review.fee.usdValue !== null ? ` · ${formatUsd(review.fee.usdValue)}` : ''}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-ink-2">Nonce</span>
              <span className="tabular text-[13px] font-semibold text-ink">{review.fee.nonce}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-ink-2">Gas limit</span>
              <span className="tabular text-[13px] font-semibold text-ink">
                {review.fee.gasLimit}
              </span>
            </div>
          </Card>

          <p className="px-1 text-[11.5px] text-ink-muted">
            Signed locally. The transaction shown above is exactly what will be broadcast.
          </p>
          {error ? <ErrorText>{error}</ErrorText> : null}

          <div className="mt-auto flex flex-col gap-2.5 pt-4">
            <Button
              variant="secondary"
              onClick={() => {
                setStep('form');
              }}
              disabled={busy}
            >
              Back
            </Button>
            <Button onClick={() => void broadcast()} disabled={busy || signingDisabled}>
              {busy ? 'Working…' : 'Confirm & Send'}
            </Button>
          </div>
        </main>
      </PhoneFrame>
    );
  }

  return (
    <PhoneFrame>
      <ScreenHeader title="Send" onBack={onBack} />
      <main className="flex flex-1 flex-col gap-4 px-4 pb-10">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="evm-send-asset" className="px-1 text-[12.5px] font-semibold text-ink-2">
            Asset
          </label>
          <div className="flex items-center gap-3 rounded-2xl border border-hairline bg-surface px-3 py-2">
            <TokenAvatar symbol={asset?.symbol ?? 'ETH'} size={40} />
            <select
              id="evm-send-asset"
              data-testid="evm-send-asset"
              className="min-h-10 flex-1 bg-transparent text-[15px] font-semibold text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)]"
              value={asset ? assetKey(asset) : ''}
              onChange={(event) => {
                setSelectedKey(event.target.value);
                setAmount('');
                setError(null);
              }}
            >
              {sendable.map((entry) => {
                const config = getEvmNetwork(entry.network);
                return (
                  <option key={assetKey(entry)} value={assetKey(entry)}>
                    {entry.symbol} · {config.badge} — {entry.balance}
                  </option>
                );
              })}
            </select>
          </div>
          <p className="px-1 text-[11.5px] text-ink-muted">
            The same 0x… address works on every EVM network. Send only assets on the selected
            network.
          </p>
        </div>

        <Field
          id="evm-send-recipient"
          label="Recipient"
          value={recipient}
          onChange={(event) => {
            setRecipient(event.target.value);
            setError(null);
          }}
          autoComplete="off"
          spellCheck={false}
          placeholder="0x…"
        />

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between px-1">
            <label htmlFor="evm-send-amount" className="text-[12.5px] font-semibold text-ink-2">
              Amount
            </label>
            <button
              type="button"
              onClick={() => {
                void maxAmount();
              }}
              className="pressable rounded-full bg-surface-secondary px-2.5 py-1 text-[11.5px] font-bold text-accent-link focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)]"
            >
              Max
            </button>
          </div>
          <input
            id="evm-send-amount"
            data-testid="evm-send-amount"
            value={amount}
            onChange={(event) => {
              setAmount(sanitizeDecimal(event.target.value));
              setError(null);
            }}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.0"
            className="tabular min-h-16 w-full rounded-2xl border border-hairline bg-surface px-4 font-mono text-[22px] font-semibold text-ink placeholder:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)]"
          />
          <p className="px-1 text-[12px] text-ink-muted">
            {asset ? `${asset.balance} ${asset.symbol} available on ${network?.name ?? ''}` : '—'}
          </p>
        </div>

        {error ? <ErrorText>{error}</ErrorText> : null}

        <div className="mt-auto flex flex-col gap-2.5 pt-2">
          <Button onClick={() => void buildReview()} disabled={busy || !asset}>
            {busy ? 'Working…' : 'Review'}
          </Button>
          <p className="text-center text-[11.5px] text-ink-muted">
            We will never ask for your recovery phrase.
          </p>
        </div>
      </main>
    </PhoneFrame>
  );
}

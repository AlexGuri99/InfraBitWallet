/**
 * Bitcoin Send (Native SegWit P2WPKH). UTXO selection and the exact fee come from the server;
 * BIP-143 sighashes are signed locally through the vault and the witness transaction is
 * broadcast to mempool.space by the proxy.
 */
import { useState } from 'react';
import type { PublicAccountInfo, VaultManager } from '@onezerowallet/crypto-vault';
import type { ChainSigner } from '@onezerowallet/core';
import {
  BtcChainAdapter,
  formatUnits,
  formatUsd,
  isValidAddress,
  parseUnits,
  type BtcFeeEstimate,
  type BtcPortfolio,
} from '@onezerowallet/chain-btc';
import { BtcApiError, type BtcApi } from '../btc/api';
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

export interface BtcSendPrefill {
  recipient?: string | undefined;
}

interface ReviewState {
  fee: BtcFeeEstimate;
  payload: string;
  txid: string;
  amountRaw: bigint;
  recipient: string;
}

function errorText(error: unknown): string {
  if (error instanceof BtcApiError) {
    if (error.code === 'signing_disabled')
      return 'Signing is temporarily disabled by the operator.';
    if (error.code === 'invalid_transaction') return 'The signed transaction was rejected.';
    return 'Could not reach Bitcoin. Nothing was sent.';
  }
  return 'Could not build or sign the transfer. Nothing was sent.';
}

export function BtcSendScreen({
  manager,
  info,
  portfolio,
  api,
  signingDisabled = false,
  prefill,
  onBack,
  onSubmitted,
}: {
  manager: VaultManager;
  info: PublicAccountInfo;
  portfolio: BtcPortfolio;
  api: BtcApi;
  signingDisabled?: boolean | undefined;
  prefill?: BtcSendPrefill | undefined;
  onBack: () => void;
  /** Receives the broadcast txid plus the reviewed transfer details for the pending row. */
  onSubmitted?:
    | ((
        txid: string,
        details: { symbol: string; decimals: number; amountRaw: string; recipient: string },
      ) => void)
    | undefined;
}) {
  const toast = useToast();
  const address = info.btc?.address;
  const [recipient, setRecipient] = useState(prefill?.recipient ?? '');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<'form' | 'review' | 'sent'>('form');
  const [review, setReview] = useState<ReviewState | null>(null);
  const [sent, setSent] = useState<{ txid: string; explorerUrl: string } | null>(null);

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
    if (!isValidAddress(recipient.trim())) return 'Enter a valid Bitcoin address';
    const raw = parseUnits(amount, 8);
    if (raw === null || raw <= 0n) return 'Enter a positive amount';
    if (raw > BigInt(portfolio.balanceRaw)) return 'Amount exceeds balance';
    return null;
  };

  const buildReview = async (): Promise<void> => {
    if (busy) return;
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
      const rawAmount = parseUnits(amount, 8);
      if (rawAmount === null) throw new Error('INVALID_AMOUNT');
      const destination = recipient.trim();
      const fee = await api.estimateFee({
        from: address,
        to: destination,
        amountRaw: rawAmount.toString(),
      });
      if (rawAmount + BigInt(fee.feeRaw) > BigInt(portfolio.balanceRaw)) {
        setError('Amount exceeds balance minus the network fee');
        return;
      }
      const adapter = new BtcChainAdapter({
        accountContext: () => ({
          utxos: fee.utxos.map((utxo) => ({ ...utxo, value: BigInt(utxo.value) })),
          feeRate: fee.feeRate,
          changeAddress: fee.changeAddress,
          publicKeyHex: info.btc?.publicKeyHex ?? '',
          accountIndex: 0,
        }),
        broadcastRawTransaction: (raw) => api.broadcast(raw),
      });
      const signer: ChainSigner = {
        signDigest: (chainId, accountIndex, digest) =>
          session.signDigest('btc', accountIndex, digest),
      };
      const draft = await adapter.buildTransfer({
        from: address,
        to: destination,
        amountRaw: rawAmount.toString(),
        assetId: 'native',
      });
      const signed = await adapter.signTransfer(draft, signer);
      setReview({
        fee,
        payload: signed.payload,
        txid: signed.localHash ?? '',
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
      const result = await api.broadcast(review.payload);
      setSent({ txid: result.txid, explorerUrl: result.explorerUrl });
      setStep('sent');
      onSubmitted?.(result.txid, {
        symbol: 'BTC',
        decimals: 8,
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

  if (step === 'sent' && sent && review) {
    return (
      <PhoneFrame>
        <ScreenHeader title="Submitted" onBack={onBack} />
        <main className="flex flex-1 flex-col items-center gap-4 px-5 pt-6">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-positive-bg text-[26px] font-bold text-positive">
            ✓
          </div>
          <p className="text-center text-[13px] leading-relaxed text-ink-2">
            Your transaction was broadcast to Bitcoin. It will appear in Activity when confirmed.
          </p>
          <Card className="w-full p-4 text-center">
            <p className="tabular text-[22px] font-extrabold tracking-[-0.02em] text-ink">
              {formatUnits(review.amountRaw, 8)} BTC
            </p>
            <p className="mt-1 text-[12px] font-semibold text-ink-2">BTC · Bitcoin</p>
            <a
              className="mt-2 block break-all text-[11.5px] font-medium text-accent-link underline"
              href={sent.explorerUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              mempool.space/{sent.txid.slice(0, 18)}…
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
              <p className="mt-1 text-[13px] font-semibold text-ink">
                BTC · Bitcoin (Native SegWit)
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
                {formatUnits(review.amountRaw, 8)} BTC
              </p>
            </div>
          </Card>

          <Card className="flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-ink-2">
                Network fee ({review.fee.feeRate} sat/vB)
              </span>
              <span className="tabular text-[13px] font-semibold text-ink">
                {formatUnits(BigInt(review.fee.feeRaw), 8)} BTC
                {review.fee.usdValue !== null ? ` · ${formatUsd(review.fee.usdValue)}` : ''}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-ink-2">Inputs / vbytes</span>
              <span className="tabular text-[13px] font-semibold text-ink">
                {review.fee.inputCount} / {review.fee.vbytes}
              </span>
            </div>
            {BigInt(review.fee.changeRaw) > 0n ? (
              <div className="flex items-center justify-between">
                <span className="text-[13px] text-ink-2">Change</span>
                <span className="tabular text-[13px] font-semibold text-ink">
                  {formatUnits(BigInt(review.fee.changeRaw), 8)} BTC
                </span>
              </div>
            ) : null}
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
        <div className="flex items-center gap-3 rounded-2xl border border-hairline bg-surface px-3 py-2">
          <TokenAvatar symbol="BTC" size={40} />
          <div className="flex-1">
            <p className="text-[15px] font-semibold text-ink">Bitcoin</p>
            <p className="text-[12px] text-ink-2">Native SegWit (bc1q…)</p>
          </div>
        </div>

        <Field
          id="btc-send-recipient"
          label="Recipient"
          value={recipient}
          onChange={(event) => {
            setRecipient(event.target.value);
            setError(null);
          }}
          autoComplete="off"
          spellCheck={false}
          placeholder="bc1q…"
        />

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between px-1">
            <label htmlFor="btc-send-amount" className="text-[12.5px] font-semibold text-ink-2">
              Amount
            </label>
            <button
              type="button"
              onClick={() => {
                setAmount(portfolio.balance);
              }}
              className="pressable rounded-full bg-surface-secondary px-2.5 py-1 text-[11.5px] font-bold text-accent-link focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)]"
            >
              Max
            </button>
          </div>
          <input
            id="btc-send-amount"
            data-testid="btc-send-amount"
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
            {portfolio.balance} BTC available on Bitcoin
          </p>
        </div>

        {error ? <ErrorText>{error}</ErrorText> : null}

        <div className="mt-auto flex flex-col gap-2.5 pt-2">
          <Button onClick={() => void buildReview()} disabled={busy}>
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

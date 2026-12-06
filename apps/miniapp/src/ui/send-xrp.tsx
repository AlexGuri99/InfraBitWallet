/**
 * XRP Send with an optional Destination Tag.
 *
 * The server returns the sender Sequence, current fee and LastLedgerSequence plus recipient
 * activation; the wallet serializes the canonical Payment, signs the SHA-512Half digest locally
 * and broadcasts the tx_blob. The 1 XRP account reserve is enforced before signing.
 */
import { useState } from 'react';
import type { PublicAccountInfo, VaultManager } from '@onezerowallet/crypto-vault';
import type { ChainSigner } from '@onezerowallet/core';
import {
  DEFAULT_FEE_DROPS,
  DROPS_PER_XRP,
  XrpChainAdapter,
  formatUnits,
  formatUsd,
  isValidAddress,
  parseDestinationTag,
  parseUnits,
  type XrpFeeEstimate,
  type XrpPortfolio,
} from '@onezerowallet/chain-xrp';
import { XrpApiError, type XrpApi } from '../xrp/api';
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

export interface XrpSendPrefill {
  recipient?: string | undefined;
}

interface ReviewState {
  fee: XrpFeeEstimate;
  payload: string;
  txHash: string;
  amountRaw: bigint;
  recipient: string;
  destinationTag?: string | undefined;
}

function errorText(error: unknown): string {
  if (error instanceof XrpApiError) {
    if (error.code === 'signing_disabled')
      return 'Signing is temporarily disabled by the operator.';
    if (error.code === 'invalid_transaction') return 'The signed transaction was rejected.';
    return 'Could not reach the XRP Ledger. Nothing was sent.';
  }
  const message = error instanceof Error ? error.message : '';
  if (message === 'INSUFFICIENT_RESERVE') {
    return 'Amount exceeds balance minus the 1 XRP account reserve.';
  }
  if (message === 'INVALID_DESTINATION_TAG') {
    return 'Enter a valid Destination Tag (0 to 4294967295).';
  }
  return 'Could not build or sign the transfer. Nothing was sent.';
}

export function XrpSendScreen({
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
  portfolio: XrpPortfolio;
  api: XrpApi;
  signingDisabled?: boolean | undefined;
  prefill?: XrpSendPrefill | undefined;
  onBack: () => void;
  /** Receives the broadcast hash plus the reviewed transfer details for the pending row. */
  onSubmitted?:
    | ((
        txHash: string,
        details: { symbol: string; decimals: number; amountRaw: string; recipient: string },
      ) => void)
    | undefined;
}) {
  const toast = useToast();
  const address = info.xrp?.address;
  const [recipient, setRecipient] = useState(prefill?.recipient ?? '');
  const [destinationTag, setDestinationTag] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<'form' | 'review' | 'sent'>('form');
  const [review, setReview] = useState<ReviewState | null>(null);
  const [sent, setSent] = useState<{ txHash: string; explorerUrl: string } | null>(null);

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
    if (!isValidAddress(recipient.trim())) return 'Enter a valid XRP address';
    const raw = parseUnits(amount, 6);
    if (raw === null || raw <= 0n) return 'Enter a positive amount';
    if (raw > BigInt(portfolio.balanceRaw)) return 'Amount exceeds balance';
    try {
      parseDestinationTag(destinationTag);
    } catch {
      return 'Enter a valid Destination Tag (0 to 4294967295)';
    }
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
      const rawAmount = parseUnits(amount, 6);
      if (rawAmount === null) throw new Error('INVALID_AMOUNT');
      const destination = recipient.trim();
      const tag = destinationTag.trim() === '' ? undefined : destinationTag.trim();
      const fee = await api.estimateFee({
        from: address,
        to: destination,
        amountRaw: rawAmount.toString(),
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
        broadcastTxBlob: (blob) => api.broadcast(blob),
      });
      const signer: ChainSigner = {
        signDigest: (chainId, accountIndex, digest) =>
          session.signDigest('xrp', accountIndex, digest),
      };
      const draft = await adapter.buildTransfer({
        from: address,
        to: destination,
        amountRaw: rawAmount.toString(),
        assetId: 'native',
        ...(tag !== undefined ? { destinationTag: tag } : {}),
      });
      const signed = await adapter.signTransfer(draft, signer);
      setReview({
        fee,
        payload: signed.payload,
        txHash: signed.localHash ?? '',
        amountRaw: rawAmount,
        recipient: destination,
        ...(tag !== undefined ? { destinationTag: tag } : {}),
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
      setSent({ txHash: result.txHash, explorerUrl: result.explorerUrl });
      setStep('sent');
      onSubmitted?.(result.txHash, {
        symbol: 'XRP',
        decimals: 6,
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
            Your transaction was submitted to the XRP Ledger. It will appear in Activity when
            validated.
          </p>
          <Card className="w-full p-4 text-center">
            <p className="tabular text-[22px] font-extrabold tracking-[-0.02em] text-ink">
              {formatUnits(review.amountRaw, 6)} XRP
            </p>
            <p className="mt-1 text-[12px] font-semibold text-ink-2">XRP · XRP Ledger</p>
            <a
              className="mt-2 block break-all text-[11.5px] font-medium text-accent-link underline"
              href={sent.explorerUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              xrpscan.com/{sent.txHash.slice(0, 18)}…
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
    const lowAmountWarning = !review.fee.recipientActivated && review.amountRaw < DROPS_PER_XRP;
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
              <p className="mt-1 text-[13px] font-semibold text-ink">XRP · XRP Ledger</p>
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
            {review.destinationTag !== undefined ? (
              <>
                <div className="h-px bg-hairline" />
                <div>
                  <p className="text-[11.5px] font-semibold uppercase tracking-[0.02em] text-ink-muted">
                    Destination Tag
                  </p>
                  <p className="tabular mt-1 text-[13px] font-semibold text-ink">
                    {review.destinationTag}
                  </p>
                </div>
              </>
            ) : null}
            <div className="h-px bg-hairline" />
            <div>
              <p className="text-[11.5px] font-semibold uppercase tracking-[0.02em] text-ink-muted">
                Amount
              </p>
              <p className="tabular mt-1 text-[15px] font-semibold text-ink">
                {formatUnits(review.amountRaw, 6)} XRP
              </p>
            </div>
          </Card>

          <Card className="flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-ink-2">Network fee</span>
              <span className="tabular text-[13px] font-semibold text-ink">
                {formatUnits(BigInt(review.fee.feeDrops), 6)} XRP
                {review.fee.usdValue !== null ? ` · ${formatUsd(review.fee.usdValue)}` : ''}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-ink-2">Sequence</span>
              <span className="tabular text-[13px] font-semibold text-ink">
                {review.fee.sequence}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-ink-2">Reserve kept</span>
              <span className="tabular text-[13px] font-semibold text-ink">
                {formatUnits(BigInt(review.fee.reserveDrops), 6)} XRP
              </span>
            </div>
            {!review.fee.recipientActivated ? (
              <Notice tone="warning">
                The destination account is not activated. It needs at least 1 XRP; sending less may
                not activate it.
              </Notice>
            ) : null}
            {lowAmountWarning ? (
              <Notice tone="warning">
                Sending less than 1 XRP to an unactivated account may fail.
              </Notice>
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
          <TokenAvatar symbol="XRP" size={40} />
          <div className="flex-1">
            <p className="text-[15px] font-semibold text-ink">XRP</p>
            <p className="text-[12px] text-ink-2">XRP Ledger</p>
          </div>
        </div>

        <Field
          id="xrp-send-recipient"
          label="Recipient"
          value={recipient}
          onChange={(event) => {
            setRecipient(event.target.value);
            setError(null);
          }}
          autoComplete="off"
          spellCheck={false}
          placeholder="r…"
        />

        <Field
          id="xrp-send-tag"
          label="Destination Tag (optional)"
          value={destinationTag}
          onChange={(event) => {
            setDestinationTag(event.target.value);
            setError(null);
          }}
          inputMode="numeric"
          autoComplete="off"
          placeholder="e.g. 123456"
        />

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between px-1">
            <label htmlFor="xrp-send-amount" className="text-[12.5px] font-semibold text-ink-2">
              Amount
            </label>
            <button
              type="button"
              onClick={() => {
                const raw = BigInt(portfolio.balanceRaw);
                const spendable =
                  raw > 1_000_000n + DEFAULT_FEE_DROPS ? raw - 1_000_000n - DEFAULT_FEE_DROPS : 0n;
                setAmount(formatUnits(spendable, 6));
              }}
              className="pressable rounded-full bg-surface-secondary px-2.5 py-1 text-[11.5px] font-bold text-accent-link focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)]"
            >
              Max
            </button>
          </div>
          <input
            id="xrp-send-amount"
            data-testid="xrp-send-amount"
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
            {portfolio.balance} XRP available · 1 XRP reserve stays in the account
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

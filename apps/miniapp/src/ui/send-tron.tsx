/**
 * TRON Send (TRX native + USDT TRC-20).
 *
 * form → review (server builds the UNSIGNED transaction, the review shows its destination and
 * amount) → the vault signs the transaction's txID locally → the signed JSON is broadcast.
 * The private key never leaves the session; the server never sees a signature before broadcast.
 */
import { useMemo, useState } from 'react';
import type { PublicAccountInfo, VaultManager } from '@onezerowallet/crypto-vault';
import type { ChainActivityItem } from '@onezerowallet/core';
import { formatUnits, parseUnits } from '@onezerowallet/chain-evm';
import { TronApiError, TRON_USDT_CONTRACT, type TronApi } from '../tron/api';
import type { AssetView } from './asset';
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

/** TRON Base58Check: 34-character `T…` string. */
export function isValidTronAddress(value: string): boolean {
  return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(value.trim());
}

export interface TronSendPrefill {
  assetId?: string | undefined;
  recipient?: string | undefined;
}

interface ReviewState {
  asset: AssetView;
  amountRaw: string;
  recipient: string;
  feeLimitSun: string;
  feeEstimateSun: string;
  feeKind: 'bandwidth' | 'energy';
  transaction: { txID: string; raw_data_hex: string; [key: string]: unknown };
}

function errorText(error: unknown): string {
  if (error instanceof TronApiError) {
    if (error.code === 'signing_disabled') {
      return 'Signing is temporarily disabled by the operator.';
    }
    if (error.code === 'invalid_transaction') return 'The transaction could not be signed.';
    if (error.code === 'invalid_address') return 'Enter a valid TRON address';
    return 'The TRON network is unreachable. Try again.';
  }
  if (error instanceof Error) {
    if (error.message === 'SESSION_LOCKED') return 'Session locked. Unlock and try again.';
    if (error.message === 'SIGN_FAILED') return 'The vault could not sign this transfer.';
  }
  return 'Could not send the transfer. Nothing was sent.';
}

export function TronSendScreen({
  manager,
  info,
  assets,
  api,
  prefill,
  signingDisabled = false,
  onBack,
  onSubmitted,
}: {
  manager: VaultManager;
  info: PublicAccountInfo;
  assets: AssetView[];
  api: TronApi;
  prefill?: TronSendPrefill | undefined;
  signingDisabled?: boolean;
  onBack: () => void;
  onSubmitted?: ((item: ChainActivityItem) => void) | undefined;
}) {
  const toast = useToast();
  const tronAssets = useMemo(() => assets.filter((asset) => asset.chain === 'tron'), [assets]);
  const [assetId, setAssetId] = useState(
    () =>
      tronAssets.find((asset) => asset.id === prefill?.assetId)?.id ??
      tronAssets.find((asset) => asset.standard === 'native')?.id ??
      tronAssets[0]?.id ??
      'native',
  );
  const [recipient, setRecipient] = useState(prefill?.recipient ?? '');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<'form' | 'review' | 'sent'>('form');
  const [review, setReview] = useState<ReviewState | null>(null);
  const [sent, setSent] = useState<{ txId: string } | null>(null);

  const asset = tronAssets.find((entry) => entry.id === assetId) ?? tronAssets[0];
  const address = info.tron?.address ?? '';

  const validate = (): string | null => {
    if (!asset) return 'No asset selected';
    if (!isValidTronAddress(recipient)) return 'Enter a valid TRON address';
    const raw = parseUnits(amount, asset.decimals);
    if (raw === null || raw <= 0n) return 'Enter a positive amount';
    if (raw > BigInt(asset.balanceRaw)) return 'Amount exceeds balance';
    return null;
  };

  const buildReview = async (): Promise<void> => {
    if (!asset || busy) return;
    if (signingDisabled) {
      setError('Signing is temporarily disabled by the operator.');
      return;
    }
    const invalid = validate();
    if (invalid) {
      setError(invalid);
      return;
    }
    const raw = parseUnits(amount, asset.decimals);
    if (raw === null) return;
    setBusy(true);
    setError(null);
    try {
      const estimate = await api.estimate({
        address,
        to: recipient.trim(),
        assetId: asset.standard === 'native' ? 'native' : TRON_USDT_CONTRACT,
        amountRaw: raw.toString(),
      });
      setReview({
        asset,
        amountRaw: raw.toString(),
        recipient: recipient.trim(),
        feeLimitSun: estimate.feeLimitSun,
        feeEstimateSun: estimate.feeEstimateSun,
        feeKind: estimate.feeKind,
        transaction: estimate.transaction,
      });
      setStep('review');
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (): Promise<void> => {
    if (!review || busy) return;
    if (signingDisabled) {
      setError('Signing is temporarily disabled by the operator.');
      return;
    }
    const session = manager.getSession();
    if (!session) {
      setError(errorText(new Error('SESSION_LOCKED')));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const signed = session.signTronTransaction(0, review.transaction);
      if (!signed.ok) throw new Error('SIGN_FAILED');
      const result = await api.broadcast(signed.signed);
      setSent(result);
      setStep('sent');
      onSubmitted?.({
        id: `pending-tron-${result.txId.slice(0, 12)}`,
        chainId: 'tron',
        direction: 'out',
        standard: review.asset.standard === 'native' ? 'native' : 'token',
        symbol: review.asset.symbol,
        decimals: review.asset.decimals,
        amountRaw: review.amountRaw,
        amount: formatUnits(BigInt(review.amountRaw), review.asset.decimals),
        counterparty: review.recipient,
        timestamp: Math.floor(Date.now() / 1000),
        feeRaw: '0',
        fee: '0',
        status: 'pending',
        hash: result.txId,
        comment: null,
        isScam: false,
        isBounce: false,
      });
      toast.show('Transaction submitted');
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };

  if (step === 'sent' && sent) {
    return (
      <PhoneFrame>
        <ScreenHeader title="Submitted" onBack={onBack} />
        <main className="flex flex-1 flex-col items-center gap-4 px-5 pt-6">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-positive-bg text-[26px] font-bold text-positive">
            ✓
          </div>
          <p className="text-center text-[13px] leading-relaxed text-ink-2">
            Your TRON transfer was submitted to the network.
          </p>
          <Card className="w-full break-all p-4 text-[12px] text-ink-2">
            <p className="font-mono text-ink">{sent.txId}</p>
          </Card>
          <Button onClick={onBack}>Done</Button>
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
        <main className="flex flex-1 flex-col gap-4 px-4 pb-10 pt-3">
          <Card className="flex flex-col gap-2 p-4 text-[13px]">
            <div className="flex items-center justify-between">
              <span className="text-ink-2">You send</span>
              <span className="tabular font-semibold text-ink">
                {formatUnits(BigInt(review.amountRaw), review.asset.decimals)} {review.asset.symbol}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink-2">To</span>
              <span className="break-all font-mono text-[12px] text-ink">{review.recipient}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink-2">Network</span>
              <span className="text-ink">TRON</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink-2">
                Fee ({review.feeKind === 'energy' ? 'energy' : 'bandwidth'})
              </span>
              <span className="text-ink">
                ~{formatUnits(BigInt(review.feeEstimateSun), 6)} TRX
                {review.feeLimitSun !== '0'
                  ? ` (max ${formatUnits(BigInt(review.feeLimitSun), 6)} TRX)`
                  : ''}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink-2">Transaction</span>
              <span className="break-all font-mono text-[10px] text-ink-muted">
                {review.transaction.txID.slice(0, 16)}…
              </span>
            </div>
          </Card>
          <Notice tone="warning">{`Send only ${review.asset.symbol} on TRON to this address.`}</Notice>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <div className="mt-auto flex flex-col gap-2.5 pt-2">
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
              {busy ? 'Working…' : 'Confirm & Send'}
            </Button>
          </div>
        </main>
      </PhoneFrame>
    );
  }

  return (
    <PhoneFrame>
      <ScreenHeader title="Send TRX" onBack={onBack} />
      <main className="flex flex-1 flex-col gap-4 px-4 pb-10 pt-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="tron-asset" className="px-1 text-[12.5px] font-semibold text-ink-2">
            Asset
          </label>
          <select
            id="tron-asset"
            data-testid="tron-send-asset"
            value={assetId}
            onChange={(event) => {
              setAssetId(event.target.value);
              setError(null);
            }}
            className="glass-input min-h-12 px-4 text-[15px] text-ink focus:outline-none"
          >
            {tronAssets.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.symbol} — {entry.balance}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2 px-1 text-[12px] text-ink-muted">
          <TokenAvatar symbol={asset?.symbol ?? 'TRX'} chainBadge="TRON" size={20} />
          Balance {asset ? `${asset.balance} ${asset.symbol}` : '—'}
        </div>
        <Field
          id="tron-recipient"
          label="Recipient"
          value={recipient}
          onChange={(event) => {
            setRecipient(event.target.value);
          }}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="T…"
        />
        <Field
          id="tron-amount"
          data-testid="tron-send-amount"
          label="Amount"
          value={amount}
          onChange={(event) => {
            setAmount(sanitizeDecimal(event.target.value));
          }}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.0"
        />
        {error ? <ErrorText>{error}</ErrorText> : null}
        <div className="mt-auto flex flex-col gap-2.5 pt-2">
          <Button onClick={() => void buildReview()} disabled={busy}>
            {busy ? 'Working…' : 'Review transfer'}
          </Button>
        </div>
      </main>
    </PhoneFrame>
  );
}

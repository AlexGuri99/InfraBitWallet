/**
 * Solana Send (native SOL + curated SPL tokens).
 *
 * form → review (server fee/blockhash estimate, locally compiled message) → broadcast. The vault
 * signs the exact compiled message with Ed25519; the private key never leaves the session. SPL
 * transfers to a recipient without an ATA prepend idempotent ATA creation and show its rent.
 */
import { useMemo, useState } from 'react';
import type { PublicAccountInfo, VaultManager } from '@onezerowallet/crypto-vault';
import type { ChainSigner } from '@onezerowallet/core';
import {
  SolChainAdapter,
  formatUnits,
  formatUsd,
  isValidAddress,
  parseUnits,
  type SolAssetBalance,
  type SolFeeEstimate,
} from '@onezerowallet/chain-sol';
import { SolApiError, type SolApi } from '../sol/api';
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

export interface SolSendPrefill {
  assetId?: string | undefined;
  recipient?: string | undefined;
}

interface ReviewState {
  fee: SolFeeEstimate;
  payload: string;
  signature: string;
  asset: SolAssetBalance;
  amountRaw: bigint;
  recipient: string;
}

function assetKey(asset: SolAssetBalance): string {
  return asset.assetId;
}

function errorText(error: unknown): string {
  if (error instanceof SolApiError) {
    if (error.code === 'signing_disabled')
      return 'Signing is temporarily disabled by the operator.';
    if (error.code === 'invalid_transaction') return 'The signed transaction was rejected.';
    return 'Could not reach Solana. Nothing was sent.';
  }
  return 'Could not build or sign the transfer. Nothing was sent.';
}

export function SolSendScreen({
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
  assets: SolAssetBalance[];
  api: SolApi;
  signingDisabled?: boolean | undefined;
  prefill?: SolSendPrefill | undefined;
  onBack: () => void;
  /** Receives the broadcast signature plus the reviewed transfer details. */
  onSubmitted?:
    | ((
        signature: string,
        details: { symbol: string; decimals: number; amountRaw: string; recipient: string },
      ) => void)
    | undefined;
}) {
  const toast = useToast();
  const address = info.sol?.address;
  const sendable = useMemo(() => {
    const funded = assets.filter((entry) => entry.balanceRaw !== '0');
    return funded.length > 0 ? funded : assets;
  }, [assets]);
  const initial = prefill?.assetId
    ? (sendable.find((entry) => entry.assetId === prefill.assetId) ?? sendable[0])
    : sendable[0];
  const [selectedKey, setSelectedKey] = useState(initial ? assetKey(initial) : 'native');
  const [recipient, setRecipient] = useState(prefill?.recipient ?? '');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<'form' | 'review' | 'sent'>('form');
  const [review, setReview] = useState<ReviewState | null>(null);
  const [sent, setSent] = useState<{ signature: string; explorerUrl: string } | null>(null);

  const asset = useMemo(
    () => sendable.find((entry) => assetKey(entry) === selectedKey) ?? sendable[0],
    [sendable, selectedKey],
  );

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
    if (!asset) return 'No asset selected';
    if (!isValidAddress(recipient.trim())) return 'Enter a valid Solana address';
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
      const destination = recipient.trim();
      const fee = await api.estimateFee({
        from: address,
        to: destination,
        assetId: asset.assetId,
        amountRaw: rawAmount.toString(),
      });
      if (
        asset.standard === 'native' &&
        rawAmount + BigInt(fee.feeRaw) > BigInt(asset.balanceRaw)
      ) {
        setError('Amount exceeds balance minus the network fee');
        return;
      }
      const adapter = new SolChainAdapter({
        accountContext: () => ({
          recentBlockhash: fee.recentBlockhash,
          recipientAtaExists: !fee.requiresAtaCreation,
          accountIndex: 0,
        }),
        broadcastRawTransaction: (payload) => api.broadcast(payload),
      });
      const signer: ChainSigner = {
        signDigest: (chainId, accountIndex, digest) =>
          session.signDigest('sol', accountIndex, digest),
      };
      const draft = await adapter.buildTransfer({
        from: address,
        to: destination,
        amountRaw: rawAmount.toString(),
        assetId: asset.assetId,
      });
      const signed = await adapter.signTransfer(draft, signer);
      setReview({
        fee,
        payload: signed.payload,
        signature: signed.localHash ?? '',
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
      const result = await api.broadcast(review.payload);
      setSent({ signature: result.signature, explorerUrl: result.explorerUrl });
      setStep('sent');
      onSubmitted?.(result.signature, {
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

  if (step === 'sent' && sent && review) {
    return (
      <PhoneFrame>
        <ScreenHeader title="Submitted" onBack={onBack} />
        <main className="flex flex-1 flex-col items-center gap-4 px-5 pt-6">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-positive-bg text-[26px] font-bold text-positive">
            ✓
          </div>
          <p className="text-center text-[13px] leading-relaxed text-ink-2">
            Your transaction was submitted to Solana. It will appear in Activity when confirmed.
          </p>
          <Card className="w-full p-4 text-center">
            <p className="tabular text-[22px] font-extrabold tracking-[-0.02em] text-ink">
              {formatUnits(review.amountRaw, review.asset.decimals)} {review.asset.symbol}
            </p>
            <p className="mt-1 text-[12px] font-semibold text-ink-2">SOL · Solana</p>
            <a
              className="mt-2 block break-all text-[11.5px] font-medium text-accent-link underline"
              href={sent.explorerUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              solscan.io/{sent.signature.slice(0, 18)}…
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
    const feeSol = formatUnits(BigInt(review.fee.feeRaw), 9);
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
                  SOL
                </span>
                Solana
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
              <span className="text-[13px] text-ink-2">Network fee</span>
              <span className="tabular text-[13px] font-semibold text-ink">
                {feeSol} SOL
                {review.fee.usdValue !== null ? ` · ${formatUsd(review.fee.usdValue)}` : ''}
              </span>
            </div>
            {review.fee.requiresAtaCreation ? (
              <p className="text-[11.5px] text-ink-muted">
                Includes {formatUnits(BigInt(review.fee.ataRentRaw), 9)} SOL one-time rent for the
                recipient&apos;s token account.
              </p>
            ) : null}
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-ink-2">Signature</span>
              <span className="tabular text-[12px] text-ink-2">
                {review.signature.slice(0, 10)}…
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
          <label htmlFor="sol-send-asset" className="px-1 text-[12.5px] font-semibold text-ink-2">
            Asset
          </label>
          <div className="flex items-center gap-3 rounded-2xl border border-hairline bg-surface px-3 py-2">
            <TokenAvatar symbol={asset?.symbol ?? 'SOL'} size={40} />
            <select
              id="sol-send-asset"
              data-testid="sol-send-asset"
              className="min-h-10 flex-1 bg-transparent text-[15px] font-semibold text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)]"
              value={asset ? assetKey(asset) : ''}
              onChange={(event) => {
                setSelectedKey(event.target.value);
                setAmount('');
                setError(null);
              }}
            >
              {sendable.map((entry) => (
                <option key={assetKey(entry)} value={assetKey(entry)}>
                  {entry.symbol} · SOL — {entry.balance}
                </option>
              ))}
            </select>
          </div>
        </div>

        <Field
          id="sol-send-recipient"
          label="Recipient"
          value={recipient}
          onChange={(event) => {
            setRecipient(event.target.value);
            setError(null);
          }}
          autoComplete="off"
          spellCheck={false}
          placeholder="Base58 address"
        />

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between px-1">
            <label htmlFor="sol-send-amount" className="text-[12.5px] font-semibold text-ink-2">
              Amount
            </label>
            <button
              type="button"
              onClick={() => {
                if (asset) setAmount(asset.balance);
              }}
              className="pressable rounded-full bg-surface-secondary px-2.5 py-1 text-[11.5px] font-bold text-accent-link focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)]"
            >
              Max
            </button>
          </div>
          <input
            id="sol-send-amount"
            data-testid="sol-send-amount"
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
            {asset ? `${asset.balance} ${asset.symbol} available on Solana` : '—'}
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

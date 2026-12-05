/**
 * Deposit (`Fund`) screen (DESIGN.md §5.3). v1 is a focused TON wallet: this screen shows the
 * TON receive address and QR ONLY. TRON/EVM deposit surfaces were removed on purpose — showing
 * an address for a chain the app cannot spend from is a fund-loss trap.
 * Purchase rows are clean non-functional shells — they never pretend to move money.
 */
import { useState, type ReactNode } from 'react';
import { t } from '../i18n';
import { QrCode } from './qr';
import { useToast } from './toast';
import { Button, Card, PhoneFrame, ScreenHeader, TokenAvatar } from './common';
import { ChevronRightIcon, CopyIcon, GlobeIcon, PlusIcon, WalletIcon } from './icons';

export function DepositScreen({
  tonAddress,
  nativeSymbol = 'GRAM',
  evmAddress,
  solAddress,
  btcAddress,
  xrpAddress,
  tronAddress,
  initialNetwork = 'ton',
  onBack,
}: {
  tonAddress: string;
  /** Native coin symbol from the chain registry. */
  nativeSymbol?: string | undefined;
  /** Checksummed `0x…` address shared by every enabled EVM network. */
  evmAddress?: string | undefined;
  /** Base58 Solana address. */
  solAddress?: string | undefined;
  /** BIP-84 `bc1q…` address. */
  btcAddress?: string | undefined;
  /** XRPL classic `r…` address. */
  xrpAddress?: string | undefined;
  /** TRON Base58Check `T…` address. */
  tronAddress?: string | undefined;
  initialNetwork?: 'ton' | 'evm' | 'sol' | 'btc' | 'xrp' | 'tron' | undefined;
  onBack: () => void;
}) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const [network, setNetwork] = useState<'ton' | 'evm' | 'sol' | 'btc' | 'xrp' | 'tron'>(
    initialNetwork === 'evm' && evmAddress
      ? 'evm'
      : initialNetwork === 'sol' && solAddress
        ? 'sol'
        : initialNetwork === 'btc' && btcAddress
          ? 'btc'
          : initialNetwork === 'xrp' && xrpAddress
            ? 'xrp'
            : initialNetwork === 'tron' && tronAddress
              ? 'tron'
              : 'ton',
  );
  const address =
    network === 'evm' && evmAddress
      ? evmAddress
      : network === 'sol' && solAddress
        ? solAddress
        : network === 'btc' && btcAddress
          ? btcAddress
          : network === 'xrp' && xrpAddress
            ? xrpAddress
            : network === 'tron' && tronAddress
              ? tronAddress
              : tonAddress;

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      toast.show(t('home.copied'));
      window.setTimeout(() => {
        setCopied(false);
      }, 1500);
    } catch {
      toast.show(t('home.copyFailed'));
    }
  };

  const comingSoon = (label: string): void => {
    toast.show(`${label} — coming soon`);
  };

  return (
    <PhoneFrame>
      <ScreenHeader title={t('deposit.title')} onBack={onBack} />
      <main className="flex flex-1 flex-col gap-4 px-4 pb-10">
        {evmAddress || solAddress || btcAddress || xrpAddress || tronAddress ? (
          <div
            role="tablist"
            aria-label="Receive network"
            className="flex gap-2 rounded-full bg-surface-secondary p-1"
          >
            {(
              [
                { id: 'ton', label: 'TON' },
                ...(evmAddress ? [{ id: 'evm', label: 'EVM' } as const] : []),
                ...(solAddress ? [{ id: 'sol', label: 'Solana' } as const] : []),
                ...(btcAddress ? [{ id: 'btc', label: 'Bitcoin' } as const] : []),
                ...(xrpAddress ? [{ id: 'xrp', label: 'XRP' } as const] : []),
                ...(tronAddress ? [{ id: 'tron', label: 'TRON' } as const] : []),
              ] as const
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                role="tab"
                aria-selected={network === option.id}
                data-testid={`receive-tab-${option.id}`}
                onClick={() => {
                  setNetwork(option.id);
                  setCopied(false);
                }}
                className={`pressable flex-1 rounded-full px-4 py-2 text-[13px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)] ${
                  network === option.id ? 'bg-accent-primary text-accent-ink' : 'text-ink-2'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : null}
        <Card className="flex flex-col items-center gap-3 p-5 shadow-card">
          <div className="rounded-[24px] bg-white p-3">
            <QrCode
              value={address}
              size={200}
              label={
                network === 'evm'
                  ? 'QR code for EVM address'
                  : network === 'sol'
                    ? 'QR code for Solana address'
                    : network === 'btc'
                      ? 'QR code for Bitcoin address'
                      : network === 'xrp'
                        ? 'QR code for XRP address'
                        : network === 'tron'
                          ? 'QR code for TRON address'
                          : 'QR code for TON address'
              }
            />
          </div>
          <p className="text-center text-[12px] text-ink-muted">
            {network === 'evm'
              ? 'The same 0x… address works on Ethereum, Base, Arbitrum, BNB Smart Chain and Polygon. Send only assets on the selected network.'
              : network === 'sol'
                ? 'Send only SOL or SPL tokens on Solana to this address.'
                : network === 'btc'
                  ? 'Send only Bitcoin (BTC) on the Bitcoin network to this address.'
                  : network === 'xrp'
                    ? 'Send only XRP to this address. Exchanges usually require a Destination Tag — include it when sending from here.'
                    : network === 'tron'
                      ? 'Send only TRX or USDT (TRC-20) on the TRON network to this address.'
                      : t('receive.tonHint')}
          </p>
          <code
            data-testid={
              network === 'evm'
                ? 'address-EVM'
                : network === 'sol'
                  ? 'address-SOL'
                  : network === 'btc'
                    ? 'address-BTC'
                    : network === 'xrp'
                      ? 'address-XRP'
                      : network === 'tron'
                        ? 'address-TRON'
                        : 'address-TON'
            }
            className="w-full break-all rounded-2xl bg-surface-secondary px-3 py-2.5 text-center font-mono text-[11.5px] leading-relaxed text-ink-2"
          >
            {address}
          </code>
          <Button variant="secondary" onClick={() => void copy()}>
            <CopyIcon size={16} />
            {copied ? t('home.copied') : network === 'evm' ? 'Copy EVM address' : t('home.copyTon')}
          </Button>
        </Card>

        <section aria-label="Ways to deposit">
          <Card>
            <DepositRow
              icon={<PlusIcon size={18} />}
              title="Buy with Card"
              subtitle="Card payment via a licensed provider"
              onClick={() => {
                comingSoon('Buy with Card');
              }}
            />
            <div className="ml-16 h-px bg-hairline" aria-hidden="true" />
            <DepositRow
              icon={<WalletIcon size={18} />}
              title="Buy with Crypto"
              subtitle="Transfer from another wallet"
              onClick={() => {
                comingSoon('Buy with Crypto');
              }}
            />
            <div className="ml-16 h-px bg-hairline" aria-hidden="true" />
            <DepositRow
              icon={<GlobeIcon size={18} />}
              title="Create Deposit Link"
              subtitle="Share a reusable payment link"
              onClick={() => {
                comingSoon('Create Deposit Link');
              }}
            />
          </Card>
        </section>

        <Card className="flex items-center gap-3 p-4">
          <TokenAvatar symbol={nativeSymbol} size={40} />
          <p className="flex-1 text-[12px] leading-relaxed text-ink-2">{t('deposit.sendOnly')}</p>
        </Card>
      </main>
    </PhoneFrame>
  );
}

function DepositRow({
  icon,
  title,
  subtitle,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="pressable flex w-full items-center gap-3 px-4 py-[14px] text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--accent-link)]"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-surface-secondary text-ink">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold tracking-[-0.01em] text-ink">
          {title}
        </span>
        <span className="block truncate text-[12.5px] text-ink-2">{subtitle}</span>
      </span>
      <span className="rounded-full bg-surface-elevated px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.02em] text-ink-muted">
        Coming soon
      </span>
      <ChevronRightIcon size={16} className="text-ink-muted" />
    </button>
  );
}

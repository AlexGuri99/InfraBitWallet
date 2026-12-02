/**
 * Branded coin icons and monogram fallbacks.
 *
 * Only the coins this build actually supports are imported by name from `react-web3-icons`
 * (MIT, `sideEffects: false`), so Vite tree-shakes every other icon out of the bundle. Icons are
 * inline SVG — no remote image host, no `data:` URI, CSP stays `img-src 'self' data:`/`self`.
 *
 * Unknown dynamic jettons never fetch a remote logo: they render a deterministic tinted monogram
 * derived only from their symbol.
 */
import type { ComponentType } from 'react';
import { tonAddressEquals } from '@onezerowallet/chain-ton';
import { EthCircle, Ton, Trx, UsdtCircle } from 'react-web3-icons/coin';

type IconComponent = ComponentType<{
  size?: number | string;
  className?: string;
  'aria-hidden'?: boolean | 'true' | 'false';
}>;

/** Canonical mainnet contract addresses; identity is by address, never by a mutable symbol. */
export const MAINNET_USDT_ADDRESS = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
const NATIVE_TON_ADDRESS = 'EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c';

/** Small, self-authored marks (inline SVG keeps CSP `img-src 'self'`). */
function mark(bg: string, fg: string, text: string): IconComponent {
  return function Mark({ size = 40 }: { size?: number | string }) {
    return (
      <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="20" fill={bg} />
        <text
          x="20"
          y="20"
          textAnchor="middle"
          dominantBaseline="central"
          fontFamily="Plus Jakarta Sans Variable, sans-serif"
          fontSize={text.length > 2 ? 10 : 13}
          fontWeight="800"
          fill={fg}
        >
          {text}
        </text>
      </svg>
    );
  };
}

const TsTon = mark('#0f766e', '#ffffff', 'ts');
const Not = mark('#111814', '#ffffff', 'NOT');
const Dogs = mark('#f59e0b', '#111814', 'DOG');
const Ston = mark('#2563eb', '#ffffff', 'STON');
const Btc = mark('#F7931A', '#ffffff', '₿');
const Xrp = mark('#23292F', '#ffffff', 'X');
const Sol = mark('#9945FF', '#ffffff', 'S');
const Bnb = mark('#F3BA2F', '#111814', 'B');
const Pol = mark('#8247E5', '#ffffff', 'P');
const Usdc = mark('#2775CA', '#ffffff', '$');

/** Every brand we ship today. Add an entry here only when the coin is supported. */
const KNOWN_ICONS: Record<string, IconComponent> = {
  TON: Ton,
  USDT: UsdtCircle,
  TRX: Trx,
  ETH: EthCircle,
  BTC: Btc,
  XRP: Xrp,
  SOL: Sol,
  BNB: Bnb,
  POL: Pol,
  USDC: Usdc,
  TSTON: TsTon,
  NOT: Not,
  DOGS: Dogs,
  STON: Ston,
};

/** Aliases that appear in the UI but resolve to a known coin brand. */
const ALIASES: Record<string, string> = {
  TONCOIN: 'TON',
  GRAM: 'TON',
  TRON: 'TRX',
  EVM: 'ETH',
  ETHEREUM: 'ETH',
  TETHER: 'USDT',
  'USD₮': 'USDT',
  BITCOIN: 'BTC',
  SOLANA: 'SOL',
  POLYGON: 'POL',
  BSC: 'BNB',
  BNBCHAIN: 'BNB',
  USDCOIN: 'USDC',
};

const MONOGRAM_TONES = [
  'bg-positive-bg text-positive',
  'bg-swap-bg text-swap',
  'bg-surface-elevated text-ink',
  'bg-hero text-hero-ink',
  'bg-surface-secondary text-ink-2',
] as const;

function normalize(symbol: string): string {
  const upper = symbol.trim().toUpperCase();
  return ALIASES[upper] ?? upper;
}

function monogramTone(symbol: string): string {
  let hash = 0;
  for (let index = 0; index < symbol.length; index++) {
    hash = (hash * 31 + symbol.charCodeAt(index)) >>> 0;
  }
  return MONOGRAM_TONES[hash % MONOGRAM_TONES.length] ?? MONOGRAM_TONES[0];
}

function monogramText(symbol: string): string {
  const cleaned = symbol.replace(/[^A-Za-z0-9]/g, '');
  return (cleaned.length > 0 ? cleaned : '?').slice(0, 2).toUpperCase();
}

/** Resolve a canonical contract address to a brand, before ever trusting the symbol. */
function addressBrand(address: string | undefined): string | null {
  if (!address) return null;
  if (tonAddressEquals(address, MAINNET_USDT_ADDRESS)) return 'USDT';
  if (tonAddressEquals(address, NATIVE_TON_ADDRESS)) return 'TON';
  return null;
}

export function CoinIcon({
  symbol,
  address,
  size = 40,
  className = '',
}: {
  symbol: string;
  /** Contract address (jetton master) or native asset address when known. */
  address?: string | undefined;
  size?: number;
  className?: string;
}) {
  const key = addressBrand(address) ?? normalize(symbol);
  const Icon = KNOWN_ICONS[key];

  if (Icon) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-hairline ${className}`}
        style={{ width: size, height: size }}
      >
        <Icon size={size} aria-hidden="true" />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold tracking-[-0.02em] ${monogramTone(
        key,
      )} ${className}`}
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.36)) }}
    >
      {monogramText(symbol)}
    </span>
  );
}

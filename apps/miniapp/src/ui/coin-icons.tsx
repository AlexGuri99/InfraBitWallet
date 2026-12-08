/**
 * Branded coin and network icons plus monogram fallbacks.
 *
 * Icons come from `@web3icons/react` (MIT, `sideEffects: false`). They are imported **explicitly
 * by name from their own module** — never `import *` and never the `@web3icons/react/dynamic`
 * registry — so Vite tree-shakes every unused brand out of the bundle. Every icon is an inline
 * SVG: no remote image host, no `data:` URI, so CSP stays `img-src 'self' data:`/`self`.
 *
 * Unknown dynamic jettons never fetch a remote logo: they render a deterministic tinted monogram
 * derived only from their symbol.
 */
import type { ComponentType } from 'react';
import TokenBNB from '@web3icons/react/icons/tokens/TokenBNB';
import TokenBTC from '@web3icons/react/icons/tokens/TokenBTC';
import TokenETH from '@web3icons/react/icons/tokens/TokenETH';
import TokenPOL from '@web3icons/react/icons/tokens/TokenPOL';
import TokenSOL from '@web3icons/react/icons/tokens/TokenSOL';
import TokenTON from '@web3icons/react/icons/tokens/TokenTON';
import TokenTRX from '@web3icons/react/icons/tokens/TokenTRX';
import TokenUSDC from '@web3icons/react/icons/tokens/TokenUSDC';
import TokenUSDT from '@web3icons/react/icons/tokens/TokenUSDT';
import TokenXRP from '@web3icons/react/icons/tokens/TokenXRP';
import NetworkArbitrumOne from '@web3icons/react/icons/networks/NetworkArbitrumOne';
import NetworkBase from '@web3icons/react/icons/networks/NetworkBase';
import NetworkBinanceSmartChain from '@web3icons/react/icons/networks/NetworkBinanceSmartChain';
import NetworkBitcoin from '@web3icons/react/icons/networks/NetworkBitcoin';
import NetworkEthereum from '@web3icons/react/icons/networks/NetworkEthereum';
import NetworkPolygon from '@web3icons/react/icons/networks/NetworkPolygon';
import NetworkSolana from '@web3icons/react/icons/networks/NetworkSolana';
import NetworkTon from '@web3icons/react/icons/networks/NetworkTon';
import NetworkTron from '@web3icons/react/icons/networks/NetworkTron';
import NetworkXrp from '@web3icons/react/icons/networks/NetworkXrp';
import { normalizeTokenSymbol, tonAddressEquals } from '@onezerowallet/chain-ton';

interface BrandIconProps {
  size?: number | string;
  className?: string;
  variant?: 'branded' | 'mono' | 'background';
  'aria-hidden'?: boolean | 'true' | 'false';
}

type IconComponent = ComponentType<BrandIconProps>;

/** Canonical mainnet contract addresses; identity is by address, never by a mutable symbol. */
export const MAINNET_USDT_ADDRESS = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
const NATIVE_TON_ADDRESS = 'EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c';

/** Small, self-authored marks for jettons the icon set does not cover (CSP-safe inline SVG). */
function mark(bg: string, fg: string, text: string): IconComponent {
  return function Mark({ size = 40 }: BrandIconProps) {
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

/**
 * Every branded token this build ships. Each entry is a static import, so the bundle only carries
 * the brands that are actually reachable.
 */
const TOKEN_ICONS: Record<string, IconComponent> = {
  TON: TokenTON,
  USDT: TokenUSDT,
  USDC: TokenUSDC,
  BTC: TokenBTC,
  ETH: TokenETH,
  SOL: TokenSOL,
  XRP: TokenXRP,
  BNB: TokenBNB,
  TRX: TokenTRX,
  POL: TokenPOL,
  TSTON: TsTon,
  NOT: Not,
  DOGS: Dogs,
  STON: Ston,
};

/** Chain identities for the network badge (addresses never decide a brand here). */
const NETWORK_ICONS: Record<string, IconComponent> = {
  TON: NetworkTon,
  ETH: NetworkEthereum,
  BASE: NetworkBase,
  ARB: NetworkArbitrumOne,
  BNB: NetworkBinanceSmartChain,
  POL: NetworkPolygon,
  SOL: NetworkSolana,
  BTC: NetworkBitcoin,
  XRP: NetworkXrp,
  TRON: NetworkTron,
};

/** Aliases that appear in the UI but resolve to a known coin brand. */
const ALIASES: Record<string, string> = {
  TONCOIN: 'TON',
  GRAM: 'TON',
  TRON: 'TRX',
  EVM: 'ETH',
  ETHEREUM: 'ETH',
  TETHER: 'USDT',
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
  // `USD₮` (STON.fi/TonAPI) collapses to `USDT` here, so the brand actually renders.
  const key = normalizeTokenSymbol(symbol);
  return ALIASES[key] ?? key;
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

/** Which brand, if any, a symbol/address resolves to. */
export function tokenBrand(symbol: string, address?: string): IconComponent | null {
  return TOKEN_ICONS[addressBrand(address) ?? normalize(symbol)] ?? null;
}

/**
 * Branded token mark (`variant="branded"`) for a coin this build ships. Renders nothing when the
 * token has no brand, so callers can fall back to a monogram.
 */
export function TokenIcon({
  symbol,
  address,
  size = 40,
}: {
  symbol: string;
  address?: string | undefined;
  size?: number;
}) {
  const Icon = tokenBrand(symbol, address);
  if (!Icon) return null;
  return <Icon size={size} variant="branded" aria-hidden="true" />;
}

/** Which branded network mark a chain badge resolves to, if any. */
export function networkBrand(chain: string): IconComponent | null {
  return NETWORK_ICONS[chain.trim().toUpperCase()] ?? null;
}

/**
 * Branded network mark (`variant="branded"`) for a chain badge ticker (`ETH`, `BASE`, `ARB`,
 * `BNB`, `POL`, `SOL`, `BTC`, `XRP`, `TRON`, `TON`). Renders nothing for an unknown chain.
 */
export function NetworkIcon({ chain, size = 16 }: { chain: string; size?: number }) {
  const Icon = networkBrand(chain);
  if (!Icon) return null;
  return <Icon size={size} variant="branded" aria-hidden="true" />;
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
  const Icon = tokenBrand(symbol, address);

  if (Icon) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-hairline ${className}`}
        style={{ width: size, height: size }}
      >
        <Icon size={size} variant="branded" aria-hidden="true" />
      </span>
    );
  }

  const key = normalize(symbol);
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

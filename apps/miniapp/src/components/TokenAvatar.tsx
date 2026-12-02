/**
 * Token avatar with a MyTonWallet-style cutout chain badge.
 *
 * The token mark is an inline SVG from `ui/coin-icons` (no remote images, CSP unchanged). The
 * badge is a 16px self-authored disc with a 2px ring matching the card surface, shown only where
 * the network is not implied by the token itself (tokens and L2 native ETH).
 */
import { CoinIcon } from '../ui/coin-icons';

interface ChainBadgeStyle {
  background: string;
  label: string;
}

const CHAIN_BADGES: Record<string, ChainBadgeStyle> = {
  TON: { background: '#0098EA', label: 'T' },
  ETH: { background: '#627EEA', label: 'Ξ' },
  BASE: { background: '#0052FF', label: 'B' },
  ARB: { background: '#28A0F0', label: 'A' },
  BNB: { background: '#F3BA2F', label: 'B' },
  POL: { background: '#8247E5', label: 'P' },
  SOL: { background: '#9945FF', label: 'S' },
  BTC: { background: '#F7931A', label: '₿' },
  XRP: { background: '#23292F', label: 'X' },
};

export interface TokenAvatarProps {
  symbol: string;
  /** Canonical contract address, resolved before the symbol. */
  address?: string | undefined;
  size?: number;
  className?: string;
  /** Chain badge ticker (ETH, BASE, ARB, BNB, POL, SOL, BTC, XRP). Omit to hide the badge. */
  chainBadge?: string | undefined;
  /** Accessible description of the badge network. */
  chainLabel?: string | undefined;
}

export function TokenAvatar({
  symbol,
  address,
  size = 40,
  className = '',
  chainBadge,
  chainLabel,
}: TokenAvatarProps) {
  const badge = chainBadge ? CHAIN_BADGES[chainBadge.toUpperCase()] : undefined;
  return (
    <span className={`relative inline-flex shrink-0 ${className}`}>
      <CoinIcon symbol={symbol} address={address} size={size} />
      {chainBadge ? (
        <span
          data-testid={`chain-badge-${chainBadge.toUpperCase()}`}
          aria-label={chainLabel ?? `${chainBadge} network`}
          className="absolute -bottom-0.5 -right-0.5 flex items-center justify-center rounded-full font-bold leading-none text-white"
          style={{
            width: 16,
            height: 16,
            background: badge?.background ?? '#52665B',
            borderWidth: 2,
            borderStyle: 'solid',
            borderColor: 'var(--bg-surface)',
            fontSize: 8,
          }}
        >
          {badge?.label ?? chainBadge.slice(0, 1).toUpperCase()}
        </span>
      ) : null}
    </span>
  );
}

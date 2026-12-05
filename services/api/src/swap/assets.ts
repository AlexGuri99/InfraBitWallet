/**
 * Cross-chain swap asset registry.
 *
 * Every supported chain is represented once (plus curated stablecoins/ETH variants), with the
 * provider-side currency/network identifiers kept in one reviewed table. IDs match the wallet's
 * portfolio asset ids (`<chain>:<native|token>`), so the UI can map an AssetView directly.
 */
export type SwapChainId =
  | 'ton'
  | 'ethereum'
  | 'base'
  | 'arbitrum'
  | 'bsc'
  | 'polygon'
  | 'solana'
  | 'bitcoin'
  | 'xrp'
  | 'tron';

export interface SwapAssetConfig {
  /** `${chain}:${assetId}` — same shape the portfolio uses. */
  id: string;
  chain: SwapChainId;
  symbol: string;
  decimals: number;
  /** Provider ticker (ChangeNOW/LetsExchange-compatible). */
  providerCurrency: string;
  providerNetwork: string;
}

const USDC_ETH = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const USDT_ETH = '0xdac17f958d2ee523a2206206994597c13d831ec7';
const USDC_BASE = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const USDC_ARB = '0xaf88d065e77c8cc2239327c5edb3a432268e5831';
const USDT_BSC = '0x55d398326f99059ff775485246999027b3197955';
const USDC_POLYGON = '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359';
const USDC_SOL = 'epjfwdd5aufqssqem2qn1xzybapc8g4wegkzwytdt1v';
const USDT_SOL = 'es9vmfrzacermjfrf4h2fyd4kconky11mccce8benwnyb';

/** Tonstakers/STON jettons are not in the cross-chain table; TON native and USDT are. */
export const SWAP_ASSETS: readonly SwapAssetConfig[] = Object.freeze([
  {
    id: 'ton:native',
    chain: 'ton',
    symbol: 'TON',
    decimals: 9,
    providerCurrency: 'ton',
    providerNetwork: 'ton',
  },
  {
    id: 'ton:usdt',
    chain: 'ton',
    symbol: 'USDT',
    decimals: 6,
    providerCurrency: 'usdt',
    providerNetwork: 'ton',
  },

  {
    id: 'evm:native',
    chain: 'ethereum',
    symbol: 'ETH',
    decimals: 18,
    providerCurrency: 'eth',
    providerNetwork: 'eth',
  },
  {
    id: `evm:${USDC_ETH}`,
    chain: 'ethereum',
    symbol: 'USDC',
    decimals: 6,
    providerCurrency: 'usdc',
    providerNetwork: 'eth',
  },
  {
    id: `evm:${USDT_ETH}`,
    chain: 'ethereum',
    symbol: 'USDT',
    decimals: 6,
    providerCurrency: 'usdt',
    providerNetwork: 'eth',
  },

  {
    id: 'evm:base:native',
    chain: 'base',
    symbol: 'ETH',
    decimals: 18,
    providerCurrency: 'eth',
    providerNetwork: 'base',
  },
  {
    id: `evm:base:${USDC_BASE}`,
    chain: 'base',
    symbol: 'USDC',
    decimals: 6,
    providerCurrency: 'usdc',
    providerNetwork: 'base',
  },

  {
    id: 'evm:arbitrum:native',
    chain: 'arbitrum',
    symbol: 'ETH',
    decimals: 18,
    providerCurrency: 'eth',
    providerNetwork: 'arbitrum',
  },
  {
    id: `evm:arbitrum:${USDC_ARB}`,
    chain: 'arbitrum',
    symbol: 'USDC',
    decimals: 6,
    providerCurrency: 'usdc',
    providerNetwork: 'arbitrum',
  },

  {
    id: 'evm:bsc:native',
    chain: 'bsc',
    symbol: 'BNB',
    decimals: 18,
    providerCurrency: 'bnb',
    providerNetwork: 'bsc',
  },
  {
    id: `evm:bsc:${USDT_BSC}`,
    chain: 'bsc',
    symbol: 'USDT',
    decimals: 18,
    providerCurrency: 'usdt',
    providerNetwork: 'bsc',
  },

  {
    id: 'evm:polygon:native',
    chain: 'polygon',
    symbol: 'POL',
    decimals: 18,
    providerCurrency: 'matic',
    providerNetwork: 'polygon',
  },
  {
    id: `evm:polygon:${USDC_POLYGON}`,
    chain: 'polygon',
    symbol: 'USDC',
    decimals: 6,
    providerCurrency: 'usdc',
    providerNetwork: 'polygon',
  },

  {
    id: 'sol:native',
    chain: 'solana',
    symbol: 'SOL',
    decimals: 9,
    providerCurrency: 'sol',
    providerNetwork: 'sol',
  },
  {
    id: `sol:${USDC_SOL}`,
    chain: 'solana',
    symbol: 'USDC',
    decimals: 6,
    providerCurrency: 'usdc',
    providerNetwork: 'sol',
  },
  {
    id: `sol:${USDT_SOL}`,
    chain: 'solana',
    symbol: 'USDT',
    decimals: 6,
    providerCurrency: 'usdt',
    providerNetwork: 'sol',
  },

  {
    id: 'btc:native',
    chain: 'bitcoin',
    symbol: 'BTC',
    decimals: 8,
    providerCurrency: 'btc',
    providerNetwork: 'btc',
  },
  {
    id: 'xrp:native',
    chain: 'xrp',
    symbol: 'XRP',
    decimals: 6,
    providerCurrency: 'xrp',
    providerNetwork: 'xrp',
  },
  {
    id: 'tron:native',
    chain: 'tron',
    symbol: 'TRX',
    decimals: 6,
    providerCurrency: 'trx',
    providerNetwork: 'trx',
  },
  {
    // Tether on TRON (TRC-20). The contract address is fixed in packages/chain-tron.
    id: 'tron:usdt',
    chain: 'tron',
    symbol: 'USDT',
    decimals: 6,
    providerCurrency: 'usdt',
    providerNetwork: 'trx',
  },
] as const);

export function findSwapAsset(id: string): SwapAssetConfig | undefined {
  return SWAP_ASSETS.find((asset) => asset.id.toLowerCase() === id.toLowerCase());
}

export const SWAP_CHAINS: readonly SwapChainId[] = Object.freeze([
  'ton',
  'ethereum',
  'base',
  'arbitrum',
  'bsc',
  'polygon',
  'solana',
  'bitcoin',
  'xrp',
  'tron',
]);

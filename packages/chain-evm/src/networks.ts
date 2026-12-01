/**
 * Curated EVM network + token registry.
 *
 * Every EVM network here shares the same secp256k1 account (m/44'/60'/0'/0/0) and therefore the
 * same EIP-55 address. Only the chain id, native coin and token set differ.
 *
 * Token allowlist policy (CLAUDE.md §2): canonical, high-liquidity contracts only, addresses
 * taken from primary sources — never from memory. Sources fetched 2026-12-01:
 * - USDC (Ethereum, Base, Arbitrum, Polygon): https://developers.circle.com/stablecoins/usdc-contract-addresses
 * - USDT (Ethereum): https://tether.to/en/supported-protocols/
 * - WETH (Ethereum), USDC/USDT/WBTC (Ethereum decimals): https://tokens.uniswap.org/
 * - WETH (Base): https://docs.base.org/base-contracts/
 * - WETH (Arbitrum One): https://docs.arbitrum.io/build-decentralized-apps/reference/useful-addresses
 * - WBNB, USDT (BEP-20), USDC (Binance-Peg) on BNB Smart Chain:
 *   https://tokens.pancakeswap.finance/pancakeswap-extended.json
 *
 * Anything not on this list is not shown or spendable from the curated UI. Adding a token is a
 * reviewed change to this file.
 */

export type EvmNetworkId = 'ethereum' | 'base' | 'arbitrum' | 'bsc' | 'polygon';

export interface EvmTokenConfig {
  /** EIP-55 checksummed contract address. */
  address: string;
  symbol: string;
  name: string;
  decimals: number;
}

export interface EvmNetworkConfig {
  id: EvmNetworkId;
  chainId: number;
  /** Human-readable network name. */
  name: string;
  /** Short badge shown in lists (ETH, BASE, ARB, BNB, POL). */
  badge: string;
  nativeSymbol: string;
  nativeName: string;
  nativeDecimals: number;
  /** Explorer transaction base URL, e.g. https://etherscan.io/tx/. */
  explorerTxBase: string;
  /** Server-side env var that overrides the default RPC URL. */
  rpcEnvVar: string;
  /** Public RPC default. Overridable per deployment; never shipped to the client. */
  defaultRpcUrl: string;
  /** DeFiLlama price key for the native coin. */
  nativePriceKey: string;
  /** DeFiLlama chain prefix for ERC-20 price keys (coins.llama.fi). */
  llamaChain: string;
  tokens: readonly EvmTokenConfig[];
  /**
   * Assets shown in Home even with a zero balance. ETH and USDC are pinned on Ethereum and Base
   * so a fresh wallet still has an obvious receive target.
   */
  pinnedAssetIds: readonly string[];
}

/** Native coin pseudo-asset id. Token ids are lowercase contract addresses. */
export const EVM_NATIVE_ASSET_ID = 'native' as const;

export const EVM_NETWORKS: readonly EvmNetworkConfig[] = Object.freeze([
  {
    id: 'ethereum',
    chainId: 1,
    name: 'Ethereum',
    badge: 'ETH',
    nativeSymbol: 'ETH',
    nativeName: 'Ether',
    nativeDecimals: 18,
    explorerTxBase: 'https://etherscan.io/tx/',
    rpcEnvVar: 'EVM_RPC_ETHEREUM',
    defaultRpcUrl: 'https://ethereum-rpc.publicnode.com',
    nativePriceKey: 'coingecko:ethereum',
    llamaChain: 'ethereum',
    tokens: [
      {
        address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
        symbol: 'USDC',
        name: 'USD Coin',
        decimals: 6,
      },
      {
        address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
        symbol: 'USDT',
        name: 'Tether USD',
        decimals: 6,
      },
      {
        address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
        symbol: 'WETH',
        name: 'Wrapped Ether',
        decimals: 18,
      },
      {
        address: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599',
        symbol: 'WBTC',
        name: 'Wrapped BTC',
        decimals: 8,
      },
    ],
    pinnedAssetIds: [EVM_NATIVE_ASSET_ID, '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'],
  },
  {
    id: 'base',
    chainId: 8453,
    name: 'Base',
    badge: 'BASE',
    nativeSymbol: 'ETH',
    nativeName: 'Ether',
    nativeDecimals: 18,
    explorerTxBase: 'https://basescan.org/tx/',
    rpcEnvVar: 'EVM_RPC_BASE',
    defaultRpcUrl: 'https://base-rpc.publicnode.com',
    nativePriceKey: 'coingecko:ethereum',
    llamaChain: 'base',
    tokens: [
      {
        address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        symbol: 'USDC',
        name: 'USD Coin',
        decimals: 6,
      },
      {
        address: '0x4200000000000000000000000000000000000006',
        symbol: 'WETH',
        name: 'Wrapped Ether',
        decimals: 18,
      },
    ],
    pinnedAssetIds: [EVM_NATIVE_ASSET_ID, '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'],
  },
  {
    id: 'arbitrum',
    chainId: 42161,
    name: 'Arbitrum',
    badge: 'ARB',
    nativeSymbol: 'ETH',
    nativeName: 'Ether',
    nativeDecimals: 18,
    explorerTxBase: 'https://arbiscan.io/tx/',
    rpcEnvVar: 'EVM_RPC_ARBITRUM',
    defaultRpcUrl: 'https://arbitrum-one-rpc.publicnode.com',
    nativePriceKey: 'coingecko:ethereum',
    llamaChain: 'arbitrum',
    tokens: [
      {
        address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
        symbol: 'USDC',
        name: 'USD Coin',
        decimals: 6,
      },
      {
        address: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
        symbol: 'WETH',
        name: 'Wrapped Ether',
        decimals: 18,
      },
    ],
    pinnedAssetIds: [],
  },
  {
    id: 'bsc',
    chainId: 56,
    name: 'BNB Smart Chain',
    badge: 'BNB',
    nativeSymbol: 'BNB',
    nativeName: 'BNB',
    nativeDecimals: 18,
    explorerTxBase: 'https://bscscan.com/tx/',
    rpcEnvVar: 'EVM_RPC_BSC',
    defaultRpcUrl: 'https://bsc-rpc.publicnode.com',
    nativePriceKey: 'coingecko:binancecoin',
    llamaChain: 'bsc',
    tokens: [
      {
        address: '0x55d398326f99059fF775485246999027B3197955',
        symbol: 'USDT',
        name: 'Tether USD (BEP-20)',
        decimals: 18,
      },
      {
        address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
        symbol: 'USDC',
        name: 'Binance-Peg USD Coin',
        decimals: 18,
      },
      {
        address: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
        symbol: 'WBNB',
        name: 'Wrapped BNB',
        decimals: 18,
      },
    ],
    pinnedAssetIds: [],
  },
  {
    id: 'polygon',
    chainId: 137,
    name: 'Polygon',
    badge: 'POL',
    nativeSymbol: 'POL',
    nativeName: 'Polygon',
    nativeDecimals: 18,
    explorerTxBase: 'https://polygonscan.com/tx/',
    rpcEnvVar: 'EVM_RPC_POLYGON',
    defaultRpcUrl: 'https://polygon-bor-rpc.publicnode.com',
    nativePriceKey: 'coingecko:polygon-ecosystem-token',
    llamaChain: 'polygon',
    tokens: [
      {
        address: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
        symbol: 'USDC',
        name: 'USD Coin',
        decimals: 6,
      },
    ],
    pinnedAssetIds: [],
  },
] as const);

export const EVM_NETWORK_IDS: readonly EvmNetworkId[] = Object.freeze(
  EVM_NETWORKS.map((network) => network.id),
);

const BY_ID = new Map<EvmNetworkId, EvmNetworkConfig>(
  EVM_NETWORKS.map((network) => [network.id, network]),
);

const BY_CHAIN_ID = new Map<number, EvmNetworkConfig>(
  EVM_NETWORKS.map((network) => [network.chainId, network]),
);

export function isEvmNetworkId(value: unknown): value is EvmNetworkId {
  return typeof value === 'string' && BY_ID.has(value as EvmNetworkId);
}

export function getEvmNetwork(id: EvmNetworkId): EvmNetworkConfig {
  const network = BY_ID.get(id);
  if (!network) throw new Error(`UNKNOWN_EVM_NETWORK: ${id}`);
  return network;
}

export function evmNetworkByChainId(chainId: number): EvmNetworkConfig | undefined {
  return BY_CHAIN_ID.get(chainId);
}

/** Token config for a lowercase contract address on one network, or undefined. */
export function findEvmToken(network: EvmNetworkId, address: string): EvmTokenConfig | undefined {
  const lower = address.toLowerCase();
  return getEvmNetwork(network).tokens.find((token) => token.address.toLowerCase() === lower);
}

/** True when the asset should be shown in Home even at a zero balance. */
export function isPinnedEvmAsset(network: EvmNetworkId, assetId: string): boolean {
  const config = getEvmNetwork(network);
  const lower = assetId === EVM_NATIVE_ASSET_ID ? EVM_NATIVE_ASSET_ID : assetId.toLowerCase();
  return config.pinnedAssetIds.some((id) => id.toLowerCase() === lower);
}

/** `network:assetId` key used by the chain-agnostic ChainAdapter contract. */
export function toEvmChainAssetId(network: EvmNetworkId, assetId: string): string {
  return `${network}:${assetId === EVM_NATIVE_ASSET_ID ? EVM_NATIVE_ASSET_ID : assetId.toLowerCase()}`;
}

export interface ParsedEvmAssetId {
  network: EvmNetworkId;
  assetId: string;
}

export function parseEvmChainAssetId(value: string): ParsedEvmAssetId {
  const separator = value.indexOf(':');
  if (separator <= 0) throw new Error('INVALID_EVM_ASSET_ID');
  const network = value.slice(0, separator);
  const assetId = value.slice(separator + 1);
  if (!isEvmNetworkId(network)) throw new Error('INVALID_EVM_NETWORK');
  if (assetId.length === 0) throw new Error('INVALID_EVM_ASSET_ID');
  return {
    network,
    assetId: assetId === EVM_NATIVE_ASSET_ID ? EVM_NATIVE_ASSET_ID : assetId.toLowerCase(),
  };
}

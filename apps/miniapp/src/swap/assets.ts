/**
 * Maps portfolio assets onto the cross-chain provider registry. IDs follow the server's
 * `services/api/src/swap/assets.ts` table; assets without a mapping are not offered.
 */
import type { PublicAccountInfo } from '@onezerowallet/crypto-vault';
import type { TonNetwork } from '@onezerowallet/chain-ton';
import type { EvmAssetBalance } from '@onezerowallet/chain-evm';
import type { SolAssetBalance } from '@onezerowallet/chain-sol';
import type { AssetView } from '../ui/asset';
import { activeTonAddress } from '../ui/network';

export type SwapChainKey =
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

export interface SwapAssetOption {
  /** Provider-registry id, e.g. `evm:base:native`. */
  swapId: string;
  /** Portfolio key, unique in the UI. */
  key: string;
  chain: SwapChainKey;
  symbol: string;
  decimals: number;
  balanceRaw: string;
  usdValue: number | null;
  /** Native/asset id used by each chain adapter. */
  assetId: string;
  evmNetwork?: 'ethereum' | 'base' | 'arbitrum' | 'bsc' | 'polygon' | undefined;
  /** The user's own address on this chain (the swap payout destination). */
  address: string;
  /** False for TON jettons the cross-chain provider does not list. */
  crossChain: boolean;
}

const EVM_PREFIX: Record<string, string> = {
  ethereum: 'evm',
  base: 'evm:base',
  arbitrum: 'evm:arbitrum',
  bsc: 'evm:bsc',
  polygon: 'evm:polygon',
};

export function swapIdForEvm(network: string, assetId: string): string {
  const prefix = EVM_PREFIX[network] ?? 'evm';
  return assetId === 'native' ? `${prefix}:native` : `${prefix}:${assetId.toLowerCase()}`;
}

export function buildSwapAssets(params: {
  info: PublicAccountInfo;
  network: TonNetwork;
  tonAssets: AssetView[];
  evmAssets: EvmAssetBalance[];
  solAssets: SolAssetBalance[];
  btcBalanceRaw: string | null;
  btcUsd: number | null;
  xrpBalanceRaw: string | null;
  xrpUsd: number | null;
  /** TRON rows (native TRX + USDT TRC-20); empty when TRON is disabled. */
  tronAssets?: AssetView[] | undefined;
}): SwapAssetOption[] {
  const { info, network } = params;
  const tonAddress = activeTonAddress(info.ton, network);
  const options: SwapAssetOption[] = [];

  for (const asset of params.tonAssets) {
    const native = asset.standard === 'native';
    const isUsdt = asset.symbol.toUpperCase() === 'USDT';
    // Every TON asset is offered to STON.fi; only native TON and USDT exist in the
    // cross-chain provider registry.
    options.push({
      swapId: native ? 'ton:native' : isUsdt ? 'ton:usdt' : `ton:${asset.id}`,
      key: `ton:${asset.id}`,
      chain: 'ton',
      symbol: native ? 'TON' : asset.symbol,
      decimals: asset.decimals,
      balanceRaw: asset.balanceRaw,
      usdValue: asset.usdValue,
      assetId: native ? 'native' : asset.id,
      address: tonAddress,
      crossChain: native || isUsdt,
    });
  }

  const evmAddress = info.evm?.address ?? '';
  for (const asset of params.evmAssets) {
    if (!evmAddress) break;
    const native = asset.standard === 'native';
    const symbol = asset.symbol.toUpperCase();
    const knownNative = native;
    const knownToken =
      (symbol === 'USDC' || symbol === 'USDT') &&
      asset.network !== 'polygon' &&
      !(asset.network === 'bsc' && symbol === 'USDC');
    if (!knownNative && !knownToken) continue;
    options.push({
      swapId: swapIdForEvm(asset.network, asset.assetId),
      key: `evm:${asset.network}:${asset.assetId}`,
      chain: asset.network,
      symbol: asset.symbol,
      decimals: asset.decimals,
      balanceRaw: asset.balanceRaw,
      usdValue: asset.usdValue,
      assetId: asset.assetId,
      evmNetwork: asset.network,
      address: evmAddress,
      crossChain: true,
    });
  }

  const solAddress = info.sol?.address ?? '';
  for (const asset of params.solAssets) {
    if (!solAddress) break;
    const symbol = asset.symbol.toUpperCase();
    const native = asset.standard === 'native';
    if (!native && symbol !== 'USDC' && symbol !== 'USDT') continue;
    options.push({
      swapId: native ? 'sol:native' : `sol:${asset.assetId.toLowerCase()}`,
      key: `sol:${asset.assetId}`,
      chain: 'solana',
      symbol: asset.symbol,
      decimals: asset.decimals,
      balanceRaw: asset.balanceRaw,
      usdValue: asset.usdValue,
      assetId: asset.assetId,
      address: solAddress,
      crossChain: true,
    });
  }

  if (params.btcBalanceRaw !== null && info.btc) {
    options.push({
      swapId: 'btc:native',
      key: 'btc:native',
      chain: 'bitcoin',
      symbol: 'BTC',
      decimals: 8,
      balanceRaw: params.btcBalanceRaw,
      usdValue: params.btcUsd,
      assetId: 'native',
      address: info.btc.address,
      crossChain: true,
    });
  }
  if (params.xrpBalanceRaw !== null && info.xrp) {
    options.push({
      swapId: 'xrp:native',
      key: 'xrp:native',
      chain: 'xrp',
      symbol: 'XRP',
      decimals: 6,
      balanceRaw: params.xrpBalanceRaw,
      usdValue: params.xrpUsd,
      assetId: 'native',
      address: info.xrp.address,
      crossChain: true,
    });
  }

  for (const asset of params.tronAssets ?? []) {
    const native = asset.standard === 'native';
    const isUsdt = asset.symbol.toUpperCase() === 'USDT';
    // The cross-chain provider lists TRX (native) and USDT on the `trx` network only.
    if (!native && !isUsdt) continue;
    if (!info.tron) continue;
    options.push({
      swapId: native ? 'tron:native' : 'tron:usdt',
      key: `tron:${asset.id}`,
      chain: 'tron',
      symbol: native ? 'TRX' : 'USDT',
      decimals: asset.decimals,
      balanceRaw: asset.balanceRaw,
      usdValue: asset.usdValue,
      assetId: native ? 'native' : asset.id,
      address: info.tron.address,
      crossChain: true,
    });
  }

  return options;
}

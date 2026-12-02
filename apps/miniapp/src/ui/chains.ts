/**
 * The Mini App's chain registry.
 *
 * TON is registered first and is always the primary/default network (Telegram Wallet
 * guidelines). EVM joins the registry behind `VITE_ENABLE_EVM` (default on in dev/preview) and
 * only for wallets that can derive an EVM key (`bip39-multichain`). A `ton-native-only` phrase
 * has no EVM account, so the adapter stays disabled for it.
 *
 * Screens read metadata from this registry instead of hardcoding symbols/decimals.
 */
import { ChainRegistry, type ChainAdapter, type ChainMetadata } from '@onezerowallet/core';
import { TonChainAdapter, type TonNetwork } from '@onezerowallet/chain-ton';
import { EvmChainAdapter } from '@onezerowallet/chain-evm';
import { SolChainAdapter } from '@onezerowallet/chain-sol';
import { BtcChainAdapter } from '@onezerowallet/chain-btc';
import { XrpChainAdapter } from '@onezerowallet/chain-xrp';

/** EVM is on unless a deployment explicitly disables it. */
export function isEvmEnabled(
  rawValue: string | undefined = import.meta.env.VITE_ENABLE_EVM,
): boolean {
  return rawValue !== 'false';
}

/** Solana is on unless a deployment explicitly disables it. */
export function isSolEnabled(
  rawValue: string | undefined = import.meta.env.VITE_ENABLE_SOL,
): boolean {
  return rawValue !== 'false';
}

/** Bitcoin is on unless a deployment explicitly disables it. */
export function isBtcEnabled(
  rawValue: string | undefined = import.meta.env.VITE_ENABLE_BTC,
): boolean {
  return rawValue !== 'false';
}

/** XRP is on unless a deployment explicitly disables it. */
export function isXrpEnabled(
  rawValue: string | undefined = import.meta.env.VITE_ENABLE_XRP,
): boolean {
  return rawValue !== 'false';
}

export interface ChainRegistryOptions {
  /** Build-time switch (`VITE_ENABLE_EVM`). Defaults to enabled. */
  evmEnabled?: boolean | undefined;
  /** Build-time switch (`VITE_ENABLE_SOL`). Defaults to enabled. */
  solEnabled?: boolean | undefined;
  /** Build-time switch (`VITE_ENABLE_BTC`). Defaults to enabled. */
  btcEnabled?: boolean | undefined;
  /** Build-time switch (`VITE_ENABLE_XRP`). Defaults to enabled. */
  xrpEnabled?: boolean | undefined;
  /** Chains the active account type can derive (from the vault's public info). */
  supportedChains?: readonly string[] | undefined;
}

/** Build the registry for the active network. Disabled chains stay registered but unlisted. */
export function createChainRegistry(
  network: TonNetwork,
  options: ChainRegistryOptions = {},
): ChainRegistry {
  const registry = new ChainRegistry();
  registry.register(new TonChainAdapter({ network }), { enabled: true });

  const evmEnabled = options.evmEnabled ?? isEvmEnabled();
  const supportsEvm = options.supportedChains ? options.supportedChains.includes('evm') : true;
  registry.register(new EvmChainAdapter(), { enabled: evmEnabled && supportsEvm });

  const solEnabled = options.solEnabled ?? isSolEnabled();
  const supportsSol = options.supportedChains ? options.supportedChains.includes('sol') : true;
  registry.register(new SolChainAdapter(), { enabled: solEnabled && supportsSol });

  const supportsBtc = options.supportedChains ? options.supportedChains.includes('btc') : true;
  registry.register(new BtcChainAdapter(), {
    enabled: (options.btcEnabled ?? isBtcEnabled()) && supportsBtc,
  });
  const supportsXrp = options.supportedChains ? options.supportedChains.includes('xrp') : true;
  registry.register(new XrpChainAdapter(), {
    enabled: (options.xrpEnabled ?? isXrpEnabled()) && supportsXrp,
  });
  return registry;
}

/** Metadata for the chains the UI may offer, in registry order. */
export function enabledChainMetadata(registry: ChainRegistry): ChainMetadata[] {
  return registry.listEnabled().map((adapter: ChainAdapter) => adapter.metadata);
}

/** The primary chain adapter (TON today). Null only if the registry is empty. */
export function primaryChain(registry: ChainRegistry): ChainAdapter | null {
  return registry.listEnabled()[0] ?? null;
}

/** True when EVM is registered and enabled for this account. */
export function evmChainEnabled(registry: ChainRegistry): boolean {
  return registry.getEnabled('evm') !== undefined;
}

/** True when Solana is registered and enabled for this account. */
export function solChainEnabled(registry: ChainRegistry): boolean {
  return registry.getEnabled('sol') !== undefined;
}

/** True when Bitcoin is registered and enabled for this account. */
export function btcChainEnabled(registry: ChainRegistry): boolean {
  return registry.getEnabled('btc') !== undefined;
}

/** True when XRP is registered and enabled for this account. */
export function xrpChainEnabled(registry: ChainRegistry): boolean {
  return registry.getEnabled('xrp') !== undefined;
}

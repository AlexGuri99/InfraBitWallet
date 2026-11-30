/**
 * The Mini App's chain registry.
 *
 * PR 3 registers TON as the ONLY enabled adapter; every screen reads chain metadata from here
 * instead of hardcoding TON symbols/decimals. PR 4 registers the EVM adapter without touching the
 * screens. ChainRegistry lives in @onezerowallet/core so the API layer can use the same lookup.
 */
import {
  ChainRegistry,
  type ChainAdapter,
  type ChainId,
  type ChainMetadata,
} from '@onezerowallet/core';
import { TonChainAdapter, type TonNetwork } from '@onezerowallet/chain-ton';

/** Enabled chains, in display order. `evm` joins this list in PR 4. */
export const ENABLED_CHAIN_IDS: readonly ChainId[] = Object.freeze(['ton']);

/** Build the registry for the active network. Disabled chains stay registered but unlisted. */
export function createChainRegistry(network: TonNetwork): ChainRegistry {
  const registry = new ChainRegistry();
  registry.register(new TonChainAdapter({ network }), {
    enabled: ENABLED_CHAIN_IDS.includes('ton'),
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

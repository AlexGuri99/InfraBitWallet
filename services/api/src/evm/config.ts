/**
 * Server-only EVM configuration.
 *
 * RPC URLs and the optional explorer API key never reach the Mini App: the client talks to
 * `/api/evm/*` only, so CSP `connect-src 'self'` is unchanged. Every network has a public
 * default so a preview deployment works without secrets; a deployment can override any of them
 * with `EVM_RPC_<NETWORK>`. Tests inject a fetch implementation, so no network is touched.
 *
 * Explorer activity uses the Etherscan V2 multichain API (`chainid` selects the chain):
 * https://docs.etherscan.io/etherscan-v2 (fetched 2026-12-01). It needs an API key, so without
 * `EVM_EXPLORER_API_KEY` the activity endpoint returns an empty list (fail closed, never a guess).
 */
import { z } from 'zod';
import { EVM_NETWORKS, isEvmNetworkId, type EvmNetworkId } from '@onezerowallet/chain-evm';

export interface EvmServerConfig {
  /** RPC endpoint per network. A network with no URL is reported as unavailable. */
  rpcUrls: Record<EvmNetworkId, string | undefined>;
  enabledNetworks: EvmNetworkId[];
  explorerApiKey?: string | undefined;
  explorerApiBase: string;
  priceApiBase: string;
}

export const DEFAULT_EXPLORER_API_BASE = 'https://api.etherscan.io/v2/api';
export const DEFAULT_PRICE_API_BASE = 'https://coins.llama.fi';

function optionalUrl(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  return z.url().safeParse(value).success ? value : undefined;
}

function optionalSecret(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  return value ? value : undefined;
}

function parseEnabledNetworks(raw: string | undefined): EvmNetworkId[] {
  if (!raw || raw.trim() === '') return [...EVM_NETWORKS.map((network) => network.id)];
  const ids = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry): entry is EvmNetworkId => isEvmNetworkId(entry));
  return ids.length > 0 ? ids : [...EVM_NETWORKS.map((network) => network.id)];
}

/**
 * Build the EVM server config. Invalid URLs are treated as "not configured" for that network
 * (fail closed) rather than crashing the whole API.
 */
export function loadEvmConfig(
  env: Record<string, string | undefined> = process.env,
): EvmServerConfig {
  const rpcUrls = {} as Record<EvmNetworkId, string | undefined>;
  for (const network of EVM_NETWORKS) {
    const override = optionalUrl(env[network.rpcEnvVar]);
    rpcUrls[network.id] = override ?? network.defaultRpcUrl;
  }
  const config: EvmServerConfig = {
    rpcUrls,
    enabledNetworks: parseEnabledNetworks(env['EVM_ENABLED_NETWORKS']),
    explorerApiBase: optionalUrl(env['EVM_EXPLORER_API_BASE']) ?? DEFAULT_EXPLORER_API_BASE,
    priceApiBase: optionalUrl(env['EVM_PRICE_API_BASE']) ?? DEFAULT_PRICE_API_BASE,
  };
  const explorerApiKey = optionalSecret(env['EVM_EXPLORER_API_KEY']);
  if (explorerApiKey) config.explorerApiKey = explorerApiKey;
  return config;
}

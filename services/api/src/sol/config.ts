/**
 * Server-only Solana configuration.
 *
 * The RPC URL never reaches the Mini App: the client calls `/api/sol/*` only. A public Mainnet
 * default keeps preview deployments working; `SOL_RPC_URL` overrides it (recommended: a dedicated
 * provider key). Tests inject a fetch implementation, so no network is touched.
 */
import { z } from 'zod';
import { DEFAULT_PRICE_API_BASE } from '../evm/config.js';

export interface SolServerConfig {
  rpcUrl: string;
  priceApiBase: string;
}

export const DEFAULT_SOL_RPC_URL = 'https://api.mainnet-beta.solana.com';

function optionalUrl(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  return z.url().safeParse(value).success ? value : undefined;
}

export function loadSolConfig(
  env: Record<string, string | undefined> = process.env,
): SolServerConfig {
  return {
    rpcUrl: optionalUrl(env['SOL_RPC_URL']) ?? DEFAULT_SOL_RPC_URL,
    priceApiBase: optionalUrl(env['SOL_PRICE_API_BASE']) ?? DEFAULT_PRICE_API_BASE,
  };
}

/** Server-only XRP Ledger configuration. */
import { z } from 'zod';
import { DEFAULT_PRICE_API_BASE } from '../evm/config.js';

export interface XrpServerConfig {
  rpcUrl: string;
  priceApiBase: string;
}

export const DEFAULT_XRP_RPC_URL = 'https://xrplcluster.com/';

function optionalUrl(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  return z.url().safeParse(value).success ? value : undefined;
}

export function loadXrpConfig(
  env: Record<string, string | undefined> = process.env,
): XrpServerConfig {
  return {
    rpcUrl: optionalUrl(env['XRP_RPC_URL']) ?? DEFAULT_XRP_RPC_URL,
    priceApiBase: optionalUrl(env['XRP_PRICE_API_BASE']) ?? DEFAULT_PRICE_API_BASE,
  };
}

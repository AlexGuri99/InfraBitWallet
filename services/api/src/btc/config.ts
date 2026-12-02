/** Server-only Bitcoin configuration. */
import { z } from 'zod';
import { DEFAULT_PRICE_API_BASE } from '../evm/config.js';

export interface BtcServerConfig {
  apiBase: string;
  priceApiBase: string;
}

export const DEFAULT_BTC_API_BASE = 'https://mempool.space/api';

function optionalUrl(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  return z.url().safeParse(value).success ? value : undefined;
}

export function loadBtcConfig(
  env: Record<string, string | undefined> = process.env,
): BtcServerConfig {
  return {
    apiBase: (optionalUrl(env['BTC_API_BASE']) ?? DEFAULT_BTC_API_BASE).replace(/\/+$/, ''),
    priceApiBase: optionalUrl(env['BTC_PRICE_API_BASE']) ?? DEFAULT_PRICE_API_BASE,
  };
}

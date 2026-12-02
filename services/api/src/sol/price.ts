/**
 * Server-side USD prices for Solana assets via DeFiLlama `coins.llama.fi` (cached 60 s).
 * Failures yield an empty map so a balance read returns `usdValue: null` instead of a guess.
 */
import { cached, TTL } from '../ton/cache.js';
import { fetchJson, type FetchLike } from '../ton/http.js';
import type { SolServerConfig } from './config.js';

export interface SolPriceOptions {
  config: SolServerConfig;
  fetchImpl?: FetchLike | undefined;
  now?: (() => number) | undefined;
  signal?: AbortSignal | undefined;
}

interface PriceResponse {
  coins?: Record<string, { price?: unknown } | undefined>;
}

export async function getSolPrices(
  keys: readonly string[],
  options: SolPriceOptions,
): Promise<Map<string, number>> {
  const unique = [...new Set(keys)].filter((key) => key.length > 0).sort();
  if (unique.length === 0) return new Map();
  const now = options.now ?? Date.now;
  try {
    return await cached(
      `sol:prices:${unique.join(',')}`,
      TTL.priceMs,
      async () => {
        const url = `${options.config.priceApiBase}/prices/current/${unique.join(',')}`;
        const json = await fetchJson<PriceResponse>('defillama', url, {
          fetchImpl: options.fetchImpl,
          signal: options.signal,
        });
        const prices = new Map<string, number>();
        for (const [key, entry] of Object.entries(json.coins ?? {})) {
          const price = entry?.price;
          if (typeof price === 'number' && Number.isFinite(price) && price > 0) {
            prices.set(key, price);
          }
        }
        return prices;
      },
      now,
    );
  } catch {
    return new Map();
  }
}

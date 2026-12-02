/**
 * Shared DeFiLlama price lookup for the non-TON chains (BTC/XRP use this; EVM/Sol keep their
 * chain-scoped wrappers). Cached 60 s; failures return an empty map.
 */
import { cached, TTL } from './ton/cache.js';
import { fetchJson, type FetchLike } from './ton/http.js';

export interface PriceOptions {
  priceApiBase: string;
  fetchImpl?: FetchLike | undefined;
  now?: (() => number) | undefined;
  signal?: AbortSignal | undefined;
}

interface PriceResponse {
  coins?: Record<string, { price?: unknown } | undefined>;
}

export async function getUsdPrices(
  keys: readonly string[],
  options: PriceOptions,
): Promise<Map<string, number>> {
  const unique = [...new Set(keys)].filter((key) => key.length > 0).sort();
  if (unique.length === 0) return new Map();
  const now = options.now ?? Date.now;
  try {
    return await cached(
      `usd:prices:${unique.join(',')}`,
      TTL.priceMs,
      async () => {
        const url = `${options.priceApiBase}/prices/current/${unique.join(',')}`;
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

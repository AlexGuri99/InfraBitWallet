/**
 * Server-side USD price lookup via DeFiLlama `coins.llama.fi` (no API key).
 *
 * Source: https://defillama.com/docs/api (prices endpoint verified 2026-12-01:
 * `GET /prices/current/coingecko:ethereum,ethereum:0xA0b8…eB48` returns
 * `{ coins: { "<key>": { price, symbol, decimals, timestamp } } }`).
 *
 * Results are cached in-process for 60 s. A price failure never fails a balance read: the caller
 * gets `null` USD values instead of a guessed number.
 */
import { cached, TTL } from '../ton/cache.js';
import { fetchJson, type FetchLike } from '../ton/http.js';
import type { EvmServerConfig } from './config.js';

export interface EvmPriceOptions {
  config: EvmServerConfig;
  fetchImpl?: FetchLike | undefined;
  now?: (() => number) | undefined;
  signal?: AbortSignal | undefined;
}

interface PriceResponse {
  coins?: Record<string, { price?: unknown } | undefined>;
}

/** Fetch current USD prices for DeFiLlama coin keys. Unknown keys are simply absent. */
export async function getEvmPrices(
  keys: readonly string[],
  options: EvmPriceOptions,
): Promise<Map<string, number>> {
  const unique = [...new Set(keys)].filter((key) => key.length > 0).sort();
  if (unique.length === 0) return new Map();
  const now = options.now ?? Date.now;
  try {
    return await cached(
      `evm:prices:${unique.join(',')}`,
      TTL.priceMs,
      async () => {
        const url = `${options.config.priceApiBase}/prices/current/${unique.join(',')}`;
        const json = await fetchJson<PriceResponse>('defillama', url, {
          fetchImpl: options.fetchImpl,
          signal: options.signal,
        });
        const coins = json.coins ?? {};
        const prices = new Map<string, number>();
        for (const [key, entry] of Object.entries(coins)) {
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

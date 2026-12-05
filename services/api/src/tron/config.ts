/**
 * TRON (TronGrid) configuration.
 *
 * The RPC base defaults to mainnet TronGrid; `TRON_RPC_URL` overrides it (e.g. the Nile testnet).
 * `TRONGRID_API_KEY` is optional and is only ever sent as the `TRON-PRO-API-KEY` header — never
 * returned, logged or placed in an error message.
 */
import { z } from 'zod';
import { DEFAULT_PRICE_API_BASE } from '../evm/config.js';

export type TronNetwork = 'mainnet' | 'nile';

export interface TronConfig {
  network: TronNetwork;
  /** TronGrid base URL, no trailing slash. */
  baseUrl: string;
  apiKey?: string | undefined;
  /** DeFiLlama-compatible USD price API (TRX + USDT). */
  priceApiBase: string;
}

export const DEFAULT_TRON_RPC_URL = 'https://api.trongrid.io';

/** USDT TRC-20 (Tether on TRON) — a reviewed constant, not provider data. */
export const TRON_USDT_CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';

export const TRON_NATIVE_DECIMALS = 6;
export const TRON_USDT_DECIMALS = 6;

const TRON_ADDRESS = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;

export interface TronConfigResult {
  ok: true;
  config: TronConfig;
}

export type TronConfigError = { ok: false; error: 'INVALID_TRON_ENV' };

/**
 * Build the TRON config. Fails closed: the base URL must be an https URL (a plain-http RPC would
 * expose signed transactions to a MITM), and the address constants are validated at startup.
 */
export function loadTronConfig(
  env: Record<string, string | undefined> = process.env,
): TronConfigResult | TronConfigError {
  const rawUrl = env['TRON_RPC_URL']?.trim() || DEFAULT_TRON_RPC_URL;
  if (!z.url().safeParse(rawUrl).success || !rawUrl.startsWith('https://')) {
    return { ok: false, error: 'INVALID_TRON_ENV' };
  }
  if (!TRON_ADDRESS.test(TRON_USDT_CONTRACT)) return { ok: false, error: 'INVALID_TRON_ENV' };
  const network: TronNetwork = rawUrl.includes('nile') ? 'nile' : 'mainnet';
  const apiKey = env['TRONGRID_API_KEY']?.trim();
  const rawPrice = env['TRON_PRICE_API_BASE']?.trim() || DEFAULT_PRICE_API_BASE;
  if (!z.url().safeParse(rawPrice).success || !rawPrice.startsWith('https://')) {
    return { ok: false, error: 'INVALID_TRON_ENV' };
  }
  const config: TronConfig = {
    network,
    baseUrl: rawUrl.replace(/\/+$/, ''),
    priceApiBase: rawPrice.replace(/\/+$/, ''),
  };
  if (apiKey) config.apiKey = apiKey;
  return { ok: true, config };
}

/** Headers for TronGrid calls. The key travels only in this header. */
export function tronHeaders(config: TronConfig): Record<string, string> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (config.apiKey) headers['TRON-PRO-API-KEY'] = config.apiKey;
  return headers;
}

export function isTronAddress(value: unknown): value is string {
  return typeof value === 'string' && TRON_ADDRESS.test(value);
}

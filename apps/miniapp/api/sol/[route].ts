/**
 * Solana API — one Vercel function for every `/api/sol/*` endpoint (12/12 Hobby budget).
 *
 *   GET  /api/sol/portfolio?address=<base58>
 *   GET  /api/sol/activity?address=<base58>&limit=20
 *   POST /api/sol/estimate-fee  { from, to, assetId, amountRaw }
 *   POST /api/sol/broadcast     { rawTransaction }   (base64 wire transaction)
 *
 * Same guard, rate limits, `private, no-store` responses and kill switch as TON/EVM. All RPC
 * access is server-side; CSP `connect-src` stays 'self'.
 */
import {
  broadcastSolTransaction,
  estimateSolFee,
  getSolActivity,
  getSolPortfolio,
  guardTonRequest,
  loadServerConfig,
  loadSolConfig,
  ProviderError,
  readLimit,
} from '@onezerowallet/api';
import { isValidAddress } from '@onezerowallet/chain-sol';

interface ApiRequest {
  headers?: Record<string, string | string[] | undefined> | undefined;
  method?: string | undefined;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface ApiResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

const ESTIMATE_ERROR_CODES = new Set([
  'INVALID_SOLANA_ADDRESS',
  'INVALID_AMOUNT',
  'TOKEN_NOT_ALLOWLISTED',
]);
const BROADCAST_ERROR_CODES = new Set(['INVALID_TRANSACTION']);

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function send(res: ApiResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'private, no-store');
  res.end(JSON.stringify(body));
}

function readBody(body: unknown, maxLength: number): Record<string, unknown> | null {
  if (typeof body === 'object' && body !== null) return body as Record<string, unknown>;
  if (typeof body === 'string' && body.length <= maxLength) {
    try {
      const parsed: unknown = JSON.parse(body);
      return typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return null;
}

/** GET /api/sol/portfolio */
export async function portfolioHandler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== undefined && req.method !== 'GET') {
    send(res, 405, { error: 'method_not_allowed' });
    return;
  }
  const loaded = loadServerConfig(process.env);
  if (!loaded.ok) {
    send(res, 500, { error: 'server_misconfigured' });
    return;
  }
  if (!guardTonRequest(req, res, loaded.config, 'read').ok) return;
  const address = first(req.query?.['address']) ?? '';
  if (!isValidAddress(address)) {
    send(res, 400, { error: 'invalid_address' });
    return;
  }
  try {
    const portfolio = await getSolPortfolio(address, { config: loadSolConfig(process.env) });
    send(res, 200, portfolio);
  } catch (error) {
    if (error instanceof ProviderError) {
      send(res, 502, { error: 'upstream_unavailable' });
      return;
    }
    send(res, 500, { error: 'internal_error' });
  }
}

/** GET /api/sol/activity */
export async function activityHandler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== undefined && req.method !== 'GET') {
    send(res, 405, { error: 'method_not_allowed' });
    return;
  }
  const loaded = loadServerConfig(process.env);
  if (!loaded.ok) {
    send(res, 500, { error: 'server_misconfigured' });
    return;
  }
  if (!guardTonRequest(req, res, loaded.config, 'read').ok) return;
  const address = first(req.query?.['address']) ?? '';
  if (!isValidAddress(address)) {
    send(res, 400, { error: 'invalid_address' });
    return;
  }
  const limit = readLimit(first(req.query?.['limit']), 20, 50);
  try {
    const items = await getSolActivity(address, limit, { config: loadSolConfig(process.env) });
    send(res, 200, { items });
  } catch (error) {
    if (error instanceof ProviderError) {
      send(res, 502, { error: 'upstream_unavailable' });
      return;
    }
    send(res, 500, { error: 'internal_error' });
  }
}

/** POST /api/sol/estimate-fee */
export async function estimateFeeHandler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== undefined && req.method !== 'POST') {
    send(res, 405, { error: 'method_not_allowed' });
    return;
  }
  const loaded = loadServerConfig(process.env);
  if (!loaded.ok) {
    send(res, 500, { error: 'server_misconfigured' });
    return;
  }
  if (!guardTonRequest(req, res, loaded.config, 'read').ok) return;
  const body = readBody(req.body, 20_000);
  const from = body?.['from'];
  const to = body?.['to'];
  const assetId = body?.['assetId'];
  const amountRaw = body?.['amountRaw'];
  if (
    typeof from !== 'string' ||
    typeof to !== 'string' ||
    typeof assetId !== 'string' ||
    typeof amountRaw !== 'string' ||
    !/^\d+$/.test(amountRaw)
  ) {
    send(res, 400, { error: 'invalid_request' });
    return;
  }
  try {
    const estimate = await estimateSolFee(
      { from, to, assetId, amountRaw },
      { config: loadSolConfig(process.env) },
    );
    send(res, 200, estimate);
  } catch (error) {
    if (error instanceof ProviderError) {
      send(res, 502, { error: 'upstream_unavailable' });
      return;
    }
    const code = error instanceof Error ? error.message : '';
    if (ESTIMATE_ERROR_CODES.has(code)) {
      send(res, 400, { error: 'invalid_request' });
      return;
    }
    send(res, 500, { error: 'internal_error' });
  }
}

/** POST /api/sol/broadcast */
export async function broadcastHandler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== undefined && req.method !== 'POST') {
    send(res, 405, { error: 'method_not_allowed' });
    return;
  }
  const loaded = loadServerConfig(process.env);
  if (!loaded.ok) {
    send(res, 500, { error: 'server_misconfigured' });
    return;
  }
  if (!guardTonRequest(req, res, loaded.config, 'heavy').ok) return;
  if (loaded.config.signingDisabled) {
    send(res, 503, { error: 'signing_disabled' });
    return;
  }
  const body = readBody(req.body, 200_000);
  const rawTransaction = body?.['rawTransaction'];
  if (typeof rawTransaction !== 'string') {
    send(res, 400, { error: 'invalid_request' });
    return;
  }
  try {
    const result = await broadcastSolTransaction(rawTransaction, {
      config: loadSolConfig(process.env),
    });
    send(res, 200, result);
  } catch (error) {
    if (error instanceof ProviderError) {
      send(res, 502, { error: 'upstream_unavailable' });
      return;
    }
    const code = error instanceof Error ? error.message : '';
    if (BROADCAST_ERROR_CODES.has(code)) {
      send(res, 400, { error: 'invalid_transaction' });
      return;
    }
    send(res, 500, { error: 'internal_error' });
  }
}

const ROUTES: Record<string, (req: ApiRequest, res: ApiResponse) => Promise<void>> = {
  portfolio: portfolioHandler,
  activity: activityHandler,
  'estimate-fee': estimateFeeHandler,
  broadcast: broadcastHandler,
};

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const route = first(req.query?.['route']);
  const selected = route ? ROUTES[route] : undefined;
  if (!selected) {
    send(res, 404, { error: 'not_found' });
    return;
  }
  await selected(req, res);
}

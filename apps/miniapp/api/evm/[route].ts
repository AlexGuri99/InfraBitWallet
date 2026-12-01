/**
 * EVM API — one Vercel function for every `/api/evm/*` endpoint.
 *
 * The Hobby plan allows 12 serverless functions per deployment. TON already uses 10, so the four
 * EVM endpoints share this dynamic route instead of consuming four slots:
 *
 *   GET  /api/evm/portfolio?address=0x…[&networks=ethereum,base]
 *   GET  /api/evm/activity?address=0x…&limit=20
 *   POST /api/evm/estimate-fee  { network, from, to, assetId, amountRaw }
 *   POST /api/evm/broadcast     { network, rawTransaction }
 *
 * Behaviour is unchanged: same methods, Telegram guard, rate limits, `private, no-store`
 * responses, kill switch and error codes. RPC URLs/keys stay server-side, so CSP `connect-src`
 * remains 'self'.
 */
import {
  broadcastEvmTransaction,
  estimateEvmFee,
  getEvmActivity,
  getEvmPortfolio,
  guardTonRequest,
  loadEvmConfig,
  loadServerConfig,
  ProviderError,
  readLimit,
} from '@onezerowallet/api';
import { isEvmNetworkId, normalizeAddress, type EvmNetworkId } from '@onezerowallet/chain-evm';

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
  'INVALID_EVM_NETWORK',
  'INVALID_EVM_ADDRESS',
  'INVALID_AMOUNT',
  'TOKEN_NOT_ALLOWLISTED',
  'INVALID_GAS_LIMIT',
  'INVALID_MAX_FEE',
]);

const BROADCAST_ERROR_CODES = new Set([
  'INVALID_RAW_TRANSACTION',
  'UNSUPPORTED_TRANSACTION_TYPE',
  'WRONG_CHAIN_ID',
]);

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

function readNetworks(raw: string | undefined): EvmNetworkId[] | null {
  if (!raw) return null;
  const ids = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry): entry is EvmNetworkId => isEvmNetworkId(entry));
  return ids.length > 0 ? ids : null;
}

/** GET /api/evm/portfolio */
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
  const address = normalizeAddress(first(req.query?.['address']) ?? '');
  if (!address) {
    send(res, 400, { error: 'invalid_address' });
    return;
  }
  const requested = first(req.query?.['networks']);
  const networks = readNetworks(requested);
  if (requested !== undefined && networks === null) {
    send(res, 400, { error: 'invalid_network' });
    return;
  }
  try {
    const portfolio = await getEvmPortfolio(address, {
      config: loadEvmConfig(process.env),
      ...(networks ? { networks } : {}),
    });
    send(res, 200, portfolio);
  } catch (error) {
    if (error instanceof ProviderError) {
      send(res, 502, { error: 'upstream_unavailable' });
      return;
    }
    send(res, 500, { error: 'internal_error' });
  }
}

/** GET /api/evm/activity */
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
  const address = normalizeAddress(first(req.query?.['address']) ?? '');
  if (!address) {
    send(res, 400, { error: 'invalid_address' });
    return;
  }
  const limit = readLimit(first(req.query?.['limit']), 20, 50);
  try {
    const items = await getEvmActivity(address, limit, {
      config: loadEvmConfig(process.env),
    });
    send(res, 200, { items });
  } catch (error) {
    if (error instanceof ProviderError) {
      send(res, 502, { error: 'upstream_unavailable' });
      return;
    }
    send(res, 500, { error: 'internal_error' });
  }
}

/** POST /api/evm/estimate-fee */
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
  const network = body?.['network'];
  const from = typeof body?.['from'] === 'string' ? normalizeAddress(body['from']) : null;
  const to = typeof body?.['to'] === 'string' ? normalizeAddress(body['to']) : null;
  const assetId = body?.['assetId'];
  const amountRaw = body?.['amountRaw'];
  if (
    !isEvmNetworkId(network) ||
    !from ||
    !to ||
    typeof assetId !== 'string' ||
    typeof amountRaw !== 'string' ||
    !/^\d+$/.test(amountRaw)
  ) {
    send(res, 400, { error: 'invalid_request' });
    return;
  }
  try {
    const estimate = await estimateEvmFee(
      { network, from, to, assetId, amountRaw },
      { config: loadEvmConfig(process.env) },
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

/** POST /api/evm/broadcast */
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
  // Kill switch: enforced server-side so a stale client cannot broadcast during an incident.
  if (loaded.config.signingDisabled) {
    send(res, 503, { error: 'signing_disabled' });
    return;
  }
  const body = readBody(req.body, 200_000);
  const network = body?.['network'];
  const rawTransaction = body?.['rawTransaction'];
  if (!isEvmNetworkId(network) || typeof rawTransaction !== 'string') {
    send(res, 400, { error: 'invalid_request' });
    return;
  }
  try {
    const result = await broadcastEvmTransaction(rawTransaction, network, {
      config: loadEvmConfig(process.env),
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

/** Dispatches `/api/evm/<route>` to the matching handler. Unknown routes are a clean 404. */
export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const route = first(req.query?.['route']);
  const selected = route ? ROUTES[route] : undefined;
  if (!selected) {
    send(res, 404, { error: 'not_found' });
    return;
  }
  await selected(req, res);
}

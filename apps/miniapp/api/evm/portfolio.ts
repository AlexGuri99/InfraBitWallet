/**
 * GET /api/evm/portfolio?address=0x…[&networks=ethereum,base]
 *
 * Same-origin serverless proxy. RPC URLs and any explorer key stay server-side; the Mini App
 * only talks to `/api/*`, so CSP `connect-src` stays 'self'. Responses are private and never
 * cached at the edge.
 */
import {
  getEvmPortfolio,
  guardTonRequest,
  loadEvmConfig,
  loadServerConfig,
  ProviderError,
} from '@onezerowallet/api';
import { isEvmNetworkId, normalizeAddress, type EvmNetworkId } from '@onezerowallet/chain-evm';

interface ApiRequest {
  headers?: Record<string, string | string[] | undefined> | undefined;
  method?: string | undefined;
  query?: Record<string, string | string[] | undefined>;
}

interface ApiResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function send(res: ApiResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'private, no-store');
  res.end(JSON.stringify(body));
}

function readNetworks(raw: string | undefined): EvmNetworkId[] | null {
  if (!raw) return null;
  const ids = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry): entry is EvmNetworkId => isEvmNetworkId(entry));
  return ids.length > 0 ? ids : null;
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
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

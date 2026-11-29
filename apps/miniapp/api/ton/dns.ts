/**
 * GET /api/ton/dns?domain=name.ton&network=mainnet
 *
 * Same-origin `.ton` resolution proxy (TonAPI primary, TON Center fallback). Authenticated and
 * never cached: a domain can be re-pointed by its owner at any time.
 */
import {
  guardTonRequest,
  loadServerConfig,
  readTonNetwork,
  resolveTonDns,
} from '@onezerowallet/api';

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
  const network = readTonNetwork(first(req.query?.['network']) ?? loaded.config.network);
  if (!network || network !== loaded.config.network) {
    send(res, 400, { error: 'invalid_network' });
    return;
  }
  const domain = first(req.query?.['domain']);
  const result = await resolveTonDns(domain, loaded.config);
  if (!result.ok) {
    send(res, result.error === 'invalid_domain' ? 400 : result.error === 'not_found' ? 404 : 502, {
      error: result.error,
    });
    return;
  }
  send(res, 200, { domain: domain?.trim().toLowerCase(), address: result.address });
}

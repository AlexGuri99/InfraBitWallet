/**
 * GET /api/evm/activity?address=0x…&limit=20
 *
 * Recent native and allowlisted ERC-20 transfers, normalized into `EvmActivityItem[]`. Requires
 * `EVM_EXPLORER_API_KEY`; without it the response is an empty list (fail closed, never invented).
 */
import {
  getEvmActivity,
  guardTonRequest,
  loadEvmConfig,
  loadServerConfig,
  ProviderError,
  readLimit,
} from '@onezerowallet/api';
import { normalizeAddress } from '@onezerowallet/chain-evm';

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

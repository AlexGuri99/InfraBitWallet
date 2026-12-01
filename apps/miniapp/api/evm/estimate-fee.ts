/**
 * POST /api/evm/estimate-fee  { network, from, to, assetId, amountRaw }
 *
 * Returns the pending nonce, buffered gas limit, EIP-1559 fee caps and the worst-case network fee
 * in native units plus USD. The client builds and signs exactly these values.
 */
import {
  estimateEvmFee,
  guardTonRequest,
  loadEvmConfig,
  loadServerConfig,
  ProviderError,
} from '@onezerowallet/api';
import { isEvmNetworkId, normalizeAddress } from '@onezerowallet/chain-evm';

interface ApiRequest {
  headers?: Record<string, string | string[] | undefined> | undefined;
  method?: string | undefined;
  body?: unknown;
}

interface ApiResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

const BAD_REQUEST_CODES = new Set([
  'INVALID_EVM_NETWORK',
  'INVALID_EVM_ADDRESS',
  'INVALID_AMOUNT',
  'TOKEN_NOT_ALLOWLISTED',
  'INVALID_GAS_LIMIT',
  'INVALID_MAX_FEE',
]);

function send(res: ApiResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'private, no-store');
  res.end(JSON.stringify(body));
}

function readBody(body: unknown): Record<string, unknown> | null {
  if (typeof body === 'object' && body !== null) return body as Record<string, unknown>;
  if (typeof body === 'string' && body.length <= 20_000) {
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

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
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
  const body = readBody(req.body);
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
    if (BAD_REQUEST_CODES.has(code)) {
      send(res, 400, { error: 'invalid_request' });
      return;
    }
    send(res, 500, { error: 'internal_error' });
  }
}

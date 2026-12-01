/**
 * POST /api/evm/broadcast  { network, rawTransaction }
 *
 * Broadcasts a client-signed EIP-1559 raw transaction. The service cannot sign anything; it
 * parses the payload, refuses a chain-id mismatch and forwards it to `eth_sendRawTransaction`.
 * The operator kill switch (`SIGNING_DISABLED`) blocks broadcast exactly like TON.
 */
import {
  broadcastEvmTransaction,
  guardTonRequest,
  loadEvmConfig,
  loadServerConfig,
  ProviderError,
} from '@onezerowallet/api';
import { isEvmNetworkId } from '@onezerowallet/chain-evm';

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
  'INVALID_RAW_TRANSACTION',
  'UNSUPPORTED_TRANSACTION_TYPE',
  'WRONG_CHAIN_ID',
]);

function send(res: ApiResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'private, no-store');
  res.end(JSON.stringify(body));
}

function readBody(body: unknown): Record<string, unknown> | null {
  if (typeof body === 'object' && body !== null) return body as Record<string, unknown>;
  if (typeof body === 'string' && body.length <= 200_000) {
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
  if (!guardTonRequest(req, res, loaded.config, 'heavy').ok) return;
  // Kill switch: enforced server-side so a stale client cannot broadcast during an incident.
  if (loaded.config.signingDisabled) {
    send(res, 503, { error: 'signing_disabled' });
    return;
  }
  const body = readBody(req.body);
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
    if (BAD_REQUEST_CODES.has(code)) {
      send(res, 400, { error: 'invalid_transaction' });
      return;
    }
    send(res, 500, { error: 'internal_error' });
  }
}

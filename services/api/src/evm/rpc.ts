/**
 * Minimal JSON-RPC client for EVM nodes.
 *
 * Uses one HTTP POST per batch (JSON-RPC 2.0 array) so a portfolio read costs one request per
 * network instead of one per token. Per-call errors are returned to the caller (so an unsupported
 * method can fall back); transport failures raise ProviderError('evm') with no upstream body.
 */
import { ProviderError, type FetchLike } from '../ton/http.js';
import { DEFAULT_TIMEOUT_MS } from '../ton/http.js';

export interface RpcCall {
  method: string;
  params: unknown[];
}

export interface RpcError {
  code: number;
  message: string;
}

export interface RpcResult {
  id: number;
  result?: unknown;
  error?: RpcError | undefined;
}

export interface RpcOptions {
  fetchImpl?: FetchLike | undefined;
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function asError(value: unknown): RpcError | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  const code = typeof record['code'] === 'number' ? record['code'] : -32000;
  const message = typeof record['message'] === 'string' ? record['message'] : 'rpc_error';
  return { code, message };
}

/**
 * POST a JSON-RPC batch. Results are returned in request order; a call that failed carries
 * `error` and no `result`.
 */
export async function rpcBatch(
  url: string,
  calls: readonly RpcCall[],
  options: RpcOptions = {},
): Promise<RpcResult[]> {
  if (calls.length === 0) return [];
  const doFetch: FetchLike = options.fetchImpl ?? (fetch as unknown as FetchLike);
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const onAbort = (): void => {
    controller.abort();
  };
  options.signal?.addEventListener('abort', onAbort);
  try {
    const body = JSON.stringify(
      calls.map((call, index) => ({
        jsonrpc: '2.0',
        id: index,
        method: call.method,
        params: call.params,
      })),
    );
    const response = await doFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      signal: controller.signal,
    });
    if (!response.ok) throw new ProviderError('evm', response.status);
    const json: unknown = await response.json();
    if (!isUnknownArray(json)) throw new ProviderError('evm');
    const byId = new Map<number, RpcResult>();
    for (const entry of json) {
      const record = isRecord(entry) ? entry : {};
      const id = typeof record['id'] === 'number' ? record['id'] : -1;
      if (id < 0 || id >= calls.length) continue;
      const error = asError(record['error']);
      byId.set(id, {
        id,
        ...(error ? { error } : {}),
        ...(record['result'] !== undefined ? { result: record['result'] } : {}),
      });
    }
    return calls.map(
      (_call, index) =>
        byId.get(index) ?? { id: index, error: { code: -32603, message: 'missing' } },
    );
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError('evm');
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

/** Single call; throws when the node returns an error or no result. */
export async function rpcCall<T>(
  url: string,
  method: string,
  params: unknown[],
  options: RpcOptions = {},
): Promise<T> {
  const [entry] = await rpcBatch(url, [{ method, params }], options);
  if (!entry || entry.error || entry.result === undefined) throw new ProviderError('evm');
  return entry.result as T;
}

export function isHexString(value: unknown): value is string {
  return typeof value === 'string' && /^0x[0-9a-fA-F]*$/.test(value);
}

export function hexToBigInt(value: unknown): bigint {
  if (!isHexString(value)) throw new ProviderError('evm');
  return BigInt(value);
}

export function hexToNumber(value: unknown): number {
  const parsed = hexToBigInt(value);
  if (parsed > BigInt(Number.MAX_SAFE_INTEGER)) throw new ProviderError('evm');
  return Number(parsed);
}

/**
 * Minimal Solana JSON-RPC client. One POST per call or batch; per-call errors are returned so a
 * caller can decide whether to fall back. Transport failures raise ProviderError('sol') with no
 * upstream body.
 */
import { DEFAULT_TIMEOUT_MS, ProviderError, type FetchLike } from '../ton/http.js';

export interface SolRpcResult {
  id: number;
  result?: unknown;
  error?: { code: number; message: string } | undefined;
}

export interface SolRpcOptions {
  fetchImpl?: FetchLike | undefined;
  signal?: AbortSignal | undefined;
}

interface RawResponse {
  id?: unknown;
  result?: unknown;
  error?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function asError(value: unknown): { code: number; message: string } | undefined {
  if (!isRecord(value)) return undefined;
  const code = typeof value['code'] === 'number' ? value['code'] : -32000;
  const message = typeof value['message'] === 'string' ? value['message'] : 'rpc_error';
  return { code, message };
}

async function post(url: string, body: unknown, options: SolRpcOptions): Promise<unknown> {
  const doFetch: FetchLike = options.fetchImpl ?? (fetch as unknown as FetchLike);
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, DEFAULT_TIMEOUT_MS);
  const onAbort = (): void => {
    controller.abort();
  };
  options.signal?.addEventListener('abort', onAbort);
  try {
    const response = await doFetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) throw new ProviderError('sol', response.status);
    return await response.json();
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError('sol');
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

export async function solRpcCall<T>(
  url: string,
  method: string,
  params: unknown[],
  options: SolRpcOptions = {},
): Promise<T> {
  const json = await post(url, { jsonrpc: '2.0', id: 1, method, params }, options);
  if (!isRecord(json)) throw new ProviderError('sol');
  const record = json as RawResponse;
  if (record.error !== undefined || record.result === undefined) throw new ProviderError('sol');
  return record.result as T;
}

/** Batch helper for independent reads; results are returned in request order. */
export async function solRpcBatch(
  url: string,
  calls: ReadonlyArray<{ method: string; params: unknown[] }>,
  options: SolRpcOptions = {},
): Promise<SolRpcResult[]> {
  if (calls.length === 0) return [];
  const json = await post(
    url,
    calls.map((call, index) => ({
      jsonrpc: '2.0',
      id: index,
      method: call.method,
      params: call.params,
    })),
    options,
  );
  if (!isUnknownArray(json)) throw new ProviderError('sol');
  const byId = new Map<number, SolRpcResult>();
  for (const entry of json) {
    if (!isRecord(entry)) continue;
    const id = typeof entry['id'] === 'number' ? entry['id'] : -1;
    if (id < 0 || id >= calls.length) continue;
    const error = asError(entry['error']);
    byId.set(id, {
      id,
      ...(error ? { error } : {}),
      ...(entry['result'] !== undefined ? { result: entry['result'] } : {}),
    });
  }
  return calls.map(
    (_call, index) => byId.get(index) ?? { id: index, error: { code: -32603, message: 'missing' } },
  );
}

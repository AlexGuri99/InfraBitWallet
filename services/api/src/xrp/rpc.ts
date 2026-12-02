/** Minimal XRP Ledger JSON-RPC client. */
import { DEFAULT_TIMEOUT_MS, ProviderError, type FetchLike } from '../ton/http.js';

export interface XrpRpcOptions {
  fetchImpl?: FetchLike | undefined;
  signal?: AbortSignal | undefined;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

/**
 * Calls one JSON-RPC method and returns its `result` object. XRPL reports some "errors" as a
 * normal result with an `error` string (e.g. `actNotFound`); those are returned to the caller,
 * which decides how to interpret them.
 */
export async function xrpRpc<T>(
  url: string,
  method: string,
  params: Record<string, unknown>,
  options: XrpRpcOptions = {},
): Promise<T> {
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
      body: JSON.stringify({ method, params: [params] }),
      signal: controller.signal,
    });
    if (!response.ok) throw new ProviderError('xrp', response.status);
    const json: unknown = await response.json();
    const envelope = record(json);
    if (!envelope || envelope['error'] !== undefined) throw new ProviderError('xrp');
    const result = record(envelope['result']);
    if (!result) throw new ProviderError('xrp');
    return result as T;
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError('xrp');
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

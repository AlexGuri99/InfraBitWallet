/**
 * Small JSON fetch helper with an abort timeout. Provider errors never carry headers or keys, so
 * nothing sensitive can leak through an error message or stack trace. Upstream response bodies are
 * attached ONLY when a caller explicitly opts in with `readErrorBody` (the swap adapter needs the
 * provider's structured rejection payload); such bodies are provider data, never credentials.
 */
export type ProviderName =
  | 'toncenter'
  | 'tonapi'
  | 'stonfi'
  | 'evm'
  | 'evm-explorer'
  | 'defillama'
  | 'sol'
  | 'xrp'
  | 'btc'
  | 'swap';

export class ProviderError extends Error {
  readonly provider: ProviderName;
  readonly status: number | null;
  /** Parsed upstream error body, only populated when `readErrorBody` was requested. */
  readonly body: unknown;

  constructor(provider: ProviderName, status: number | null = null, body?: unknown) {
    super('UPSTREAM_UNAVAILABLE');
    this.name = 'ProviderError';
    this.provider = provider;
    this.status = status;
    this.body = body;
  }
}

export type FetchLike = (
  input: string,
  init?: {
    method?: string | undefined;
    headers?: Record<string, string> | undefined;
    body?: string | undefined;
    signal?: AbortSignal | undefined;
  },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export const DEFAULT_TIMEOUT_MS = 8_000;

export async function fetchJson<T>(
  provider: ProviderName,
  url: string,
  options: {
    method?: 'GET' | 'POST' | undefined;
    headers?: Record<string, string> | undefined;
    body?: string | undefined;
    timeoutMs?: number | undefined;
    fetchImpl?: FetchLike | undefined;
    signal?: AbortSignal | undefined;
    /** Attach the parsed error JSON body to ProviderError so callers can classify it. */
    readErrorBody?: boolean | undefined;
  } = {},
): Promise<T> {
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
    const init: NonNullable<Parameters<FetchLike>[1]> = {
      headers: options.headers,
      signal: controller.signal,
    };
    if (options.method !== undefined) init.method = options.method;
    if (options.body !== undefined) init.body = options.body;
    const response = await doFetch(url, init);
    if (!response.ok) {
      let body: unknown;
      // Opted-in callers get the error body for ANY failure status: some providers (STON.fi)
      // report a liquidity/minimum rejection with a 5xx, and only the body tells them apart.
      if (options.readErrorBody === true) {
        try {
          body = await response.json();
        } catch {
          body = undefined;
        }
      }
      throw new ProviderError(provider, response.status, body);
    }
    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError(provider);
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

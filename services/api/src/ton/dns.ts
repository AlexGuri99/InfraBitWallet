/**
 * `.ton` DNS resolution (server-side; the Mini App never calls a provider directly).
 *
 * - Primary: TonAPI `GET /v2/dns/{domain}/resolve` (Bearer key when configured).
 * - Fallback: TON Center `POST /api/v2/dnsResolve` with `{ "domain": "..." }`.
 *
 * Only wallet records resolve to an address; site records are not sendable. The domain is
 * strictly validated (lowercase ASCII labels ending in `.ton`) before it reaches a provider.
 */
import { providerBaseUrl, type ServerConfig } from '../config.js';
import { ProviderError, fetchJson, type FetchLike } from './http.js';
import { normalizeTonAddress } from './validation.js';

export type DnsFailure = 'invalid_domain' | 'not_found' | 'unavailable';
export type DnsResult = { ok: true; address: string } | { ok: false; error: DnsFailure };

const DOMAIN_PATTERN = /^(?=.{5,128}$)(?:[a-z0-9-]{1,63}\.)+ton$/;

/** Lowercased, validated `.ton` domain, or null. */
export function normalizeTonDnsDomain(input: string | undefined): string | null {
  if (typeof input !== 'string') return null;
  const domain = input.trim().toLowerCase();
  return DOMAIN_PATTERN.test(domain) ? domain : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

/** Pull `wallet.address` out of either provider's envelope, or null for non-wallet records. */
function walletAddress(json: unknown): string | null {
  const root = record(json);
  if (!root) return null;
  for (const candidate of [root, record(root['result']), record(root['wallet'])]) {
    const wallet = candidate ? record(candidate['wallet']) : null;
    const address = wallet?.['address'];
    if (typeof address === 'string') {
      const normalized = normalizeTonAddress(address);
      if (normalized) return normalized;
    }
  }
  return null;
}

export async function resolveTonDns(
  domainInput: string | undefined,
  config: ServerConfig,
  fetchImpl?: FetchLike,
): Promise<DnsResult> {
  const domain = normalizeTonDnsDomain(domainInput);
  if (!domain) return { ok: false, error: 'invalid_domain' };

  const tonApiBase = providerBaseUrl({ ...config, provider: 'tonapi' }).replace(/\/+$/, '');
  try {
    const json = await fetchJson<unknown>('tonapi', `${tonApiBase}/v2/dns/${domain}/resolve`, {
      headers: config.tonapiApiKey ? { Authorization: `Bearer ${config.tonapiApiKey}` } : {},
      ...(fetchImpl ? { fetchImpl } : {}),
    });
    const address = walletAddress(json);
    if (address) return { ok: true, address };
  } catch {
    // Fall through to TON Center below.
  }

  const tonCenterBase = providerBaseUrl(config).replace(/\/+$/, '');
  try {
    const json = await fetchJson<unknown>('toncenter', `${tonCenterBase}/api/v2/dnsResolve`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(config.toncenterApiKey ? { 'X-API-Key': config.toncenterApiKey } : {}),
      },
      body: JSON.stringify({ domain }),
      ...(fetchImpl ? { fetchImpl } : {}),
    });
    const address = walletAddress(json);
    if (address) return { ok: true, address };
    return { ok: false, error: 'not_found' };
  } catch (error) {
    if (error instanceof ProviderError) {
      // A 404 from TON Center is a clean "no such wallet record".
      return { ok: false, error: error.status === 404 ? 'not_found' : 'unavailable' };
    }
    return { ok: false, error: 'unavailable' };
  }
}

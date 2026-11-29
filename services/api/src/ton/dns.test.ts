/** `.ton` DNS resolution: TonAPI primary, TON Center fallback, strict validation. */
import { describe, expect, it } from 'vitest';
import { normalizeTonDnsDomain, resolveTonDns } from './dns.js';
import type { FetchLike } from './http.js';
import type { ServerConfig } from '../config.js';

const ADDRESS = '0:debd442a01d7562dfa3f37c44d9d420e39aa2ef4f9f7a402ed1e3b9c0e389287';

const CONFIG: ServerConfig = {
  provider: 'toncenter',
  network: 'mainnet',
  requireTelegramAuth: false,
  signingDisabled: false,
  tonapiApiKey: 'test-key',
  toncenterApiKey: 'test-key',
};

function mock(handler: (url: string) => { ok: boolean; status: number; body: unknown }): {
  fetchImpl: FetchLike;
  urls: string[];
} {
  const urls: string[] = [];
  const fetchImpl: FetchLike = (url) => {
    urls.push(url);
    const res = handler(url);
    return Promise.resolve({
      ok: res.ok,
      status: res.status,
      json: () => Promise.resolve(res.body),
    });
  };
  return { fetchImpl, urls };
}

describe('normalizeTonDnsDomain', () => {
  it('accepts and lowercases .ton names, rejects everything else', () => {
    expect(normalizeTonDnsDomain('Alice.TON')).toBe('alice.ton');
    expect(normalizeTonDnsDomain('sub.alice.ton')).toBe('sub.alice.ton');
    for (const bad of ['alice', 'alice.com', '.ton', 'a b.ton', 'x'.repeat(130) + '.ton']) {
      expect(normalizeTonDnsDomain(bad)).toBeNull();
    }
  });
});

describe('resolveTonDns', () => {
  it('resolves through TonAPI and returns the raw address', async () => {
    const { fetchImpl, urls } = mock(() => ({
      ok: true,
      status: 200,
      body: { wallet: { address: ADDRESS, is_wallet: true } },
    }));
    await expect(resolveTonDns('alice.ton', CONFIG, fetchImpl)).resolves.toEqual({
      ok: true,
      address: ADDRESS,
    });
    expect(urls[0]).toContain('/v2/dns/alice.ton/resolve');
  });

  it('falls back to TON Center dnsResolve when TonAPI fails', async () => {
    const { fetchImpl, urls } = mock((url) =>
      url.includes('/v2/dns/')
        ? { ok: false, status: 500, body: {} }
        : { ok: true, status: 200, body: { result: { wallet: { address: ADDRESS } } } },
    );
    await expect(resolveTonDns('alice.ton', CONFIG, fetchImpl)).resolves.toEqual({
      ok: true,
      address: ADDRESS,
    });
    expect(urls[1]).toContain('/api/v2/dnsResolve');
  });

  it('reports not_found for site records and 404s, and rejects bad domains', async () => {
    const site = mock(() => ({
      ok: true,
      status: 200,
      body: { site: { adnl_address: 'x' } },
    }));
    await expect(resolveTonDns('alice.ton', CONFIG, site.fetchImpl)).resolves.toEqual({
      ok: false,
      error: 'not_found',
    });

    const missing = mock((url) =>
      url.includes('/v2/dns/')
        ? { ok: false, status: 500, body: {} }
        : { ok: false, status: 404, body: {} },
    );
    await expect(resolveTonDns('alice.ton', CONFIG, missing.fetchImpl)).resolves.toEqual({
      ok: false,
      error: 'not_found',
    });

    const untouched = mock(() => ({ ok: true, status: 200, body: {} }));
    await expect(resolveTonDns('not-a-domain', CONFIG, untouched.fetchImpl)).resolves.toEqual({
      ok: false,
      error: 'invalid_domain',
    });
    expect(untouched.urls).toHaveLength(0);
  });
});

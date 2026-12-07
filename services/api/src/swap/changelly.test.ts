import { generateKeyPairSync, verify } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { findSwapAsset } from './assets.js';
import { changellyCreate, changellyQuote, normalizePem } from './changelly.js';
import type { FetchLike } from '../ton/http.js';

function response(body: unknown, status = 200): Awaited<ReturnType<FetchLike>> {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

const FROM = findSwapAsset('ton:native');
const TO = findSwapAsset('sol:native');
if (!FROM || !TO) throw new Error('swap fixtures missing');

function keypair(): { privateKey: string; publicKey: string } {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return { privateKey, publicKey };
}

function assertRsaSignature(publicKey: string, body: string, signature: string | undefined): void {
  expect(typeof signature).toBe('string');
  expect(
    verify('sha256', Buffer.from(body, 'utf8'), publicKey, Buffer.from(signature ?? '', 'base64')),
  ).toBe(true);
}

describe('Changelly v2 signing', () => {
  it('signs the serialized body with RSA-SHA256 (X-Api-Signature, Base64)', async () => {
    const { privateKey, publicKey } = keypair();
    const fetchImpl = vi.fn((url: string, init?: Parameters<FetchLike>[1]) => {
      expect(url).toBe('https://ch.test/float/get-exchange-amount');
      expect(init?.method).toBe('POST');
      expect(init?.headers?.['x-api-key']).toBe('public-key-b64');
      assertRsaSignature(publicKey, init?.body ?? '', init?.headers?.['x-api-signature']);
      return Promise.resolve(response({ result: '0.5' }));
    });

    const quote = await changellyQuote(
      { from: FROM, to: TO, fromAmountRaw: '1000000000' },
      { base: 'https://ch.test', apiKey: 'public-key-b64', privateKey },
      { fetchImpl },
    );
    expect(quote.provider).toBe('changelly');
    expect(quote.toAmount).toBe('0.5');
    expect(quote.toAmountRaw).toBe('500000000');
  });

  it('restores escaped newlines from a Vercel-style PEM env var', async () => {
    const { privateKey, publicKey } = keypair();
    const escaped = privateKey.replace(/\n/g, '\\n');
    expect(escaped).toContain('\\n');
    expect(normalizePem(escaped)).toBe(privateKey);

    const fetchImpl = vi.fn((_url: string, init?: Parameters<FetchLike>[1]) => {
      assertRsaSignature(publicKey, init?.body ?? '', init?.headers?.['x-api-signature']);
      return Promise.resolve(response({ result: { id: 'tx-1', address: '0:abc', status: 'new' } }));
    });

    await expect(
      changellyCreate(
        {
          from: FROM,
          to: TO,
          fromAmountRaw: '1000000000',
          payoutAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
        },
        { base: 'https://ch.test', apiKey: 'k', privateKey: escaped },
        { fetchImpl },
      ),
    ).resolves.toMatchObject({ provider: 'changelly', id: 'tx-1' });
  });

  it('fails closed with swap_unavailable when the private key is not a PEM', async () => {
    const fetchImpl = vi.fn();
    await expect(
      changellyQuote(
        { from: FROM, to: TO, fromAmountRaw: '1000000000' },
        { base: 'https://ch.test', apiKey: 'k', privateKey: 'not-a-pem' },
        { fetchImpl },
      ),
    ).rejects.toMatchObject({ code: 'swap_unavailable', reason: 'invalid_private_key' });
    expect(fetchImpl).toHaveBeenCalledTimes(0);
  });
});

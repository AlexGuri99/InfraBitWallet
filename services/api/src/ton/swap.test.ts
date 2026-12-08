/** STON.fi swap proxy tests with a mocked upstream (no network, no keys). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Address } from '@ton/core';
import { assertReferralFeeBps, minReceivedRaw, SWAP_FEE_BPS } from '@onezerowallet/swap-ton';
import { clearCache } from './cache.js';
import { normalizeTonAddress } from './validation.js';
import {
  MAINNET_USDT_ADDRESS,
  MAX_SWAP_ASSETS,
  NATIVE_TON_ADDRESS,
  SwapError,
  SwapService,
} from './swap.js';
import type { FetchLike } from './http.js';
import type { ServerConfig } from '../config.js';

const USER = '0:debd442a01d7562dfa3f37c44d9d420e39aa2ef4f9f7a402ed1e3b9c0e389287';
const NATIVE = '0:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const JETTON = '0:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const JETTON_WALLET = '0:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';
const ROUTER = '0:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd';
const PTON_MASTER = '0:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
const PTON_WALLET = '0:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';
const REFERRAL = '0:1111111111111111111111111111111111111111111111111111111111111111';

const CONFIG: ServerConfig = {
  provider: 'toncenter',
  network: 'testnet',
  requireTelegramAuth: false,
  signingDisabled: false,
  stonTestnetApiBaseUrl: 'https://ston.test',
};

interface Call {
  url: string;
  method: string;
  body: string | undefined;
}

function simulated(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    offer_address: NATIVE,
    ask_address: JETTON,
    offer_jetton_wallet: PTON_WALLET,
    ask_jetton_wallet: JETTON_WALLET,
    router_address: ROUTER,
    router: {
      address: ROUTER,
      major_version: 2,
      minor_version: 1,
      pton_master_address: PTON_MASTER,
      pton_wallet_address: PTON_WALLET,
      pton_version: '2.1',
      router_type: 'ConstantProduct',
      pool_creation_enabled: true,
    },
    pool_address: '0:9999999999999999999999999999999999999999999999999999999999999999',
    offer_units: '1000000000',
    ask_units: '1319131',
    min_ask_units: '1305939',
    slippage_tolerance: '0.01',
    price_impact: 0.000063432,
    swap_rate: 1.319131,
    fee_units: '3500',
    gas_params: {
      gas_budget: '1310000000',
      forward_gas: '100000000',
      estimated_gas_consumption: '120000000',
    },
    ...overrides,
  };
}

function mock(
  handler: (url: string, method: string) => { ok: boolean; status: number; body: unknown },
) {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = (url, init) => {
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body });
    const res = handler(url, init?.method ?? 'GET');
    return Promise.resolve({
      ok: res.ok,
      status: res.status,
      json: () => Promise.resolve(res.body),
    });
  };
  return { fetchImpl, calls };
}

const MAINNET: ServerConfig = {
  provider: 'toncenter',
  network: 'mainnet',
  requireTelegramAuth: false,
  signingDisabled: false,
  stonApiBaseUrl: 'https://ston.test',
};

const QUOTE_REQUEST = {
  network: 'testnet',
  offerAsset: NATIVE,
  askAsset: JETTON,
  offerKind: 'native' as const,
  askKind: 'jetton' as const,
  offerUnits: '1000000000',
  slippageBps: 100,
  userAddress: USER,
};

describe('fee cap (basis points)', () => {
  it('rejects values above 100 bps and pips-style 3500', () => {
    expect(SWAP_FEE_BPS).toBe(35);
    expect(() => assertReferralFeeBps(101)).toThrow(/OUT_OF_RANGE/);
    expect(() => assertReferralFeeBps(3500)).toThrow(/OUT_OF_RANGE/);
  });

  it('sends 35 bps only when a reviewed referral address is configured', async () => {
    const without = mock(() => ({ ok: true, status: 200, body: simulated() }));
    const quote = await new SwapService({ config: CONFIG, fetchImpl: without.fetchImpl }).quote(
      QUOTE_REQUEST,
    );
    expect(quote.feeBps).toBe(0);
    expect(quote.feeUnits).toBe('0');
    const simulateUrl = without.calls.find((call) => call.url.includes('/v1/swap/simulate'));
    expect(simulateUrl?.url).not.toContain('referral_fee_bps');
    expect(simulateUrl?.url).not.toContain('referral_address');

    const withReferral = mock(() => ({ ok: true, status: 200, body: simulated() }));
    const quoteWith = await new SwapService({
      config: { ...CONFIG, stonReferralAddress: REFERRAL },
      fetchImpl: withReferral.fetchImpl,
    }).quote(QUOTE_REQUEST);
    expect(quoteWith.feeBps).toBe(35);
    expect(quoteWith.feeUnits).toBe('3500');
    const url =
      withReferral.calls.find((call) => call.url.includes('/v1/swap/simulate'))?.url ?? '';
    expect(url).toContain('referral_fee_bps=35');
    expect(url).toContain(encodeURIComponent(REFERRAL));
  });
});

describe('slippage minimum', () => {
  it('takes the stricter of the provider minimum and our own slippage math', async () => {
    const { fetchImpl } = mock(() => ({ ok: true, status: 200, body: simulated() }));
    const service = new SwapService({ config: CONFIG, fetchImpl });
    // 1%: provider 1305939 vs computed floor(1319131 * 0.99) = 1305939
    const onePercent = await service.quote(QUOTE_REQUEST);
    expect(onePercent.minReceivedRaw).toBe('1305939');
    // 3%: computed floor(1319131 * 0.97) = 1279557, stricter than the provider's 1% minimum
    const threePercent = await service.quote({ ...QUOTE_REQUEST, slippageBps: 300 });
    expect(threePercent.minReceivedRaw).toBe('1279557');
    expect(threePercent.minReceivedRaw).toBe(minReceivedRaw('1319131', 300));
  });
});

describe('quote normalization', () => {
  it('maps the snake_case simulation into the UI contract', async () => {
    const { fetchImpl } = mock(() => ({ ok: true, status: 200, body: simulated() }));
    const quote = await new SwapService({ config: CONFIG, fetchImpl }).quote(QUOTE_REQUEST);
    expect(quote).toMatchObject({
      network: 'testnet',
      direction: 'ton->jetton',
      offer: { address: NATIVE, units: '1000000000' },
      ask: { address: JETTON, units: '1319131', minUnits: '1305939' },
      priceImpact: 0.000063432,
      router: {
        address: ROUTER,
        majorVersion: 2,
        minorVersion: 1,
        routerType: 'ConstantProduct',
        ptonMasterAddress: PTON_MASTER,
        ptonWalletAddress: PTON_WALLET,
        ptonVersion: '2.1',
      },
      askJettonWalletAddress: JETTON_WALLET,
      gas: { gasBudget: '1310000000', forwardGas: '100000000' },
    });
  });

  it('derives jetton -> TON and jetton -> jetton directions', async () => {
    const { fetchImpl } = mock((url) => ({
      ok: true,
      status: 200,
      body: simulated(
        url.includes('ask_address=' + encodeURIComponent(PTON_MASTER))
          ? { offer_address: JETTON, ask_address: PTON_MASTER }
          : { offer_address: JETTON, ask_address: NATIVE },
      ),
    }));
    const service = new SwapService({ config: CONFIG, fetchImpl });
    const toTon = await service.quote({
      ...QUOTE_REQUEST,
      offerAsset: JETTON,
      askAsset: NATIVE,
      offerKind: 'jetton',
      askKind: 'native',
    });
    expect(toTon.direction).toBe('jetton->ton');
    const toJetton = await service.quote({
      ...QUOTE_REQUEST,
      offerAsset: JETTON,
      askAsset: JETTON_WALLET,
      offerKind: 'jetton',
      askKind: 'jetton',
      offerJettonWallet: JETTON_WALLET,
    });
    expect(toJetton.direction).toBe('jetton->jetton');
    expect(toJetton.offerJettonWalletAddress).toBe(JETTON_WALLET);
  });
});

describe('fail-closed behaviour', () => {
  it('rejects invalid requests before calling upstream', async () => {
    const { fetchImpl, calls } = mock(() => ({ ok: true, status: 200, body: simulated() }));
    const service = new SwapService({ config: CONFIG, fetchImpl });
    for (const bad of [
      { ...QUOTE_REQUEST, offerAsset: 'not-an-address' },
      { ...QUOTE_REQUEST, offerUnits: '0' },
      { ...QUOTE_REQUEST, offerUnits: '1.5' },
      { ...QUOTE_REQUEST, slippageBps: 501 },
      { ...QUOTE_REQUEST, slippageBps: 9 },
      { ...QUOTE_REQUEST, network: 'mainnet' },
      { ...QUOTE_REQUEST, askAsset: NATIVE, askKind: 'native' as const },
    ]) {
      await expect(service.quote(bad)).rejects.toBeInstanceOf(SwapError);
    }
    expect(calls.length).toBe(0);
  });

  it('fails closed on testnet until an endpoint is configured', async () => {
    const { fetchImpl, calls } = mock(() => ({ ok: true, status: 200, body: simulated() }));
    const service = new SwapService({
      config: { ...CONFIG, stonTestnetApiBaseUrl: undefined },
      fetchImpl,
    });
    await expect(service.quote(QUOTE_REQUEST)).rejects.toMatchObject({ code: 'swap_unavailable' });
    await expect(service.assets()).rejects.toMatchObject({ code: 'swap_unavailable' });
    expect(calls.length).toBe(0);
  });

  it('fails closed on mainnet when no router allowlist is configured', async () => {
    // An attacker-controlled (or unexpected) router in the API response must never be used when
    // STON_ALLOWED_ROUTERS is unset on mainnet.
    const attacker = mock(() => ({ ok: true, status: 200, body: simulated() }));
    const service = new SwapService({ config: MAINNET, fetchImpl: attacker.fetchImpl });
    await expect(service.quote({ ...QUOTE_REQUEST, network: 'mainnet' })).rejects.toMatchObject({
      code: 'unsupported_dex',
    });
  });

  it('accepts a mainnet router only when it is on the reviewed allowlist', async () => {
    const ok = mock(() => ({ ok: true, status: 200, body: simulated() }));
    const allowed = new SwapService({
      config: { ...MAINNET, stonAllowedRouters: [ROUTER] },
      fetchImpl: ok.fetchImpl,
    });
    await expect(allowed.quote({ ...QUOTE_REQUEST, network: 'mainnet' })).resolves.toMatchObject({
      network: 'mainnet',
    });

    const attacker = mock(() => ({ ok: true, status: 200, body: simulated() }));
    const denied = new SwapService({
      config: { ...MAINNET, stonAllowedRouters: [USER] },
      fetchImpl: attacker.fetchImpl,
    });
    await expect(denied.quote({ ...QUOTE_REQUEST, network: 'mainnet' })).rejects.toMatchObject({
      code: 'unsupported_dex',
    });
  });

  it('rejects non-v2 routes and routers outside the allowlist', async () => {
    const v1 = mock(() => ({
      ok: true,
      status: 200,
      body: simulated({ router: { ...(simulated()['router'] as object), major_version: 1 } }),
    }));
    await expect(
      new SwapService({ config: CONFIG, fetchImpl: v1.fetchImpl }).quote(QUOTE_REQUEST),
    ).rejects.toMatchObject({ code: 'unsupported_dex' });

    const allowlisted = mock(() => ({ ok: true, status: 200, body: simulated() }));
    await expect(
      new SwapService({
        config: { ...CONFIG, stonAllowedRouters: [USER] },
        fetchImpl: allowlisted.fetchImpl,
      }).quote(QUOTE_REQUEST),
    ).rejects.toMatchObject({ code: 'unsupported_dex' });
  });

  it('maps upstream errors and zero-liquidity to clean codes', async () => {
    const down = mock(() => ({ ok: false, status: 502, body: {} }));
    await expect(
      new SwapService({ config: CONFIG, fetchImpl: down.fetchImpl }).quote(QUOTE_REQUEST),
    ).rejects.toMatchObject({ code: 'swap_unavailable' });

    const zero = mock(() => ({
      ok: true,
      status: 200,
      body: simulated({ ask_units: '0', min_ask_units: '0' }),
    }));
    await expect(
      new SwapService({ config: CONFIG, fetchImpl: zero.fetchImpl }).quote(QUOTE_REQUEST),
    ).rejects.toMatchObject({ code: 'no_route' });
  });
});

describe('assets', () => {
  function assetList(): unknown[] {
    const junk = Array.from({ length: 70 }, (_, index) => ({
      contract_address: `0:${(index + 16).toString(16).padStart(64, '0')}`,
      symbol: `JUNK${String(index)}`,
      decimals: 9,
      kind: 'Jetton',
      blacklisted: false,
      deprecated: false,
      community: false,
      image_url: null,
    }));
    return [
      {
        contract_address: MAINNET_USDT_ADDRESS,
        symbol: 'USD₮',
        display_name: 'Tether USD',
        decimals: 6,
        kind: 'Jetton',
        blacklisted: false,
        deprecated: false,
        community: false,
        image_url: 'https://example.test/usdt.png',
      },
      {
        contract_address: NATIVE_TON_ADDRESS,
        symbol: 'GRAM',
        display_name: 'Gram',
        decimals: 9,
        kind: 'Ton',
        blacklisted: false,
        deprecated: false,
        community: false,
        image_url: null,
      },
      {
        contract_address: USER,
        symbol: 'SCAM',
        decimals: 9,
        kind: 'Jetton',
        blacklisted: true,
        deprecated: false,
        community: true,
      },
      {
        contract_address: REFERRAL,
        symbol: 'COMMUNITY',
        decimals: 9,
        kind: 'Jetton',
        blacklisted: false,
        deprecated: false,
        community: true,
      },
      {
        contract_address: PTON_MASTER,
        symbol: 'OLD',
        decimals: 9,
        kind: 'Jetton',
        blacklisted: false,
        deprecated: true,
        community: false,
      },
      { contract_address: JETTON, symbol: 'X', decimals: 9, kind: 'NotAnAsset' },
      ...junk,
    ];
  }

  beforeEach(() => {
    clearCache();
  });

  it('queries essential assets, caps the list and puts native + canonical USDT first', async () => {
    const { fetchImpl, calls } = mock(() => ({
      ok: true,
      status: 200,
      body: { asset_list: assetList() },
    }));
    const assets = await new SwapService({ config: MAINNET, fetchImpl }).assets();

    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url).toContain('/v1/assets/query');
    // Live-verified tag query; `asset_tag == 'essential'` answers HTTP 500 upstream.
    const sent: unknown = JSON.parse(calls[0]?.body ?? '{}');
    expect(sent).toMatchObject({
      condition: 'asset:essential | asset:popular',
      limit: MAX_SWAP_ASSETS,
    });
    expect(sent).not.toHaveProperty('offset');

    expect(assets.length).toBe(MAX_SWAP_ASSETS);
    expect(assets[0]).toMatchObject({ kind: 'native', id: 'native', symbol: 'GRAM', decimals: 9 });
    expect(assets[1]).toMatchObject({ kind: 'jetton', contractAddress: MAINNET_USDT_ADDRESS });
    expect(assets.map((asset) => asset.symbol)).not.toContain('SCAM');
    expect(assets.map((asset) => asset.symbol)).not.toContain('COMMUNITY');
    expect(assets.map((asset) => asset.symbol)).not.toContain('OLD');
    expect(assets.every((asset) => asset.verified)).toBe(true);

    // The whole response is well under the 30 kB budget.
    expect(JSON.stringify({ assets }).length).toBeLessThan(30_000);
  });

  it('unions a thin query result with the full list so real jettons load', async () => {
    const thin = assetList()
      .slice(0, 2)
      .map((entry) => ({
        ...(entry as Record<string, unknown>),
        // Lower-case kind and string decimals: real provider shapes.
        kind: (entry as Record<string, unknown>)['kind'] === 'Ton' ? 'ton' : 'jetton',
        decimals: String((entry as Record<string, unknown>)['decimals']),
      }));
    const { fetchImpl, calls } = mock((url) =>
      url.includes('/v1/assets/query')
        ? { ok: true, status: 200, body: { asset_list: thin } }
        : { ok: true, status: 200, body: { assets: assetList() } },
    );
    const assets = await new SwapService({ config: MAINNET, fetchImpl }).assets();

    expect(calls).toHaveLength(2);
    expect(assets.length).toBe(MAX_SWAP_ASSETS);
    expect(assets[0]?.kind).toBe('native');
    expect(assets[1]?.contractAddress).toBe(MAINNET_USDT_ADDRESS);
    expect(assets.some((asset) => asset.symbol.startsWith('JUNK'))).toBe(true);
  });

  it('falls back to the full list but still filters, caps and keeps the essentials', async () => {
    const { fetchImpl, calls } = mock((url) =>
      url.includes('/v1/assets/query')
        ? { ok: false, status: 500, body: {} }
        : { ok: true, status: 200, body: { asset_list: assetList() } },
    );
    const assets = await new SwapService({ config: MAINNET, fetchImpl }).assets();

    expect(calls.map((call) => call.url.split('?')[0])).toEqual([
      'https://ston.test/v1/assets/query',
      'https://ston.test/v1/assets',
    ]);
    expect(assets[0]?.kind).toBe('native');
    expect(assets[1]?.contractAddress).toBe(MAINNET_USDT_ADDRESS);
    expect(assets.length).toBe(MAX_SWAP_ASSETS);
  });

  it('synthesizes the essentials when the provider omits them', async () => {
    const { fetchImpl } = mock(() => ({
      ok: true,
      status: 200,
      body: { asset_list: [{ ...(assetList()[6] as object) }] },
    }));
    const assets = await new SwapService({ config: MAINNET, fetchImpl }).assets();
    expect(assets[0]).toMatchObject({ kind: 'native', symbol: 'TON', decimals: 9 });
    expect(assets[1]).toMatchObject({
      kind: 'jetton',
      contractAddress: MAINNET_USDT_ADDRESS,
      symbol: 'USDT',
      decimals: 6,
    });
  });

  it('caches the curated list per network', async () => {
    const { fetchImpl, calls } = mock(() => ({
      ok: true,
      status: 200,
      body: { asset_list: assetList() },
    }));
    const service = new SwapService({ config: MAINNET, fetchImpl });
    await service.assets();
    await service.assets();
    expect(calls).toHaveLength(1);
  });
});

describe('quote failure classification & diagnostics', () => {
  it('answers no_route immediately on a 4xx and logs only safe fields', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { fetchImpl, calls } = mock(() => ({ ok: false, status: 404, body: {} }));
    await expect(
      new SwapService({ config: CONFIG, fetchImpl }).quote(QUOTE_REQUEST),
    ).rejects.toMatchObject({ code: 'no_route' });

    expect(calls).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0]?.[0]);
    expect(message).toContain('stage=simulate');
    expect(message).toContain('status=404');
    expect(message).toContain('code=no_route');
    expect(message).toMatch(/ms=\d+/);
    expect(message).not.toContain(NATIVE);
    expect(message).not.toContain(JETTON);
    expect(message).not.toContain(USER);
    warn.mockRestore();
  });

  it('classifies 400/422 as no_route and 5xx as swap_unavailable', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const cases = [
      [400, 'no_route'],
      [422, 'no_route'],
      [500, 'swap_unavailable'],
      [502, 'swap_unavailable'],
    ] as const;
    for (const [status, code] of cases) {
      const { fetchImpl } = mock(() => ({ ok: false, status, body: {} }));
      await expect(
        new SwapService({ config: CONFIG, fetchImpl }).quote(QUOTE_REQUEST),
      ).rejects.toMatchObject({ code });
    }
    warn.mockRestore();
  });

  it('sends exactly one simulate request (no asset/pool download inside the quote)', async () => {
    const { fetchImpl, calls } = mock(() => ({ ok: true, status: 200, body: simulated() }));
    await new SwapService({ config: CONFIG, fetchImpl }).quote(QUOTE_REQUEST);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toContain('/v1/swap/simulate');
  });

  it('builds the documented DEX v2 simulate parameters', async () => {
    const { fetchImpl, calls } = mock(() => ({ ok: true, status: 200, body: simulated() }));
    await new SwapService({
      config: { ...CONFIG, stonReferralAddress: REFERRAL },
      fetchImpl,
    }).quote(QUOTE_REQUEST);

    const url = new URL(calls[0]?.url ?? '');
    expect(url.searchParams.get('offer_address')).toBe(NATIVE);
    expect(url.searchParams.get('ask_address')).toBe(JETTON);
    expect(url.searchParams.get('units')).toBe('1000000000');
    expect(url.searchParams.get('slippage_tolerance')).toBe('0.01');
    expect(url.searchParams.get('dex_v2')).toBe('true');
    expect(url.searchParams.get('referral_fee_bps')).toBe('35');
    expect(url.searchParams.get('referral_address')).toBe(REFERRAL);
  });
});

describe('live STON.fi asset shape', () => {
  beforeEach(() => {
    clearCache();
  });

  it('reads meta-nested metadata, tags and dex prices (live 2026-11-29 sample)', async () => {
    const sample = [
      {
        contract_address: NATIVE_TON_ADDRESS,
        kind: 'Ton',
        meta: {
          symbol: 'GRAM',
          display_name: 'Gram',
          image_url: 'https://asset.ston.fi/img/native.png',
          decimals: 9,
        },
        pair_priority: 95,
        popularity_index: 2147483647,
        tags: ['default_symbol', 'asset:default_symbol', 'asset:essential'],
        dex_price_usd: '0.97026999999999997',
      },
      {
        contract_address: MAINNET_USDT_ADDRESS,
        kind: 'Jetton',
        meta: {
          symbol: 'USD₮',
          display_name: 'Tether USD',
          image_url: 'https://asset.ston.fi/img/usdt.png',
          decimals: 6,
        },
        pair_priority: 100,
        popularity_index: 13.297610252,
        tags: [
          'high_liquidity',
          'default_symbol',
          'asset:popular',
          'asset:liquidity:very_high',
          'asset:default_symbol',
          'asset:essential',
        ],
        dex_price_usd: '0.99933499999999997',
      },
    ];
    const { fetchImpl } = mock(() => ({ ok: true, status: 200, body: { asset_list: sample } }));
    const assets = await new SwapService({ config: MAINNET, fetchImpl }).assets();

    expect(assets[0]).toMatchObject({
      id: 'native',
      kind: 'native',
      symbol: 'GRAM',
      name: 'Gram',
      decimals: 9,
      priceUsd: 0.97027,
    });
    expect(assets[1]).toMatchObject({
      kind: 'jetton',
      contractAddress: MAINNET_USDT_ADDRESS,
      symbol: 'USD₮',
      name: 'Tether USD',
      decimals: 6,
      priceUsd: 0.999335,
      imageUrl: 'https://asset.ston.fi/img/usdt.png',
    });
  });

  it('orders popular jettons by provider popularity, not alphabetically', async () => {
    const base = {
      kind: 'Jetton',
      tags: ['asset:popular'],
      meta: { decimals: 9 },
    };
    const low = {
      ...base,
      contract_address: JETTON,
      popularity_index: 1,
      meta: { ...base.meta, symbol: 'AAA' },
    };
    const high = {
      ...base,
      contract_address: REFERRAL,
      popularity_index: 99,
      meta: { ...base.meta, symbol: 'ZZZ' },
    };
    const { fetchImpl } = mock(() => ({
      ok: true,
      status: 200,
      body: { asset_list: [low, high] },
    }));
    const assets = await new SwapService({ config: MAINNET, fetchImpl }).assets();
    expect(assets.map((asset) => asset.symbol)).toEqual(['TON', 'USDT', 'ZZZ', 'AAA']);
  });
});

describe('jetton price lookup', () => {
  beforeEach(() => {
    clearCache();
  });

  it('uses the curated list first and falls back to GET /v1/assets/{address}', async () => {
    const listed = {
      contract_address: MAINNET_USDT_ADDRESS,
      kind: 'Jetton',
      meta: { symbol: 'USD₮', display_name: 'Tether USD', decimals: 6 },
      tags: ['asset:popular'],
      dex_price_usd: '0.999335',
      popularity_index: 10,
    };
    const { fetchImpl, calls } = mock((url) =>
      url.includes('/v1/assets/query')
        ? { ok: true, status: 200, body: { asset_list: [listed] } }
        : url.includes(`/v1/assets/${encodeURIComponent(JETTON)}`)
          ? { ok: true, status: 200, body: { asset: { dex_price_usd: '1.5' } } }
          : { ok: true, status: 200, body: { asset_list: [listed] } },
    );
    const prices = await new SwapService({ config: MAINNET, fetchImpl }).pricesFor([
      MAINNET_USDT_ADDRESS,
      JETTON,
    ]);
    expect(prices.get(normalizeTonAddress(MAINNET_USDT_ADDRESS) ?? '')).toBe(0.999335);
    expect(prices.get(JETTON)).toBe(1.5);
    expect(calls.some((call) => call.url.includes('/v1/assets/0%3A'))).toBe(true);
  });
});

describe('USD₮ · ton -> TON quote', () => {
  // The Mini App selects the jetton by its user-friendly master (STON.fi's asset id).
  const USDT_FRIENDLY = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
  const USDT_RAW = '0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe';
  const TON_FRIENDLY = 'EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c';

  function jettonToTon(): Record<string, unknown> {
    return simulated({
      offer_address: USDT_RAW,
      ask_address: NATIVE,
      offer_jetton_wallet: JETTON_WALLET,
      ask_jetton_wallet: PTON_WALLET,
      offer_units: '1000000',
      ask_units: '1307498506',
      min_ask_units: '1294423520',
      price_impact: 0.000000529,
      swap_rate: 1.307498506,
    });
  }

  it('resolves a USDT jetton -> TON quote instead of failing', async () => {
    const { fetchImpl, calls } = mock(() => ({ ok: true, status: 200, body: jettonToTon() }));
    const quote = await new SwapService({
      config: { ...MAINNET, stonAllowedRouters: [ROUTER] },
      fetchImpl,
    }).quote({
      network: 'mainnet',
      offerAsset: USDT_FRIENDLY,
      askAsset: TON_FRIENDLY,
      offerKind: 'jetton',
      askKind: 'native',
      offerUnits: '1000000',
      slippageBps: 100,
      userAddress: USER,
      offerJettonWallet: JETTON_WALLET,
    });
    expect(quote.direction).toBe('jetton->ton');
    expect(quote.ask.units).toBe('1307498506');
    expect(quote.minReceivedRaw).toBe('1294423520');

    // The jetton master is sent to STON.fi in the raw `0:<hex>` form, never the mutable label.
    const simulate = calls.find((call) => call.url.includes('/v1/swap/simulate'));
    expect(simulate?.url).toContain(`offer_address=${encodeURIComponent(USDT_RAW)}`);
    // The native side resolves to the all-zero account address.
    expect(simulate?.url).toContain(
      `ask_address=${encodeURIComponent('0:0000000000000000000000000000000000000000000000000000000000000000')}`,
    );
  });

  it('reports an upstream liquidity rejection as a structured no_route, never an opaque 503', async () => {
    const liquidity = mock(() => ({
      ok: false,
      status: 500,
      body: { error: 'MIN_ASK_UNITS_LIMIT', message: 'not enough liquidity' },
    }));
    await expect(
      new SwapService({ config: CONFIG, fetchImpl: liquidity.fetchImpl }).quote(QUOTE_REQUEST),
    ).rejects.toMatchObject({ code: 'no_route', detail: 'MIN_ASK_UNITS_LIMIT' });

    const outage = mock(() => ({ ok: false, status: 502, body: {} }));
    await expect(
      new SwapService({ config: CONFIG, fetchImpl: outage.fetchImpl }).quote(QUOTE_REQUEST),
    ).rejects.toMatchObject({ code: 'swap_unavailable' });
  });
});

describe('router allowlist address forms', () => {
  const ROUTER_FRIENDLY = Address.parse(ROUTER).toString({ bounceable: true });

  function mainnetWith(routers: string[]) {
    const upstream = mock(() => ({ ok: true, status: 200, body: simulated() }));
    return {
      service: new SwapService({
        config: { ...MAINNET, stonAllowedRouters: routers },
        fetchImpl: upstream.fetchImpl,
      }),
      upstream,
    };
  }

  it('matches an allowlist entry pasted as a user-friendly EQ… address', async () => {
    expect(ROUTER_FRIENDLY.startsWith('EQ')).toBe(true);
    const { service } = mainnetWith([ROUTER_FRIENDLY]);
    await expect(service.quote({ ...QUOTE_REQUEST, network: 'mainnet' })).resolves.toMatchObject({
      network: 'mainnet',
    });
  });

  it('matches a raw 0:… allowlist entry against a user-friendly router in the response', async () => {
    const upstream = mock(() => ({
      ok: true,
      status: 200,
      body: simulated({
        router_address: ROUTER_FRIENDLY,
        router: { ...(simulated()['router'] as object), address: ROUTER_FRIENDLY },
      }),
    }));
    const service = new SwapService({
      config: { ...MAINNET, stonAllowedRouters: [ROUTER] },
      fetchImpl: upstream.fetchImpl,
    });
    await expect(service.quote({ ...QUOTE_REQUEST, network: 'mainnet' })).resolves.toMatchObject({
      network: 'mainnet',
    });
  });

  it('ignores malformed allowlist entries instead of rejecting every valid router', async () => {
    const { service } = mainnetWith(['not-a-ton-address', ROUTER]);
    await expect(service.quote({ ...QUOTE_REQUEST, network: 'mainnet' })).resolves.toMatchObject({
      network: 'mainnet',
    });
  });

  it('reports the rejected router canonical EQ… address so it can be pinned', async () => {
    const { service } = mainnetWith([USER]);
    await expect(service.quote({ ...QUOTE_REQUEST, network: 'mainnet' })).rejects.toMatchObject({
      code: 'unsupported_dex',
      detail: 'ROUTER_NOT_ALLOWLISTED',
      routerAddress: ROUTER_FRIENDLY,
    });
  });
});

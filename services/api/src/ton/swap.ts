/**
 * STON.fi DEX v2 swap proxy (server-only).
 *
 * The Mini App never calls STON.fi directly, so `connect-src 'self'` stays intact and the
 * reviewed referral address never reaches the client unless it is needed for the payload.
 *
 * Sources (verified 2026-11-25):
 * - docs.ston.fi "Setup and environments (DEX v2)": `api.ston.fi` serves MAINNET data only;
 *   testnet swaps need configured contracts and an operator-supplied quote source.
 * - docs.ston.fi "Swap": simulate → build with the returned router metadata.
 * - `@ston-fi/api` typings for the `simulateSwap`/assets response fields.
 *
 * Fees are BASIS POINTS: `referral_fee_bps: 35` = 0.35%. Never pips.
 */
import { Address } from '@ton/core';
import {
  SWAP_FEE_BPS,
  assertReferralFeeBps,
  minReceivedRaw,
  type SwapDirection,
} from '@onezerowallet/swap-ton';
import { STON_MAINNET_API_URL, type ServerConfig } from '../config.js';
import { TTL, cached } from './cache.js';
import { ProviderError, fetchJson, type FetchLike } from './http.js';
import { normalizeTonAddress } from './validation.js';

/**
 * Reviewed essentials, always present at the top of the selector regardless of provider tag
 * churn (STON.fi labels the native coin GRAM and Tether as USD₮; matching is by address).
 * Sources: TON native asset (all-zero account) and Tether's canonical mainnet jetton master,
 * both cross-checked against the provider list at runtime.
 */
/**
 * Reviewed STON.fi mainnet router allowlist.
 *
 * Intentionally EMPTY until an operator pins the audited deployment: STON.fi does not publish
 * router addresses in its docs (`docs.ston.fi/developer-section/dex/smart-contracts/*`, the SDK
 * README and the REST API reference were checked on 2026-12-04 and contain no router or pTON
 * master addresses — the router is selected from API metadata). Per CLAUDE.md §2 addresses are
 * never hardcoded from memory, so mainnet swaps fail closed (`unsupported_dex`) until
 * `STON_ALLOWED_ROUTERS` carries the reviewed v1/v2 router addresses (comma-separated).
 */
export const DEFAULT_STON_MAINNET_ROUTERS: readonly string[] = [];

/**
 * Parse a TON address in ANY form (user-friendly `EQ…`/`UQ…`/`kQ…`, or raw `0:<hex>`) into both
 * canonical forms. `Address.parse(...).toRawString()` is the single source of truth for identity;
 * malformed entries return null and are skipped rather than poisoning the allowlist.
 */
export function parseTonRouterAddress(input: string): { raw: string; friendly: string } | null {
  try {
    const address = Address.parse(input.trim());
    return { raw: address.toRawString(), friendly: address.toString({ bounceable: true }) };
  } catch {
    return null;
  }
}

/**
 * Resolve the effective allowlist: explicit env first, then the reviewed default (may be empty).
 * Every entry (and the router reported by `/v1/swap/simulate`) is normalized to the raw
 * `0:<hex>` form, so an operator can paste either `EQ…` or `0:…` and still match.
 */
export function resolveRouterAllowlist(config: {
  stonAllowedRouters?: string[] | undefined;
}): string[] {
  const source =
    config.stonAllowedRouters !== undefined && config.stonAllowedRouters.length > 0
      ? config.stonAllowedRouters
      : DEFAULT_STON_MAINNET_ROUTERS;
  const normalized: string[] = [];
  for (const entry of source) {
    const parsed = parseTonRouterAddress(entry);
    if (parsed !== null && !normalized.includes(parsed.raw)) normalized.push(parsed.raw);
  }
  return normalized;
}

export const NATIVE_TON_ADDRESS = 'EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c';
export const MAINNET_USDT_ADDRESS = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';

/** Hard cap on swappable assets returned to the Mini App (keeps the payload < 30 kB). */
export const MAX_SWAP_ASSETS = 50;

/** Below this, the query result is treated as incomplete and unioned with the full list. */
export const MIN_QUERY_ASSETS = 5;

export type SwapErrorCode = 'invalid_request' | 'swap_unavailable' | 'unsupported_dex' | 'no_route';

export class SwapError extends Error {
  readonly code: SwapErrorCode;
  /** Sanitized provider reason (a short code/label, never an address or key) for the UI. */
  readonly detail: string | null;
  /**
   * Canonical `EQ…` address of the router that was rejected by the allowlist, when applicable,
   * so the operator can see exactly which contract needs to be pinned in `STON_ALLOWED_ROUTERS`.
   */
  readonly routerAddress: string | null;

  constructor(
    code: SwapErrorCode,
    detail?: string,
    options: { routerAddress?: string | null } = {},
  ) {
    super(code);
    this.name = 'SwapError';
    this.code = code;
    this.detail = detail ?? null;
    this.routerAddress = options.routerAddress ?? null;
  }
}

/**
 * Provider codes/messages that mean "this pair or amount cannot be routed" (no pool, liquidity,
 * minimum) rather than "the provider is down". STON.fi reports some of these with HTTP 5xx, so
 * the body decides, not just the status.
 */
const NO_ROUTE_DETAIL_PATTERN =
  /(liquidity|no_?pool|no_?route|not_?enough|min_?(ask|units)|too_?small|insufficient|slippage)/i;

/** A short, address-free reason string from a provider error body, or null. */
export function providerFailureDetail(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const record = body as Record<string, unknown>;
  for (const key of ['error', 'error_code', 'code', 'message', 'reason', 'detail']) {
    const value = record[key];
    if (typeof value === 'string' && value.length > 0 && value.length <= 120) {
      return value.replace(/[\r\n\t]+/g, ' ').trim();
    }
  }
  return null;
}

export interface SwapAsset {
  /** Asset address used by the provider, or "native" for TON. */
  id: string;
  symbol: string;
  name: string;
  decimals: number;
  kind: 'native' | 'jetton';
  contractAddress: string;
  imageUrl: string | null;
  /** STON.fi `dex_price_usd` when the provider supplies it; never guessed. */
  priceUsd: number | null;
  /** False for community/blacklisted listings. */
  verified: boolean;
}

export interface SwapRouterMeta {
  address: string;
  majorVersion: number;
  minorVersion: number;
  routerType: string;
  ptonMasterAddress: string;
  ptonWalletAddress: string;
  ptonVersion: string;
  poolAddress: string;
}

export interface SwapQuote {
  network: ServerConfig['network'];
  offer: { address: string; units: string };
  ask: { address: string; units: string; minUnits: string };
  /** Minimum after the user's slippage; never larger than the provider's own min. */
  minReceivedRaw: string;
  slippageBps: number;
  priceImpact: number | null;
  swapRate: number | null;
  providerMinUnits: string;
  /** Policy fee in basis points actually collected (0 when no referral address is set). */
  feeBps: number;
  feeUnits: string;
  /** Reviewed referral address; null when the fee is not collected. */
  referralAddress: string | null;
  router: SwapRouterMeta;
  direction: SwapDirection;
  /** The user's jetton wallet for a jetton offer, when the caller supplied it. */
  offerJettonWalletAddress: string | null;
  /** Jetton wallet that receives the ask tokens (used to build the SWAP body). */
  askJettonWalletAddress: string;
  gas: {
    gasBudget: string | null;
    forwardGas: string | null;
    estimatedGasConsumption: string | null;
  };
  quotedAt: number;
}

export class SwapService {
  private readonly config: ServerConfig;
  private readonly fetchImpl: FetchLike | undefined;

  constructor(options: { config: ServerConfig; fetchImpl?: FetchLike | undefined }) {
    this.config = options.config;
    this.fetchImpl = options.fetchImpl;
  }

  /** Base URL for the configured network; testnet fails closed unless explicitly configured. */
  private apiBaseUrl(): string {
    if (this.config.network === 'mainnet') {
      return this.config.stonApiBaseUrl ?? STON_MAINNET_API_URL;
    }
    if (!this.config.stonTestnetApiBaseUrl) throw new SwapError('swap_unavailable');
    return this.config.stonTestnetApiBaseUrl;
  }

  private get<T>(path: string, params?: Record<string, string>): Promise<T> {
    const base = this.apiBaseUrl().replace(/\/+$/, '');
    const query = params ? `?${new URLSearchParams(params).toString()}` : '';
    return fetchJson<T>('stonfi', `${base}${path}${query}`, { fetchImpl: this.fetchImpl });
  }

  /**
   * POST with the query-string parameters STON.fi expects (verified live 2026-11-25). The 4xx
   * body is attached so a liquidity/minimum rejection can be told apart from an outage.
   */
  private post(path: string, params: Record<string, string>): Promise<unknown> {
    const base = this.apiBaseUrl().replace(/\/+$/, '');
    return fetchJson<unknown>(
      'stonfi',
      `${base}${path}?${new URLSearchParams(params).toString()}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
        readErrorBody: true,
        fetchImpl: this.fetchImpl,
      },
    );
  }

  /** POST with a JSON body, used by the asset query endpoint. */
  private postBody(path: string, body: unknown): Promise<unknown> {
    const base = this.apiBaseUrl().replace(/\/+$/, '');
    return fetchJson<unknown>('stonfi', `${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      fetchImpl: this.fetchImpl,
    });
  }

  /**
   * Curated, compact asset list (≤ 50). Prefers the query endpoint (essential-tagged assets,
   * strict limit) and falls back to filtering the full list server-side. Cached per network so a
   * 3.9 MB upstream payload is never downloaded per request nor sent to the client.
   */
  async assets(): Promise<SwapAsset[]> {
    return cached(`ston:assets:${this.config.network}`, TTL.swapAssetsMs, async () => {
      const entries = await this.fetchAssetEntries();
      return normalizeAssetEntries(entries, this.config.network);
    });
  }

  /**
   * USD prices for the given jetton masters: the cached curated list first, then a per-address
   * `GET /v1/assets/{address}` lookup (also cached) for held jettons outside the top list.
   * Missing prices stay null; nothing is guessed.
   */
  async pricesFor(addresses: string[]): Promise<Map<string, number | null>> {
    const prices = new Map<string, number | null>();
    if (addresses.length === 0) return prices;
    let list: SwapAsset[] = [];
    try {
      list = await this.assets();
    } catch {
      // The curated list is an optimisation; the per-address lookup below still works.
    }
    const listed = new Map<string, number | null>();
    for (const asset of list) listed.set(assetKey(asset), asset.priceUsd);
    for (const address of addresses) {
      const key = normalizeTonAddress(address) ?? address;
      if (listed.has(key)) {
        prices.set(key, listed.get(key) ?? null);
        continue;
      }
      try {
        prices.set(key, await this.priceFor(address, key));
      } catch {
        prices.set(key, null);
      }
    }
    return prices;
  }

  private priceFor(address: string, key: string): Promise<number | null> {
    return cached(`ston:price:${this.config.network}:${key}`, TTL.swapAssetsMs, async () => {
      const json = await this.get<unknown>(`/v1/assets/${encodeURIComponent(address)}`);
      const record =
        typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : {};
      const nested =
        typeof record['asset'] === 'object' && record['asset'] !== null
          ? (record['asset'] as Record<string, unknown>)
          : record;
      const meta =
        typeof nested['meta'] === 'object' && nested['meta'] !== null
          ? (nested['meta'] as Record<string, unknown>)
          : {};
      return readNumber(nested['dex_price_usd']) ?? readNumber(meta['dex_price_usd']);
    });
  }

  private async fetchAssetEntries(): Promise<unknown[]> {
    let queried: unknown[] = [];
    try {
      const json = await this.postBody('/v1/assets/query', {
        // Verified live against api.ston.fi (2026-11-29): `asset_tag == 'essential'` answers 500;
        // the documented tag query `asset:essential | asset:popular` answers 200.
        condition: 'asset:essential | asset:popular',
        limit: MAX_SWAP_ASSETS,
      });
      queried = readAssetList(json);
    } catch {
      // Query endpoint unavailable or shape changed: fall back to the full list below.
    }
    // Production fell back to [TON, USDT] because the query answered with only the essentials.
    // If the popular list is thin, union it with the filtered full list so real jettons load.
    if (queried.length >= MIN_QUERY_ASSETS) return queried;
    const full = readAssetList(await this.get<unknown>('/v1/assets'));
    return full.length === 0 ? queried : [...queried, ...full];
  }

  async quote(request: {
    network: string;
    offerAsset: string;
    askAsset: string;
    offerKind: 'native' | 'jetton';
    askKind: 'native' | 'jetton';
    offerUnits: string;
    slippageBps: number;
    userAddress: string;
    offerJettonWallet?: string | undefined;
  }): Promise<SwapQuote> {
    if (request.network !== this.config.network) throw new SwapError('invalid_request');
    const offerAddress = normalizeTonAddress(request.offerAsset);
    const askAddress = normalizeTonAddress(request.askAsset);
    const userAddress = normalizeTonAddress(request.userAddress);
    if (!offerAddress || !askAddress || !userAddress) throw new SwapError('invalid_request');
    if (offerAddress === askAddress) throw new SwapError('invalid_request');
    if (request.offerKind === request.askKind && request.offerKind === 'native') {
      throw new SwapError('invalid_request');
    }
    if (!/^\d{1,40}$/.test(request.offerUnits) || request.offerUnits === '0') {
      throw new SwapError('invalid_request');
    }
    if (
      !Number.isInteger(request.slippageBps) ||
      request.slippageBps < 10 ||
      request.slippageBps > 500
    ) {
      throw new SwapError('invalid_request');
    }
    const offerJettonWallet = request.offerJettonWallet
      ? normalizeTonAddress(request.offerJettonWallet)
      : null;
    if (request.offerJettonWallet && !offerJettonWallet) throw new SwapError('invalid_request');

    const referralAddress = this.config.stonReferralAddress
      ? normalizeTonAddress(this.config.stonReferralAddress)
      : null;
    // 35 bps, validated against the 1% hard cap; no referral address means no fee is collected.
    const feeBps = referralAddress !== null ? assertReferralFeeBps(SWAP_FEE_BPS) : 0;

    const params: Record<string, string> = {
      offer_address: offerAddress,
      ask_address: askAddress,
      units: request.offerUnits,
      // STON.fi takes a fraction (0.01 = 1%).
      slippage_tolerance: (request.slippageBps / 10_000).toString(),
      dex_v2: 'true',
    };
    if (referralAddress) {
      params['referral_address'] = referralAddress;
      params['referral_fee_bps'] = String(feeBps);
    }

    let raw: unknown;
    const startedAt = Date.now();
    try {
      raw = await this.post('/v1/swap/simulate', params);
    } catch (error) {
      const ms = Date.now() - startedAt;
      if (error instanceof ProviderError) {
        // A 4xx from the simulation means "no pool/route/amount", not a provider outage. STON.fi
        // also reports some liquidity/minimum rejections with a 5xx, so the body is inspected as
        // well: both paths answer with the structured `no_route` code instead of an opaque 503.
        const detail = providerFailureDetail(error.body);
        const clientFault =
          error.status === 400 ||
          error.status === 404 ||
          error.status === 409 ||
          error.status === 410 ||
          error.status === 422 ||
          (detail !== null && NO_ROUTE_DETAIL_PATTERN.test(detail));
        const code: SwapErrorCode = clientFault ? 'no_route' : 'swap_unavailable';
        warnQuoteFailure('simulate', error.status, ms, code);
        throw new SwapError(code, detail ?? undefined);
      }
      warnQuoteFailure('simulate', null, ms, 'unexpected');
      throw error;
    }
    const record =
      typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : null;
    if (!record) throw new SwapError('swap_unavailable');

    const router = record['router'] as Record<string, unknown> | undefined;
    const majorVersion =
      typeof router?.['major_version'] === 'number' ? router['major_version'] : 0;
    const minorVersion =
      typeof router?.['minor_version'] === 'number' ? router['minor_version'] : 0;
    const routerAddress = normalizeTonAddress(record['router_address']);
    if (!router || !routerAddress || majorVersion !== 2) {
      throw new SwapError('unsupported_dex', 'ROUTER_VERSION');
    }
    const allowlist = resolveRouterAllowlist(this.config);
    // Mainnet fails closed: with no reviewed allowlist the router chosen by the API response is
    // never trusted, so swaps are refused rather than routed to an unvetted contract. The
    // canonical EQ… form is attached so the operator can pin exactly that contract.
    if (allowlist.length === 0 && this.config.network === 'mainnet') {
      throw new SwapError('unsupported_dex', 'ROUTER_NOT_ALLOWLISTED', {
        routerAddress: parseTonRouterAddress(routerAddress)?.friendly ?? null,
      });
    }
    if (allowlist.length > 0 && !allowlist.includes(routerAddress)) {
      throw new SwapError('unsupported_dex', 'ROUTER_NOT_ALLOWLISTED', {
        routerAddress: parseTonRouterAddress(routerAddress)?.friendly ?? null,
      });
    }

    const askUnits = readDigits(record['ask_units']);
    const providerMin = readDigits(record['min_ask_units']);
    if (askUnits === null || providerMin === null || askUnits === '0') {
      throw new SwapError('no_route', 'NO_LIQUIDITY');
    }
    // Independent slippage math; take the stricter of the two minima.
    const computedMin = minReceivedRaw(askUnits, request.slippageBps);
    const minReceived = BigInt(computedMin) < BigInt(providerMin) ? computedMin : providerMin;
    if (minReceived === '0') throw new SwapError('no_route', 'MIN_UNITS_ZERO');

    const ptonMasterAddress = normalizeTonAddress(router['pton_master_address']);
    const ptonWalletAddress = normalizeTonAddress(router['pton_wallet_address']);
    const askJettonWalletAddress = normalizeTonAddress(record['ask_jetton_wallet']);
    if (!ptonMasterAddress || !ptonWalletAddress || !askJettonWalletAddress) {
      throw new SwapError('swap_unavailable');
    }
    const gasParams =
      typeof record['gas_params'] === 'object' && record['gas_params'] !== null
        ? (record['gas_params'] as Record<string, unknown>)
        : undefined;

    return {
      network: this.config.network,
      offer: { address: offerAddress, units: request.offerUnits },
      ask: { address: askAddress, units: askUnits, minUnits: minReceived },
      minReceivedRaw: minReceived,
      slippageBps: request.slippageBps,
      priceImpact: readNumber(record['price_impact']),
      swapRate: readNumber(record['swap_rate']),
      providerMinUnits: providerMin,
      feeBps,
      feeUnits: referralAddress ? (readDigits(record['fee_units']) ?? '0') : '0',
      referralAddress,
      router: {
        address: routerAddress,
        majorVersion,
        minorVersion,
        routerType: typeof router['router_type'] === 'string' ? router['router_type'] : '',
        ptonMasterAddress,
        ptonWalletAddress,
        ptonVersion: typeof router['pton_version'] === 'string' ? router['pton_version'] : '',
        poolAddress: normalizeTonAddress(record['pool_address']) ?? '',
      },
      direction: directionOf(request.offerKind, request.askKind),
      offerJettonWalletAddress: offerJettonWallet,
      askJettonWalletAddress,
      gas: {
        gasBudget: readDigits(gasParams?.['gas_budget']),
        forwardGas: readDigits(gasParams?.['forward_gas']),
        estimatedGasConsumption: readDigits(gasParams?.['estimated_gas_consumption']),
      },
      quotedAt: Date.now(),
    };
  }
}

function directionOf(offer: 'native' | 'jetton', ask: 'native' | 'jetton'): SwapDirection {
  if (offer === 'native') return 'ton->jetton';
  if (ask === 'native') return 'jetton->ton';
  return 'jetton->jetton';
}

/**
 * One safe diagnostic line per failed quote. Only enum-ish stages, numeric status/timings and a
 * reason code — never the offer/ask/user addresses or the initData header.
 */
function warnQuoteFailure(stage: string, status: number | null, ms: number, code: string): void {
  const statusText = status === null ? 'none' : String(status);
  console.warn(
    `[api] swap quote failed stage=${stage} status=${statusText} ms=${String(ms)} code=${code}`,
  );
}

/** Accepts the documented `asset_list` plus the alternate keys STON has returned. */
function readAssetList(json: unknown): unknown[] {
  if (typeof json !== 'object' || json === null) return [];
  const record = json as Record<string, unknown>;
  for (const key of ['asset_list', 'assets', 'result', 'items']) {
    const list = record[key];
    if (Array.isArray(list)) return list;
  }
  return [];
}

/** Normalized raw address (or "native"/the raw contract) used for identity and de-duplication. */
function assetKey(asset: SwapAsset): string {
  if (asset.kind === 'native') return 'native';
  return normalizeTonAddress(asset.contractAddress) ?? asset.contractAddress;
}

/** Compact essentials synthesized only when the provider omits them. */
function essentials(network: ServerConfig['network']): SwapAsset[] {
  const list: SwapAsset[] = [
    {
      id: 'native',
      symbol: 'TON',
      name: 'Toncoin',
      decimals: 9,
      kind: 'native',
      contractAddress: NATIVE_TON_ADDRESS,
      imageUrl: null,
      priceUsd: null,
      verified: true,
    },
  ];
  if (network === 'mainnet') {
    list.push({
      id: MAINNET_USDT_ADDRESS,
      symbol: 'USDT',
      name: 'Tether USD',
      decimals: 6,
      kind: 'jetton',
      contractAddress: MAINNET_USDT_ADDRESS,
      imageUrl: null,
      priceUsd: null,
      verified: true,
    });
  }
  return list;
}

/**
 * Filters the provider list to verified, non-deprecated jettons, de-duplicates by address, and
 * puts native TON and (on mainnet) canonical USDT first. Result is capped at MAX_SWAP_ASSETS.
 */
export function normalizeAssetEntries(
  entries: unknown[],
  network: ServerConfig['network'],
): SwapAsset[] {
  const byKey = new Map<string, SwapAsset>();
  const popularity = new Map<string, number>();
  for (const entry of entries) {
    if (typeof entry !== 'object' || entry === null) continue;
    const asset = entry as Record<string, unknown>;
    // Live STON.fi nests symbol/display_name/decimals/image_url under `meta`; older shapes were
    // flat. Read both, preferring `meta`.
    const meta =
      typeof asset['meta'] === 'object' && asset['meta'] !== null
        ? (asset['meta'] as Record<string, unknown>)
        : {};
    const read = (key: string): unknown => meta[key] ?? asset[key];
    const contract = typeof asset['contract_address'] === 'string' ? asset['contract_address'] : '';
    const symbol = typeof read('symbol') === 'string' ? (read('symbol') as string) : '';
    // Decimals have been seen as a numeric string; accept both shapes.
    const decimalsRaw = read('decimals');
    const decimals =
      typeof decimalsRaw === 'number'
        ? decimalsRaw
        : typeof decimalsRaw === 'string' && /^\d{1,2}$/.test(decimalsRaw)
          ? Number.parseInt(decimalsRaw, 10)
          : null;
    const kindRaw = typeof asset['kind'] === 'string' ? asset['kind'].toLowerCase() : '';
    if (!contract || !symbol || decimals === null) continue;
    if (kindRaw !== 'ton' && kindRaw !== 'wton' && kindRaw !== 'jetton') continue;
    // Community/unverified, blacklisted and deprecated listings never reach the selector.
    const tags = Array.isArray(asset['tags'])
      ? asset['tags']
          .filter((tag): tag is string => typeof tag === 'string')
          .map((t) => t.toLowerCase())
      : [];
    if (asset['community'] === true || tags.includes('community')) continue;
    if (
      asset['blacklisted'] === true ||
      asset['deprecated'] === true ||
      tags.includes('blacklisted') ||
      tags.includes('deprecated')
    ) {
      continue;
    }
    const displayName = read('display_name');
    const name = typeof displayName === 'string' && displayName !== '' ? displayName : symbol;
    const imageRaw = read('image_url');
    const imageUrl = typeof imageRaw === 'string' ? imageRaw : null;
    const priceUsd = readNumber(asset['dex_price_usd']);
    const isNative = kindRaw === 'ton';
    const candidate: SwapAsset = {
      id: isNative ? 'native' : contract,
      symbol,
      name,
      decimals,
      kind: isNative ? 'native' : 'jetton',
      contractAddress: contract,
      imageUrl,
      priceUsd,
      verified: true,
    };
    const key = assetKey(candidate);
    if (!byKey.has(key)) {
      byKey.set(key, candidate);
      popularity.set(key, readNumber(asset['popularity_index']) ?? 0);
    }
  }

  const result: SwapAsset[] = [];
  for (const essential of essentials(network)) {
    const key = assetKey(essential);
    result.push(byKey.get(key) ?? essential);
    byKey.delete(key);
  }
  // Popular (high-liquidity) listings first, then alphabetical for stability.
  const rest = [...byKey.values()].sort(
    (a, b) =>
      (popularity.get(assetKey(b)) ?? 0) - (popularity.get(assetKey(a)) ?? 0) ||
      a.symbol.localeCompare(b.symbol),
  );
  // The essentials (native + USDT) already occupy the first slots.
  return [...result, ...rest].slice(0, MAX_SWAP_ASSETS);
}

/** Appends jettons the user holds without duplicating or displacing the essentials. */
export function mergeHeldAssets(base: SwapAsset[], held: SwapAsset[]): SwapAsset[] {
  const seen = new Set(base.map(assetKey));
  const extra: SwapAsset[] = [];
  for (const asset of held) {
    const key = assetKey(asset);
    if (seen.has(key)) continue;
    seen.add(key);
    extra.push(asset);
  }
  return extra.length === 0 ? base : [...base, ...extra];
}

function readDigits(value: unknown): string | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  if (typeof value === 'string' && /^\d+$/.test(value)) return value;
  return null;
}

function readNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

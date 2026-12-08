/**
 * Same-origin client for the read proxy. The Mini App never sees provider API keys: it calls
 * `/api/ton/*` only, so CSP `connect-src` stays 'self'.
 */
import type { TonActivityItem, TonNetwork, TonPortfolio } from '@onezerowallet/chain-ton';
import { getTelegramInitData } from '../telegram/init-data';

export type TonApiErrorCode =
  | 'invalid_address'
  | 'offline'
  | 'bad_response'
  /** No pool/route for this pair — a normal answer, not an outage. */
  | 'no_route'
  /** The provider chose a router this build will not sign for (operator allowlist). */
  | 'unsupported_dex'
  /** The pair/amount failed server-side validation (e.g. an unsupported asset pair). */
  | 'invalid_request'
  /** Provider or simulation unavailable. */
  | 'swap_unavailable';

export class TonApiError extends Error {
  readonly code: TonApiErrorCode;
  /** Short, sanitized server-side reason (e.g. `NO_LIQUIDITY`), safe to show the user. */
  readonly reason: string | null;

  constructor(code: TonApiErrorCode, reason: string | null = null) {
    super(code);
    this.name = 'TonApiError';
    this.code = code;
    this.reason = reason;
  }
}

export interface WalletStatePayload {
  address: string;
  network: TonNetwork;
  status: 'uninit' | 'active' | 'frozen' | 'nonexist';
  seqno: number;
  balanceRaw: string;
  source: 'toncenter' | 'tonapi';
}

export interface EmulationPayload {
  ok: boolean;
  estimatedFeeRaw: string;
  balanceChanges: Array<{ assetId: string; symbol: string; deltaRaw: string; decimals: number }>;
  warnings: string[];
  willBounce: boolean;
  exitCode?: number | undefined;
}

export interface BroadcastPayload {
  messageHash: { hex: string; base64: string };
}

export interface SwapAssetPayload {
  id: string;
  symbol: string;
  name: string;
  decimals: number;
  kind: 'native' | 'jetton';
  contractAddress: string;
  imageUrl: string | null;
  /** Provider-supplied USD price when available; never guessed. */
  priceUsd?: number | null | undefined;
  verified: boolean;
}

export interface SwapQuoteRequestPayload {
  network: TonNetwork;
  offerAsset: string;
  askAsset: string;
  offerKind: 'native' | 'jetton';
  askKind: 'native' | 'jetton';
  offerUnits: string;
  slippageBps: number;
  userAddress: string;
  offerJettonWallet?: string | undefined;
}

export interface SwapQuotePayload {
  network: TonNetwork;
  offer: { address: string; units: string };
  ask: { address: string; units: string; minUnits: string };
  minReceivedRaw: string;
  slippageBps: number;
  priceImpact: number | null;
  swapRate: number | null;
  providerMinUnits: string;
  feeBps: number;
  feeUnits: string;
  referralAddress: string | null;
  router: {
    address: string;
    majorVersion: number;
    minorVersion: number;
    routerType: string;
    ptonMasterAddress: string;
    ptonWalletAddress: string;
    ptonVersion: string;
    poolAddress: string;
  };
  direction: 'ton->jetton' | 'jetton->ton' | 'jetton->jetton';
  offerJettonWalletAddress: string | null;
  askJettonWalletAddress: string;
  gas: {
    gasBudget: string | null;
    forwardGas: string | null;
    estimatedGasConsumption: string | null;
  };
  quotedAt: number;
}

export interface StakingInfoPayload {
  network: TonNetwork;
  poolAddress: string;
  tsTonMasterAddress: string;
  tsTonSymbol: string;
  tsTonDecimals: number;
  apy: number;
  tvlRaw: string;
  stakers: number;
  instantLiquidityRaw: string;
  exchangeRate: number;
  verified: boolean;
  updatedAt: number;
}

export interface TonSwapApi {
  getSwapAssets(
    network: TonNetwork,
    options?: { address?: string | undefined; signal?: AbortSignal | undefined },
  ): Promise<SwapAssetPayload[]>;
  getSwapQuote(request: SwapQuoteRequestPayload, signal?: AbortSignal): Promise<SwapQuotePayload>;
}

export interface TonStakeApi {
  getStakingInfo(network: TonNetwork, signal?: AbortSignal): Promise<StakingInfoPayload>;
}

export interface TonWriteApi {
  getWalletState(
    address: string,
    network: TonNetwork,
    signal?: AbortSignal,
  ): Promise<WalletStatePayload>;
  emulate(boc: string, network: TonNetwork, signal?: AbortSignal): Promise<EmulationPayload>;
  broadcast(boc: string, network: TonNetwork, signal?: AbortSignal): Promise<BroadcastPayload>;
}

export interface TonReadApi {
  getPortfolio(address: string, network: TonNetwork, signal?: AbortSignal): Promise<TonPortfolio>;
  getActivity(
    address: string,
    network: TonNetwork,
    limit: number,
    signal?: AbortSignal,
  ): Promise<TonActivityItem[]>;
  /** Resolve `name.ton` to a raw address, or null when it is not a wallet record. */
  resolveDns?(domain: string, network: TonNetwork, signal?: AbortSignal): Promise<string | null>;
}

type FetchLike = (
  input: string,
  init?: {
    method?: string | undefined;
    headers?: Record<string, string> | undefined;
    body?: string | undefined;
    signal?: AbortSignal | undefined;
  },
) => Promise<Response>;

/**
 * Telegram `initData` header value, or nothing outside Telegram / before injection. Resolves the
 * injected WebApp value first, then the raw `tgWebAppData` captured at boot from the launch URL.
 */
function telegramInitData(): Record<string, string> {
  const initData = getTelegramInitData();
  return initData !== null ? { 'x-telegram-init-data': initData } : {};
}

async function readJson(url: string, fetchImpl: FetchLike, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  const headers = telegramInitData();
  try {
    response = await fetchImpl(url, {
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
      ...(signal ? { signal } : {}),
    });
  } catch {
    throw new TonApiError('offline');
  }
  if (!response.ok) throw new TonApiError('offline');
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new TonApiError('bad_response');
  }
}

/**
 * Reads the server's non-secret `error` code and short `reason` from a failed JSON response.
 * Both are enum-ish server values (never provider payloads, addresses or keys).
 */
async function responseError(
  response: Response,
): Promise<{ code: string | null; reason: string | null }> {
  try {
    const body: unknown = await response.json();
    if (typeof body !== 'object' || body === null) return { code: null, reason: null };
    const record = body as { error?: unknown; reason?: unknown };
    return {
      code: typeof record.error === 'string' ? record.error : null,
      reason: typeof record.reason === 'string' ? record.reason : null,
    };
  } catch {
    return { code: null, reason: null };
  }
}

async function postJson(
  url: string,
  body: unknown,
  fetchImpl: FetchLike,
  signal?: AbortSignal,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...telegramInitData() },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
  } catch {
    throw new TonApiError('offline');
  }
  if (!response.ok) {
    const { code, reason } = await responseError(response);
    if (
      code === 'no_route' ||
      code === 'unsupported_dex' ||
      code === 'swap_unavailable' ||
      code === 'invalid_request'
    ) {
      throw new TonApiError(code, reason);
    }
    throw new TonApiError('offline');
  }
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new TonApiError('bad_response');
  }
}

function isPortfolio(value: unknown): value is TonPortfolio {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as { assets?: unknown }).assets)
  );
}

/** Fresh staking metrics are cheap to keep for a minute. */
const STAKING_OK_TTL_MS = 60_000;
/** A 503 (pool metrics unavailable) is backed off for five minutes instead of retried. */
const STAKING_FAILURE_TTL_MS = 5 * 60_000;

export function createTonReadApi(
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): TonReadApi & TonWriteApi & TonSwapApi & TonStakeApi {
  // Per-client cache so background refreshes (and the Home APY pill) cannot hammer a 503.
  const stakingCache = new Map<TonNetwork, { at: number; value: StakingInfoPayload | null }>();
  return {
    async getPortfolio(address, network, signal) {
      const query = new URLSearchParams({ address, network }).toString();
      const json = await readJson(`/api/ton/portfolio?${query}`, fetchImpl, signal);
      if (!isPortfolio(json)) throw new TonApiError('bad_response');
      return json;
    },
    async getActivity(address, network, limit, signal) {
      const query = new URLSearchParams({
        address,
        network,
        limit: String(limit),
      }).toString();
      const json = await readJson(`/api/ton/activity?${query}`, fetchImpl, signal);
      const items = (json as { items?: unknown }).items;
      if (!Array.isArray(items)) throw new TonApiError('bad_response');
      return items as TonActivityItem[];
    },
    async resolveDns(domain, network, signal) {
      const query = new URLSearchParams({ domain, network }).toString();
      let response: Response;
      try {
        response = await fetchImpl(`/api/ton/dns?${query}`, { ...(signal ? { signal } : {}) });
      } catch {
        throw new TonApiError('offline');
      }
      if (response.status === 404) return null;
      if (!response.ok) throw new TonApiError('offline');
      try {
        const json = (await response.json()) as { address?: unknown };
        return typeof json.address === 'string' && json.address.length > 0 ? json.address : null;
      } catch {
        throw new TonApiError('bad_response');
      }
    },
    async getWalletState(address, network, signal) {
      const query = new URLSearchParams({ address, network }).toString();
      return (await readJson(
        `/api/ton/wallet-state?${query}`,
        fetchImpl,
        signal,
      )) as WalletStatePayload;
    },
    async emulate(boc, network, signal) {
      const json = await postJson('/api/ton/emulate', { boc, network }, fetchImpl, signal);
      return json as EmulationPayload;
    },
    async broadcast(boc, network, signal) {
      const json = await postJson('/api/ton/broadcast', { boc, network }, fetchImpl, signal);
      return json as BroadcastPayload;
    },
    async getSwapAssets(network, options) {
      const params = new URLSearchParams({ network });
      if (options?.address) params.set('address', options.address);
      const json = await readJson(
        `/api/ton/swap/assets?${params.toString()}`,
        fetchImpl,
        options?.signal,
      );
      const assets = (json as { assets?: unknown }).assets;
      if (!Array.isArray(assets)) throw new TonApiError('bad_response');
      return assets as SwapAssetPayload[];
    },
    async getSwapQuote(request, signal) {
      const json = await postJson('/api/ton/swap/quote', request, fetchImpl, signal);
      if (typeof json !== 'object' || json === null || !('minReceivedRaw' in json)) {
        throw new TonApiError('bad_response');
      }
      return json as SwapQuotePayload;
    },
    async getStakingInfo(network, signal) {
      const cached = stakingCache.get(network);
      if (cached !== undefined) {
        const ttl = cached.value === null ? STAKING_FAILURE_TTL_MS : STAKING_OK_TTL_MS;
        if (Date.now() - cached.at < ttl) {
          if (cached.value === null) throw new TonApiError('offline');
          return cached.value;
        }
      }
      try {
        const query = new URLSearchParams({ network }).toString();
        const json = await readJson(`/api/ton/staking/info?${query}`, fetchImpl, signal);
        if (typeof json !== 'object' || json === null || !('exchangeRate' in json)) {
          throw new TonApiError('bad_response');
        }
        const value = json as StakingInfoPayload;
        stakingCache.set(network, { at: Date.now(), value });
        return value;
      } catch (error) {
        // Aborts are not failures: never poison the cache for a cancelled request.
        if (
          !(error instanceof TonApiError) ||
          error.code !== 'offline' ||
          signal?.aborted !== true
        ) {
          stakingCache.set(network, { at: Date.now(), value: null });
        }
        throw error;
      }
    },
  };
}

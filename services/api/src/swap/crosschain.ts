/**
 * Cross-chain swap orchestrator.
 *
 * Providers are tried in a fixed order — ChangeNOW → SimpleSwap → Changelly — so a paused pair at
 * one provider rolls over to the next configured provider for a direct 1-hop quote. If every
 * direct provider reports `pair_unavailable` for `A → B` (and neither side is USDT), the
 * orchestrator computes a 2-leg bridge route `A → USDT → B`, combining both legs into one quote
 * (`routeType: 'two_leg'`, `bridgeAsset: 'USDT'`).
 *
 * The wallet never holds user funds: the provider returns a deposit address (`payinAddress`) and
 * optional memo/tag (`payinExtraId`); the client signs and broadcasts the source-chain transfer
 * through its own ChainAdapter. Quotes and orders are created server-side so provider keys and RPC
 * traffic never reach the browser.
 */
import { z } from 'zod';
import { formatUnits, parseUnits } from '@onezerowallet/chain-evm';
import { normalizeTokenSymbol } from '@onezerowallet/chain-ton';
import { cached, TTL } from '../ton/cache.js';
import { findSwapAsset, type SwapAssetConfig } from './assets.js';
import { isValidAddressForChain } from './address.js';
import {
  changeNowCreate,
  changeNowMinAmount,
  changeNowQuote,
  DEFAULT_CHANGENOW_API_BASE,
  MIN_AMOUNT_TIMEOUT_MS,
} from './changenow.js';
import { changellyCreate, changellyQuote, DEFAULT_CHANGELLY_API_BASE } from './changelly.js';
import {
  DEFAULT_SIMPLESWAP_API_BASE,
  simpleSwapCreate,
  simpleSwapMinAmount,
  simpleSwapQuote,
} from './simpleswap.js';
import {
  classifySwapRejection,
  CrossSwapError,
  isCrossSwapClientError,
  readProviderMinAmount,
  type CrossSwapErrorCode,
  type CrossSwapErrorDetails,
} from './swap-error.js';
import {
  PROVIDER_ORDER,
  type CrossSwapProviderId,
  type ProviderCreateInput,
  type ProviderOrder,
  type ProviderQuote,
  type ProviderQuoteInput,
} from './provider-types.js';
import type { FetchLike } from '../ton/http.js';

export { CrossSwapError, isCrossSwapClientError, classifySwapRejection, readProviderMinAmount };
export type { CrossSwapErrorCode, CrossSwapErrorDetails };
export { MIN_AMOUNT_TIMEOUT_MS };

export const DEFAULT_CROSS_SWAP_API_BASE = DEFAULT_CHANGENOW_API_BASE;

export interface CrossSwapConfig {
  /** ChangeNOW API base, e.g. https://api.changenow.io */
  apiBase: string;
  /** ChangeNOW integrator key. Unset means ChangeNOW is skipped (fail closed per provider). */
  apiKey?: string | undefined;
  priceApiBase?: string | undefined;
  /** SimpleSwap v3 base. Defaults to the public API when a key is present. */
  simpleSwapBase?: string | undefined;
  /** SimpleSwap key. Unset means SimpleSwap is skipped gracefully. */
  simpleSwapApiKey?: string | undefined;
  /** Changelly v2 base. */
  changellyBase?: string | undefined;
  /** Changelly public key (paired with `changellyPrivateKey`); either missing skips Changelly. */
  changellyApiKey?: string | undefined;
  changellyPrivateKey?: string | undefined;
}

function optionalUrl(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  return z.url().safeParse(value).success ? value : undefined;
}

function optionalSecret(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  return value ? value : undefined;
}

export function loadCrossSwapConfig(
  env: Record<string, string | undefined> = process.env,
): CrossSwapConfig {
  const config: CrossSwapConfig = {
    apiBase: (optionalUrl(env['SWAP_API_BASE']) ?? DEFAULT_CROSS_SWAP_API_BASE).replace(/\/+$/, ''),
    simpleSwapBase: (
      optionalUrl(env['SIMPLESWAP_API_BASE']) ?? DEFAULT_SIMPLESWAP_API_BASE
    ).replace(/\/+$/, ''),
    changellyBase: (optionalUrl(env['CHANGELLY_API_BASE']) ?? DEFAULT_CHANGELLY_API_BASE).replace(
      /\/+$/,
      '',
    ),
  };
  const apiKey = optionalSecret(env['SWAP_API_KEY']);
  if (apiKey) config.apiKey = apiKey;
  const simpleSwapApiKey = optionalSecret(env['SIMPLESWAP_API_KEY']);
  if (simpleSwapApiKey) config.simpleSwapApiKey = simpleSwapApiKey;
  const changellyApiKey = optionalSecret(env['CHANGELLY_API_KEY']);
  const changellyPrivateKey = optionalSecret(env['CHANGELLY_PRIVATE_KEY']);
  if (changellyApiKey) config.changellyApiKey = changellyApiKey;
  if (changellyPrivateKey) config.changellyPrivateKey = changellyPrivateKey;
  return config;
}

export interface CrossSwapQuoteRequest {
  fromAsset: string;
  toAsset: string;
  /** Source amount in smallest units (decimal string). */
  fromAmountRaw: string;
}

/** One leg of a (possibly 2-leg) route. */
export interface CrossSwapQuoteLeg {
  provider: CrossSwapProviderId;
  fromAsset: SwapAssetConfig;
  toAsset: SwapAssetConfig;
  fromAmountRaw: string;
  toAmountRaw: string;
  toAmount: string;
  minAmountRaw: string | null;
  networkFeeRaw: string | null;
  estimatedTimeSeconds: number | null;
}

export interface CrossSwapQuote {
  /** Provider that completes the final delivery (leg 2 for a 2-leg route). */
  provider: CrossSwapProviderId;
  /** `direct` = one provider hop; `two_leg` = A → USDT → B. */
  routeType: 'direct' | 'two_leg';
  /** Present only for 2-leg routes. */
  bridgeAsset?: 'USDT' | undefined;
  fromAsset: SwapAssetConfig;
  toAsset: SwapAssetConfig;
  fromAmountRaw: string;
  toAmountRaw: string;
  /** Human-readable output amount. */
  toAmount: string;
  /** Provider minimum, in source smallest units. */
  minAmountRaw: string | null;
  /** Output per input unit (major units). */
  rate: number;
  estimatedTimeSeconds: number | null;
  /** Provider-reported network fee in source smallest units, when supplied (sum of both legs). */
  networkFeeRaw: string | null;
  updatedAt: number;
  /** Both legs for a 2-leg route (absent for direct routes). */
  legs?: CrossSwapQuoteLeg[] | undefined;
}

export interface CrossSwapCreateRequest extends CrossSwapQuoteRequest {
  payoutAddress: string;
  refundAddress?: string | undefined;
  /** Preferred provider for a direct order (e.g. the one the quote came from). */
  provider?: CrossSwapProviderId | undefined;
  /** Force/allow a 2-leg route. Omitted = automatic. */
  routeType?: 'direct' | 'two_leg' | undefined;
  /** User's own USDT address on the bridge chain (leg-1 payout, leg-2 source). */
  bridgeAddress?: string | undefined;
}

export interface CrossSwapOrderLeg {
  provider: CrossSwapProviderId;
  id: string;
  fromAsset: SwapAssetConfig;
  toAsset: SwapAssetConfig;
  fromAmountRaw: string;
  payinAddress: string;
  payinExtraId: string | null;
  status: string;
}

export interface CrossSwapOrder {
  provider: CrossSwapProviderId;
  routeType: 'direct' | 'two_leg';
  bridgeAsset?: 'USDT' | undefined;
  /** Composite id for 2-leg routes (`leg1Id+leg2Id`); the leg-1 id for direct routes. */
  id: string;
  fromAsset: SwapAssetConfig;
  toAsset: SwapAssetConfig;
  fromAmountRaw: string;
  payinAddress: string;
  payinExtraId: string | null;
  payoutAddress: string;
  status: string;
  createdAt: number;
  /** Both orders for a 2-leg route (absent for direct routes). */
  legs?: CrossSwapOrderLeg[] | undefined;
}

export interface CrossSwapOptions {
  config: CrossSwapConfig;
  fetchImpl?: FetchLike | undefined;
  now?: (() => number) | undefined;
  signal?: AbortSignal | undefined;
}

function requireAsset(id: string, role: 'from' | 'to'): SwapAssetConfig {
  const asset = findSwapAsset(id);
  if (!asset) throw new CrossSwapError('invalid_request', `unknown_${role}_asset`);
  return asset;
}

function majorAmount(raw: string, asset: SwapAssetConfig): string {
  if (!/^\d+$/.test(raw) || BigInt(raw) <= 0n) {
    throw new CrossSwapError('invalid_request', 'invalid_amount');
  }
  return formatUnits(BigInt(raw), asset.decimals);
}

/**
 * True for Tether on any chain. STON.fi/TonAPI label the TON jetton `USD₮` (U+20AE), so the
 * symbol is normalized before comparing — otherwise `USD₮ · ton` is not recognized as USDT and
 * the 2-leg bridge never engages.
 */
function isUsdt(asset: SwapAssetConfig): boolean {
  return normalizeTokenSymbol(asset.symbol) === 'USDT';
}

function isPaused(error: unknown): error is CrossSwapError {
  return error instanceof CrossSwapError && error.code === 'pair_unavailable';
}

/**
 * A quote that produced no route rather than an outage: a paused pair, a provider answering with
 * an empty amount (`no_quote`), or an amount-too-small rejection with no bound to show. These are
 * the cases where the USDT hub and the provider-minimum lookup can still help.
 */
function isNoQuote(error: unknown): error is CrossSwapError {
  if (!(error instanceof CrossSwapError)) return false;
  if (error.code === 'pair_unavailable') return true;
  if (error.code === 'amount_too_small') return error.details.minAmount === undefined;
  return error.code === 'swap_unavailable' && error.reason === 'no_quote';
}

// ------------------------------------------------------------------ provider selection

interface ProviderHandle {
  id: CrossSwapProviderId;
  quote: (input: ProviderQuoteInput, options: CrossSwapOptions) => Promise<ProviderQuote>;
  create: (input: ProviderCreateInput, options: CrossSwapOptions) => Promise<ProviderOrder>;
  /** Best-effort provider minimum for the pair, in SOURCE major units (null when unavailable). */
  minAmount?:
    ((input: ProviderQuoteInput, options: CrossSwapOptions) => Promise<string | null>) | undefined;
}

function providerConfigured(config: CrossSwapConfig, id: CrossSwapProviderId): boolean {
  if (id === 'changenow') return typeof config.apiKey === 'string' && config.apiKey !== '';
  if (id === 'simpleswap') {
    return typeof config.simpleSwapApiKey === 'string' && config.simpleSwapApiKey !== '';
  }
  return (
    typeof config.changellyApiKey === 'string' &&
    config.changellyApiKey !== '' &&
    typeof config.changellyPrivateKey === 'string' &&
    config.changellyPrivateKey !== ''
  );
}

function providerHandle(config: CrossSwapConfig, id: CrossSwapProviderId): ProviderHandle {
  if (id === 'changenow') {
    return {
      id,
      minAmount: (input, options) =>
        changeNowMinAmount(
          input.from,
          input.to,
          { base: config.apiBase, apiKey: config.apiKey ?? '' },
          { fetchImpl: options.fetchImpl, signal: options.signal },
        ),
      quote: (input, options) =>
        changeNowQuote(
          input,
          { base: config.apiBase, apiKey: config.apiKey ?? '' },
          { fetchImpl: options.fetchImpl, signal: options.signal },
        ),
      create: (input, options) =>
        changeNowCreate(
          input,
          { base: config.apiBase, apiKey: config.apiKey ?? '' },
          { fetchImpl: options.fetchImpl, signal: options.signal },
        ),
    };
  }
  if (id === 'simpleswap') {
    return {
      id,
      minAmount: (input, options) =>
        simpleSwapMinAmount(
          input.from,
          {
            base: config.simpleSwapBase ?? DEFAULT_SIMPLESWAP_API_BASE,
            apiKey: config.simpleSwapApiKey ?? '',
          },
          { fetchImpl: options.fetchImpl, signal: options.signal },
        ),
      quote: (input, options) =>
        simpleSwapQuote(
          input,
          {
            base: config.simpleSwapBase ?? DEFAULT_SIMPLESWAP_API_BASE,
            apiKey: config.simpleSwapApiKey ?? '',
          },
          { fetchImpl: options.fetchImpl, signal: options.signal },
        ),
      create: (input, options) =>
        simpleSwapCreate(
          input,
          {
            base: config.simpleSwapBase ?? DEFAULT_SIMPLESWAP_API_BASE,
            apiKey: config.simpleSwapApiKey ?? '',
          },
          { fetchImpl: options.fetchImpl, signal: options.signal },
        ),
    };
  }
  return {
    id,
    quote: (input, options) =>
      changellyQuote(
        input,
        {
          base: config.changellyBase ?? DEFAULT_CHANGELLY_API_BASE,
          apiKey: config.changellyApiKey ?? '',
          privateKey: config.changellyPrivateKey ?? '',
        },
        { fetchImpl: options.fetchImpl, signal: options.signal },
      ),
    create: (input, options) =>
      changellyCreate(
        input,
        {
          base: config.changellyBase ?? DEFAULT_CHANGELLY_API_BASE,
          apiKey: config.changellyApiKey ?? '',
          privateKey: config.changellyPrivateKey ?? '',
        },
        { fetchImpl: options.fetchImpl, signal: options.signal },
      ),
  };
}

/** Configured providers in cascade order, optionally with a preferred provider first. */
function configuredProviders(
  config: CrossSwapConfig,
  preferred?: CrossSwapProviderId,
): ProviderHandle[] {
  const order = preferred
    ? [preferred, ...PROVIDER_ORDER.filter((id) => id !== preferred)]
    : [...PROVIDER_ORDER];
  return order
    .filter((id) => providerConfigured(config, id))
    .map((id) => providerHandle(config, id));
}

function ensureAnyConfigured(config: CrossSwapConfig): void {
  if (!PROVIDER_ORDER.some((id) => providerConfigured(config, id))) {
    throw new CrossSwapError('swap_unavailable', 'not_configured');
  }
}

// ------------------------------------------------------------------ quote

function computeRate(
  fromAmountRaw: string,
  from: SwapAssetConfig,
  toAmountRaw: string,
  to: SwapAssetConfig,
): number {
  const fromMajor = Number(formatUnits(BigInt(fromAmountRaw), from.decimals));
  const toMajor = Number(formatUnits(BigInt(toAmountRaw), to.decimals));
  return fromMajor > 0 ? toMajor / fromMajor : 0;
}

/**
 * Direct 1-hop quote, cascading across configured providers. A `pair_unavailable` (or an outage)
 * at one provider moves to the next; actionable amount errors stop immediately.
 */
async function directQuote(
  from: SwapAssetConfig,
  to: SwapAssetConfig,
  fromAmountRaw: string,
  options: CrossSwapOptions,
  preferred?: CrossSwapProviderId,
): Promise<CrossSwapQuote> {
  const handles = configuredProviders(options.config, preferred);
  let lastError: CrossSwapError | null = null;
  for (const handle of handles) {
    try {
      const quote = await handle.quote({ from, to, fromAmountRaw }, options);
      return {
        provider: quote.provider,
        routeType: 'direct',
        fromAsset: from,
        toAsset: to,
        fromAmountRaw,
        toAmountRaw: quote.toAmountRaw,
        toAmount: quote.toAmount,
        minAmountRaw: quote.minAmountRaw,
        rate: computeRate(fromAmountRaw, from, quote.toAmountRaw, to),
        estimatedTimeSeconds: quote.estimatedTimeSeconds,
        networkFeeRaw: quote.networkFeeRaw,
        updatedAt: (options.now ?? Date.now)(),
      };
    } catch (error) {
      if (error instanceof CrossSwapError) {
        // Continue on a paused pair or a provider outage; stop on actionable amount errors.
        if (error.code === 'pair_unavailable' || error.code === 'swap_unavailable') {
          lastError = error;
          continue;
        }
        throw error;
      }
      throw error;
    }
  }
  throw lastError ?? new CrossSwapError('pair_unavailable', 'pair_unavailable');
}

/**
 * Universal USDT hubs: TRC-20 and BEP-20 Tether carry the deepest cross-chain liquidity and the
 * lowest provider minimums, so they are the default bridge for every non-TON source.
 */
const USDT_HUB_IDS = [
  'tron:usdt',
  // BEP-20 Tether lives under `evm:bsc:<address>` in the registry (the bare `evm:<address>`
  // form is Ethereum); the wrong prefix silently skipped this hub before.
  'evm:bsc:0x55d398326f99059ff775485246999027b3197955',
] as const;

/** Remaining USDT networks, used after the hubs (the sell chain's own USDT first for TON). */
const OTHER_USDT_IDS = [
  'ton:usdt',
  'sol:es9vmfrzacermjfrf4h2fyd4kconky11mccce8benwnyb',
  'evm:0xdac17f958d2ee523a2206206994597c13d831ec7',
] as const;

/**
 * Bridge candidates for a source asset, best first.
 *
 * A TON source keeps its own cheapest `TON → USDT` hop first (unchanged behaviour); every other
 * source starts with the universal TRON/BSC hubs. Candidates equal to the sell asset are skipped
 * by the caller (the redundant `USDT → USDT` leg).
 */
function bridgeCandidatesFor(from: SwapAssetConfig): readonly string[] {
  return from.chain === 'ton'
    ? ['ton:usdt', ...USDT_HUB_IDS, ...OTHER_USDT_IDS]
    : [...USDT_HUB_IDS, ...OTHER_USDT_IDS];
}

/** Add a leg's provider fee (already in source units) into a running total. */
function addRaw(a: bigint | null, b: bigint | null): bigint | null {
  if (a === null) return b;
  if (b === null) return a;
  return a + b;
}

/**
 * Compute `A → USDT → B` when every direct provider is paused.
 *
 * The unified quote reports the final leg's output, the first leg's minimum (in source units), and
 * a summed fee estimate. Each leg is quoted through the same provider cascade.
 */
async function twoLegQuote(
  from: SwapAssetConfig,
  to: SwapAssetConfig,
  fromAmountRaw: string,
  options: CrossSwapOptions,
  directError: CrossSwapError | null,
): Promise<CrossSwapQuote> {
  // A USDT destination needs no USDT bridge. A USDT *source* is fine: the redundant
  // `USDT → USDT` leg 1 is skipped below (a bridge equal to the sell asset is never quoted),
  // so `USD₮ · ton → X` still bridges through a different USDT network.
  if (isUsdt(to)) {
    throw directError ?? new CrossSwapError('pair_unavailable', 'pair_unavailable');
  }
  let lastError = directError;
  for (const bridgeId of bridgeCandidatesFor(from)) {
    const bridge = findSwapAsset(bridgeId);
    // `bridge.id === from.id` is the redundant USDT → USDT leg 1: skip it, never quote a hop
    // to the very asset being sold.
    if (!bridge || bridge.id === from.id || bridge.id === to.id) continue;
    try {
      const leg1 = await directQuote(from, bridge, fromAmountRaw, options);
      const leg2 = await directQuote(bridge, to, leg1.toAmountRaw, options);
      const leg1Fee = leg1.networkFeeRaw !== null ? BigInt(leg1.networkFeeRaw) : null;
      // Convert the leg-2 fee (USDT units) back into source units through leg 1's rate.
      const leg2Fee =
        leg2.networkFeeRaw !== null && leg1.rate > 0
          ? BigInt(Math.round(Number(leg2.networkFeeRaw) / leg1.rate))
          : null;
      const totalFee = addRaw(leg1Fee, leg2Fee);
      return {
        provider: leg2.provider,
        routeType: 'two_leg',
        bridgeAsset: 'USDT',
        fromAsset: from,
        toAsset: to,
        fromAmountRaw,
        toAmountRaw: leg2.toAmountRaw,
        toAmount: leg2.toAmount,
        minAmountRaw: leg1.minAmountRaw,
        rate: computeRate(fromAmountRaw, from, leg2.toAmountRaw, to),
        estimatedTimeSeconds:
          leg1.estimatedTimeSeconds !== null && leg2.estimatedTimeSeconds !== null
            ? leg1.estimatedTimeSeconds + leg2.estimatedTimeSeconds
            : null,
        networkFeeRaw: totalFee === null ? null : totalFee.toString(),
        updatedAt: (options.now ?? Date.now)(),
        legs: [toQuoteLeg(leg1), toQuoteLeg(leg2)],
      };
    } catch (error) {
      if (error instanceof CrossSwapError) {
        lastError = error;
        continue;
      }
      throw error;
    }
  }
  throw lastError ?? new CrossSwapError('pair_unavailable', 'pair_unavailable');
}

function toQuoteLeg(quote: CrossSwapQuote): CrossSwapQuoteLeg {
  return {
    provider: quote.provider,
    fromAsset: quote.fromAsset,
    toAsset: quote.toAsset,
    fromAmountRaw: quote.fromAmountRaw,
    toAmountRaw: quote.toAmountRaw,
    toAmount: quote.toAmount,
    minAmountRaw: quote.minAmountRaw,
    networkFeeRaw: quote.networkFeeRaw,
    estimatedTimeSeconds: quote.estimatedTimeSeconds,
  };
}

/**
 * Turn a paused/no-quote pair into an actionable `amount_too_small` when the providers publish a
 * minimum above the requested amount.
 *
 * A dust-sized request (e.g. `0.804 TON -> USDT · ethereum`) is often rejected as
 * `pair_is_inactive` with no `minAmount`. Asking `/min-amount` (ChangeNOW) and the SimpleSwap
 * currency limits gives the exact bound, which the Trade UI renders with a "Use min" chip.
 * When the amount is already above the resolved minimum the pair is genuinely paused, so the
 * original error is kept (the UI then shows the paused/too-small guidance).
 */
async function withResolvedMinimum(
  from: SwapAssetConfig,
  to: SwapAssetConfig,
  fromAmountRaw: string,
  options: CrossSwapOptions,
  error: CrossSwapError | null,
): Promise<CrossSwapError> {
  const fallback = error ?? new CrossSwapError('pair_unavailable', 'pair_unavailable');
  if (!isNoQuote(fallback)) return fallback;
  const requested = Number(majorAmount(fromAmountRaw, from));
  for (const handle of configuredProviders(options.config)) {
    if (!handle.minAmount) continue;
    let minimum: string | null;
    try {
      minimum = await handle.minAmount({ from, to, fromAmountRaw }, options);
    } catch {
      continue;
    }
    if (minimum === null) continue;
    const minimumValue = Number(minimum);
    if (!Number.isFinite(minimumValue) || minimumValue <= 0) continue;
    if (!Number.isFinite(requested) || requested < minimumValue) {
      return new CrossSwapError('amount_too_small', 'amount_too_small', { minAmount: minimum });
    }
    // Above this provider's minimum: the pair itself is unavailable.
    return new CrossSwapError('pair_unavailable', 'pair_unavailable');
  }
  return fallback;
}

export async function getCrossSwapQuote(
  request: CrossSwapQuoteRequest,
  options: CrossSwapOptions,
): Promise<CrossSwapQuote> {
  ensureAnyConfigured(options.config);
  const from = requireAsset(request.fromAsset, 'from');
  const to = requireAsset(request.toAsset, 'to');
  if (from.id === to.id) throw new CrossSwapError('invalid_request', 'same_asset');
  majorAmount(request.fromAmountRaw, from);
  const now = options.now ?? Date.now;

  const run = async (): Promise<CrossSwapQuote> => {
    let directError: CrossSwapError | null = null;
    try {
      return await directQuote(from, to, request.fromAmountRaw, options);
    } catch (error) {
      if (!isNoQuote(error)) throw error;
      directError = error;
    }
    // Every direct provider produced no route: try the automated 2-leg route via the USDT hubs.
    try {
      return await twoLegQuote(from, to, request.fromAmountRaw, options, directError);
    } catch (error) {
      if (!isNoQuote(error)) throw error;
      directError = error;
    }
    // Still nothing: ask the providers for this pair's minimum so the UI can say exactly how
    // much is required ("Minimum swap amount is ~X") instead of a vague "no quote".
    throw await withResolvedMinimum(from, to, request.fromAmountRaw, options, directError);
  };

  // Never cache when a fetch implementation is injected (tests / deterministic callers).
  if (options.fetchImpl !== undefined) return run();
  return cached(`swap:quote:${from.id}:${to.id}:${request.fromAmountRaw}`, TTL.priceMs, run, now);
}

// ------------------------------------------------------------------ order creation

async function directCreate(
  input: ProviderCreateInput,
  options: CrossSwapOptions,
  preferred?: CrossSwapProviderId,
): Promise<CrossSwapOrder> {
  const { from, to } = input;
  const handles = configuredProviders(options.config, preferred);
  let lastError: CrossSwapError | null = null;
  for (const handle of handles) {
    try {
      const order = await handle.create(input, options);
      // Fail closed on a deposit address that does not match the SOURCE chain.
      if (!isValidAddressForChain(from.chain, order.payinAddress)) {
        throw new CrossSwapError('swap_unavailable', 'invalid_payin_address');
      }
      return {
        provider: order.provider,
        routeType: 'direct',
        id: order.id,
        fromAsset: from,
        toAsset: to,
        fromAmountRaw: input.fromAmountRaw,
        payinAddress: order.payinAddress,
        payinExtraId: order.payinExtraId,
        payoutAddress: input.payoutAddress,
        status: order.status,
        createdAt: (options.now ?? Date.now)(),
      };
    } catch (error) {
      if (error instanceof CrossSwapError) {
        if (error.code === 'pair_unavailable' || error.code === 'swap_unavailable') {
          lastError = error;
          continue;
        }
        throw error;
      }
      throw error;
    }
  }
  throw lastError ?? new CrossSwapError('pair_unavailable', 'pair_unavailable');
}

async function twoLegCreate(
  request: CrossSwapCreateRequest,
  from: SwapAssetConfig,
  to: SwapAssetConfig,
  options: CrossSwapOptions,
  directError?: CrossSwapError,
): Promise<CrossSwapOrder> {
  // Same rule as the quote path: a USDT sell side still routes, minus the redundant USDT → USDT
  // leg 1; a USDT destination cannot be reached through a USDT bridge.
  if (isUsdt(to)) {
    throw directError ?? new CrossSwapError('pair_unavailable', 'pair_unavailable');
  }
  const bridgeAddress = request.bridgeAddress?.trim() ?? '';
  if (bridgeAddress === '') {
    throw new CrossSwapError('invalid_request', 'missing_bridge_address');
  }
  let lastError = directError ?? null;
  for (const bridgeId of bridgeCandidatesFor(from)) {
    const bridge = findSwapAsset(bridgeId);
    if (!bridge || bridge.id === from.id || bridge.id === to.id) continue;
    const payout = request.payoutAddress;
    if (!isValidAddressForChain(bridge.chain, bridgeAddress)) {
      throw new CrossSwapError('invalid_request', 'invalid_bridge_address');
    }
    try {
      // Quote leg 1 so the leg-2 amount matches what leg 1 is expected to deliver.
      const leg1Quote = await directQuote(from, bridge, request.fromAmountRaw, options);
      const leg1 = await directCreate(
        { from, to: bridge, fromAmountRaw: request.fromAmountRaw, payoutAddress: bridgeAddress },
        options,
      );
      const leg2 = await directCreate(
        {
          from: bridge,
          to,
          fromAmountRaw: leg1Quote.toAmountRaw,
          payoutAddress: payout,
        },
        options,
      );
      return {
        provider: leg2.provider,
        routeType: 'two_leg',
        bridgeAsset: 'USDT',
        id: `${leg1.id}+${leg2.id}`,
        fromAsset: from,
        toAsset: to,
        fromAmountRaw: request.fromAmountRaw,
        payinAddress: leg1.payinAddress,
        payinExtraId: leg1.payinExtraId,
        payoutAddress: payout,
        status: 'new',
        createdAt: (options.now ?? Date.now)(),
        legs: [
          {
            provider: leg1.provider,
            id: leg1.id,
            fromAsset: from,
            toAsset: bridge,
            fromAmountRaw: leg1.fromAmountRaw,
            payinAddress: leg1.payinAddress,
            payinExtraId: leg1.payinExtraId,
            status: leg1.status,
          },
          {
            provider: leg2.provider,
            id: leg2.id,
            fromAsset: bridge,
            toAsset: to,
            fromAmountRaw: leg2.fromAmountRaw,
            payinAddress: leg2.payinAddress,
            payinExtraId: leg2.payinExtraId,
            status: leg2.status,
          },
        ],
      };
    } catch (error) {
      if (error instanceof CrossSwapError) {
        lastError = error;
        continue;
      }
      throw error;
    }
  }
  throw lastError ?? new CrossSwapError('pair_unavailable', 'pair_unavailable');
}

export async function createCrossSwapOrder(
  request: CrossSwapCreateRequest,
  options: CrossSwapOptions,
): Promise<CrossSwapOrder> {
  ensureAnyConfigured(options.config);
  const from = requireAsset(request.fromAsset, 'from');
  const to = requireAsset(request.toAsset, 'to');
  if (from.id === to.id) throw new CrossSwapError('invalid_request', 'same_asset');
  majorAmount(request.fromAmountRaw, from);
  const payoutAddress = request.payoutAddress.trim();
  if (
    payoutAddress.length < 8 ||
    payoutAddress.length > 200 ||
    /[\s<>]/.test(payoutAddress) ||
    // Format must match the DESTINATION chain (an EVM address can never be an XRP payout).
    !isValidAddressForChain(to.chain, payoutAddress)
  ) {
    throw new CrossSwapError('invalid_request', 'invalid_payout_address');
  }

  if (request.routeType === 'two_leg') {
    return twoLegCreate(request, from, to, options);
  }

  try {
    return await directCreate(
      {
        from,
        to,
        fromAmountRaw: request.fromAmountRaw,
        payoutAddress,
        ...(request.refundAddress !== undefined ? { refundAddress: request.refundAddress } : {}),
      },
      options,
      request.provider,
    );
  } catch (error) {
    if (!isPaused(error)) throw error;
    return twoLegCreate(request, from, to, options, error);
  }
}

/** Exposed for tests: explicit provider list resolver. */
export function configuredSwapProviders(config: CrossSwapConfig): CrossSwapProviderId[] {
  return PROVIDER_ORDER.filter((id) => providerConfigured(config, id));
}

// Keep the parsed-provider-minimum helper reachable from the orchestrator for callers that need it.
export function parseProviderMinRaw(minMajor: string, asset: SwapAssetConfig): string | null {
  return parseUnits(minMajor, asset.decimals)?.toString() ?? null;
}

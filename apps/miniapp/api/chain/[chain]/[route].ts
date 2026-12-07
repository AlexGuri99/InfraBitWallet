/**
 * Unified multi-chain API — one Vercel function for EVM, Solana, Bitcoin and XRP.
 *
 *   GET  /api/chain/<chain>/portfolio?address=…
 *   GET  /api/chain/<chain>/activity?address=…&limit=20
 *   POST /api/chain/<chain>/estimate-fee   (chain-specific fields)
 *   POST /api/chain/<chain>/broadcast      { rawTransaction }
 *
 * Same Telegram guard, rate limits, `Cache-Control: private, no-store`, kill switch and error
 * codes across every chain. Consolidating TON stays at 10 functions plus this router = 11/12
 * Vercel Hobby functions.
 */
import {
  createCrossSwapOrder,
  getCrossSwapQuote,
  isCrossSwapClientError,
  loadCrossSwapConfig,
  CrossSwapError,
  broadcastBtcTransaction,
  broadcastEvmTransaction,
  broadcastSolTransaction,
  broadcastXrpTransaction,
  estimateBtcFee,
  estimateEvmFee,
  estimateSolFee,
  estimateXrpFee,
  getBtcActivity,
  getBtcPortfolio,
  getEvmActivity,
  getEvmPortfolio,
  getSolActivity,
  getSolPortfolio,
  getXrpActivity,
  getXrpPortfolio,
  guardTonRequest,
  loadTronConfig,
  TronError,
  TronService,
  isTronAddress,
  loadBtcConfig,
  loadEvmConfig,
  loadServerConfig,
  loadSolConfig,
  loadXrpConfig,
  ProviderError,
  readLimit,
} from '@onezerowallet/api';
import { isEvmNetworkId, normalizeAddress } from '@onezerowallet/chain-evm';
import { isValidAddress as isValidSolAddress } from '@onezerowallet/chain-sol';
import { isValidAddress as isValidBtcAddress } from '@onezerowallet/chain-btc';
import { isValidAddress as isValidXrpAddress, parseDestinationTag } from '@onezerowallet/chain-xrp';

interface ApiRequest {
  headers?: Record<string, string | string[] | undefined> | undefined;
  method?: string | undefined;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface ApiResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

type Chain = 'evm' | 'sol' | 'btc' | 'xrp' | 'tron';

const CHAINS: readonly Chain[] = ['evm', 'sol', 'btc', 'xrp', 'tron'];

const EVM_ESTIMATE_CODES = new Set([
  'INVALID_EVM_NETWORK',
  'INVALID_EVM_ADDRESS',
  'INVALID_AMOUNT',
  'TOKEN_NOT_ALLOWLISTED',
  'INVALID_GAS_LIMIT',
  'INVALID_MAX_FEE',
]);
const EVM_BROADCAST_CODES = new Set([
  'INVALID_RAW_TRANSACTION',
  'UNSUPPORTED_TRANSACTION_TYPE',
  'WRONG_CHAIN_ID',
]);
const SOL_ESTIMATE_CODES = new Set([
  'INVALID_SOLANA_ADDRESS',
  'INVALID_AMOUNT',
  'TOKEN_NOT_ALLOWLISTED',
]);
const BTC_ESTIMATE_CODES = new Set([
  'INVALID_BITCOIN_ADDRESS',
  'INVALID_AMOUNT',
  'INSUFFICIENT_FUNDS',
]);
const XRP_ESTIMATE_CODES = new Set([
  'INVALID_XRP_ADDRESS',
  'INVALID_AMOUNT',
  'INVALID_DESTINATION_TAG',
  'INSUFFICIENT_RESERVE',
]);
const PLAIN_TRANSACTION_CODES = new Set(['INVALID_TRANSACTION', 'BROADCAST_REJECTED']);

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function isChain(value: string | undefined): value is Chain {
  return value !== undefined && (CHAINS as readonly string[]).includes(value);
}

function send(res: ApiResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'private, no-store');
  res.end(JSON.stringify(body));
}

function readBody(body: unknown, maxLength: number): Record<string, unknown> | null {
  if (typeof body === 'object' && body !== null) return body as Record<string, unknown>;
  if (typeof body === 'string' && body.length <= maxLength) {
    try {
      const parsed: unknown = JSON.parse(body);
      return typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return null;
}

function methodAllowed(req: ApiRequest, res: ApiResponse, method: 'GET' | 'POST'): boolean {
  if (req.method !== undefined && req.method !== method) {
    send(res, 405, { error: 'method_not_allowed' });
    return false;
  }
  return true;
}

function guard(
  req: ApiRequest,
  res: ApiResponse,
  kind: 'read' | 'heavy',
): { ok: true; signingDisabled: boolean } | { ok: false } {
  const loaded = loadServerConfig(process.env);
  if (!loaded.ok) {
    send(res, 500, { error: 'server_misconfigured' });
    return { ok: false };
  }
  if (!guardTonRequest(req, res, loaded.config, kind).ok) return { ok: false };
  return { ok: true, signingDisabled: loaded.config.signingDisabled };
}

function handleError(
  res: ApiResponse,
  error: unknown,
  badRequest: ReadonlySet<string>,
  badRequestCode: string,
): void {
  if (error instanceof ProviderError) {
    send(res, 502, { error: 'upstream_unavailable' });
    return;
  }
  const code = error instanceof Error ? error.message : '';
  if (badRequest.has(code)) {
    send(res, 400, { error: badRequestCode });
    return;
  }
  send(res, 500, { error: 'internal_error' });
}

// ---------------------------------------------------------------- EVM

async function evmHandler(route: string, req: ApiRequest, res: ApiResponse): Promise<void> {
  if (route === 'portfolio') {
    if (!methodAllowed(req, res, 'GET')) return;
    if (!guard(req, res, 'read').ok) return;
    const address = normalizeAddress(first(req.query?.['address']) ?? '');
    if (!address) {
      send(res, 400, { error: 'invalid_address' });
      return;
    }
    const requested = first(req.query?.['networks']);
    const networks = requested
      ?.split(',')
      .map((entry) => entry.trim())
      .filter((entry) => isEvmNetworkId(entry));
    if (requested !== undefined && (networks ?? []).length === 0) {
      send(res, 400, { error: 'invalid_network' });
      return;
    }
    try {
      const portfolio = await getEvmPortfolio(address, {
        config: loadEvmConfig(process.env),
        ...(networks && networks.length > 0 ? { networks } : {}),
      });
      send(res, 200, portfolio);
    } catch (error) {
      handleError(res, error, new Set(), 'invalid_request');
    }
    return;
  }
  if (route === 'activity') {
    if (!methodAllowed(req, res, 'GET')) return;
    if (!guard(req, res, 'read').ok) return;
    const address = normalizeAddress(first(req.query?.['address']) ?? '');
    if (!address) {
      send(res, 400, { error: 'invalid_address' });
      return;
    }
    try {
      const items = await getEvmActivity(address, readLimit(first(req.query?.['limit']), 20, 50), {
        config: loadEvmConfig(process.env),
      });
      send(res, 200, { items });
    } catch (error) {
      handleError(res, error, new Set(), 'invalid_request');
    }
    return;
  }
  if (route === 'estimate-fee') {
    if (!methodAllowed(req, res, 'POST')) return;
    if (!guard(req, res, 'read').ok) return;
    const body = readBody(req.body, 20_000);
    const network = body?.['network'];
    const from = typeof body?.['from'] === 'string' ? normalizeAddress(body['from']) : null;
    const to = typeof body?.['to'] === 'string' ? normalizeAddress(body['to']) : null;
    const assetId = body?.['assetId'];
    const amountRaw = body?.['amountRaw'];
    if (
      !isEvmNetworkId(network) ||
      !from ||
      !to ||
      typeof assetId !== 'string' ||
      typeof amountRaw !== 'string' ||
      !/^\d+$/.test(amountRaw)
    ) {
      send(res, 400, { error: 'invalid_request' });
      return;
    }
    try {
      const estimate = await estimateEvmFee(
        { network, from, to, assetId, amountRaw },
        { config: loadEvmConfig(process.env) },
      );
      send(res, 200, estimate);
    } catch (error) {
      handleError(res, error, EVM_ESTIMATE_CODES, 'invalid_request');
    }
    return;
  }
  if (route === 'broadcast') {
    if (!methodAllowed(req, res, 'POST')) return;
    const guarded = guard(req, res, 'heavy');
    if (!guarded.ok) return;
    if (guarded.signingDisabled) {
      send(res, 503, { error: 'signing_disabled' });
      return;
    }
    const body = readBody(req.body, 200_000);
    const network = body?.['network'];
    const rawTransaction = body?.['rawTransaction'];
    if (!isEvmNetworkId(network) || typeof rawTransaction !== 'string') {
      send(res, 400, { error: 'invalid_request' });
      return;
    }
    try {
      send(
        res,
        200,
        await broadcastEvmTransaction(rawTransaction, network, {
          config: loadEvmConfig(process.env),
        }),
      );
    } catch (error) {
      handleError(res, error, EVM_BROADCAST_CODES, 'invalid_transaction');
    }
    return;
  }
  send(res, 404, { error: 'not_found' });
}

// ---------------------------------------------------------------- Solana

async function solHandler(route: string, req: ApiRequest, res: ApiResponse): Promise<void> {
  if (route === 'portfolio' || route === 'activity') {
    if (!methodAllowed(req, res, 'GET')) return;
    if (!guard(req, res, 'read').ok) return;
    const address = first(req.query?.['address']) ?? '';
    if (!isValidSolAddress(address)) {
      send(res, 400, { error: 'invalid_address' });
      return;
    }
    try {
      if (route === 'portfolio') {
        send(res, 200, await getSolPortfolio(address, { config: loadSolConfig(process.env) }));
      } else {
        const items = await getSolActivity(
          address,
          readLimit(first(req.query?.['limit']), 20, 50),
          { config: loadSolConfig(process.env) },
        );
        send(res, 200, { items });
      }
    } catch (error) {
      handleError(res, error, new Set(), 'invalid_request');
    }
    return;
  }
  if (route === 'estimate-fee') {
    if (!methodAllowed(req, res, 'POST')) return;
    if (!guard(req, res, 'read').ok) return;
    const body = readBody(req.body, 20_000);
    const from = body?.['from'];
    const to = body?.['to'];
    const assetId = body?.['assetId'];
    const amountRaw = body?.['amountRaw'];
    if (
      typeof from !== 'string' ||
      typeof to !== 'string' ||
      typeof assetId !== 'string' ||
      typeof amountRaw !== 'string' ||
      !/^\d+$/.test(amountRaw)
    ) {
      send(res, 400, { error: 'invalid_request' });
      return;
    }
    try {
      send(
        res,
        200,
        await estimateSolFee(
          { from, to, assetId, amountRaw },
          {
            config: loadSolConfig(process.env),
          },
        ),
      );
    } catch (error) {
      handleError(res, error, SOL_ESTIMATE_CODES, 'invalid_request');
    }
    return;
  }
  if (route === 'broadcast') {
    if (!methodAllowed(req, res, 'POST')) return;
    const guarded = guard(req, res, 'heavy');
    if (!guarded.ok) return;
    if (guarded.signingDisabled) {
      send(res, 503, { error: 'signing_disabled' });
      return;
    }
    const body = readBody(req.body, 200_000);
    const rawTransaction = body?.['rawTransaction'];
    if (typeof rawTransaction !== 'string') {
      send(res, 400, { error: 'invalid_request' });
      return;
    }
    try {
      send(
        res,
        200,
        await broadcastSolTransaction(rawTransaction, {
          config: loadSolConfig(process.env),
        }),
      );
    } catch (error) {
      handleError(res, error, new Set(['INVALID_TRANSACTION']), 'invalid_transaction');
    }
    return;
  }
  send(res, 404, { error: 'not_found' });
}

// ---------------------------------------------------------------- Bitcoin

async function btcHandler(route: string, req: ApiRequest, res: ApiResponse): Promise<void> {
  if (route === 'portfolio' || route === 'activity') {
    if (!methodAllowed(req, res, 'GET')) return;
    if (!guard(req, res, 'read').ok) return;
    const address = first(req.query?.['address']) ?? '';
    if (!isValidBtcAddress(address)) {
      send(res, 400, { error: 'invalid_address' });
      return;
    }
    try {
      if (route === 'portfolio') {
        send(res, 200, await getBtcPortfolio(address, { config: loadBtcConfig(process.env) }));
      } else {
        const items = await getBtcActivity(
          address,
          readLimit(first(req.query?.['limit']), 20, 50),
          { config: loadBtcConfig(process.env) },
        );
        send(res, 200, { items });
      }
    } catch (error) {
      handleError(res, error, new Set(), 'invalid_request');
    }
    return;
  }
  if (route === 'estimate-fee') {
    if (!methodAllowed(req, res, 'POST')) return;
    if (!guard(req, res, 'read').ok) return;
    const body = readBody(req.body, 20_000);
    const from = body?.['from'];
    const to = body?.['to'];
    const amountRaw = body?.['amountRaw'];
    if (typeof from !== 'string' || typeof to !== 'string' || typeof amountRaw !== 'string') {
      send(res, 400, { error: 'invalid_request' });
      return;
    }
    try {
      send(
        res,
        200,
        await estimateBtcFee(
          { from, to, amountRaw },
          {
            config: loadBtcConfig(process.env),
          },
        ),
      );
    } catch (error) {
      handleError(res, error, BTC_ESTIMATE_CODES, 'invalid_request');
    }
    return;
  }
  if (route === 'broadcast') {
    if (!methodAllowed(req, res, 'POST')) return;
    const guarded = guard(req, res, 'heavy');
    if (!guarded.ok) return;
    if (guarded.signingDisabled) {
      send(res, 503, { error: 'signing_disabled' });
      return;
    }
    const body = readBody(req.body, 200_000);
    const rawTransaction = body?.['rawTransaction'];
    if (typeof rawTransaction !== 'string') {
      send(res, 400, { error: 'invalid_request' });
      return;
    }
    try {
      send(
        res,
        200,
        await broadcastBtcTransaction(rawTransaction, {
          config: loadBtcConfig(process.env),
        }),
      );
    } catch (error) {
      handleError(res, error, PLAIN_TRANSACTION_CODES, 'invalid_transaction');
    }
    return;
  }
  send(res, 404, { error: 'not_found' });
}

// ---------------------------------------------------------------- XRP

async function xrpHandler(route: string, req: ApiRequest, res: ApiResponse): Promise<void> {
  if (route === 'portfolio' || route === 'activity') {
    if (!methodAllowed(req, res, 'GET')) return;
    if (!guard(req, res, 'read').ok) return;
    const address = first(req.query?.['address']) ?? '';
    if (!isValidXrpAddress(address)) {
      send(res, 400, { error: 'invalid_address' });
      return;
    }
    try {
      if (route === 'portfolio') {
        send(res, 200, await getXrpPortfolio(address, { config: loadXrpConfig(process.env) }));
      } else {
        const items = await getXrpActivity(
          address,
          readLimit(first(req.query?.['limit']), 20, 50),
          { config: loadXrpConfig(process.env) },
        );
        send(res, 200, { items });
      }
    } catch (error) {
      handleError(res, error, new Set(), 'invalid_request');
    }
    return;
  }
  if (route === 'estimate-fee') {
    if (!methodAllowed(req, res, 'POST')) return;
    if (!guard(req, res, 'read').ok) return;
    const body = readBody(req.body, 20_000);
    const from = body?.['from'];
    const to = body?.['to'];
    const amountRaw = body?.['amountRaw'];
    const tagRaw = body?.['destinationTag'];
    if (typeof from !== 'string' || typeof to !== 'string' || typeof amountRaw !== 'string') {
      send(res, 400, { error: 'invalid_request' });
      return;
    }
    if (tagRaw !== undefined) {
      try {
        parseDestinationTag(typeof tagRaw === 'string' ? tagRaw : 'invalid');
      } catch {
        send(res, 400, { error: 'invalid_request' });
        return;
      }
    }
    try {
      send(
        res,
        200,
        await estimateXrpFee(
          {
            from,
            to,
            amountRaw,
            ...(typeof tagRaw === 'string' ? { destinationTag: tagRaw } : {}),
          },
          { config: loadXrpConfig(process.env) },
        ),
      );
    } catch (error) {
      handleError(res, error, XRP_ESTIMATE_CODES, 'invalid_request');
    }
    return;
  }
  if (route === 'broadcast') {
    if (!methodAllowed(req, res, 'POST')) return;
    const guarded = guard(req, res, 'heavy');
    if (!guarded.ok) return;
    if (guarded.signingDisabled) {
      send(res, 503, { error: 'signing_disabled' });
      return;
    }
    const body = readBody(req.body, 200_000);
    const rawTransaction = body?.['rawTransaction'];
    if (typeof rawTransaction !== 'string') {
      send(res, 400, { error: 'invalid_request' });
      return;
    }
    try {
      send(
        res,
        200,
        await broadcastXrpTransaction(rawTransaction, {
          config: loadXrpConfig(process.env),
        }),
      );
    } catch (error) {
      handleError(res, error, PLAIN_TRANSACTION_CODES, 'invalid_transaction');
    }
    return;
  }
  send(res, 404, { error: 'not_found' });
}

// ---------------------------------------------------------------- Cross-chain swap

/**
 * Map a swap error to its HTTP contract.
 *
 * Client-fixable rejections (`invalid_request`, `amount_too_small`, `amount_too_large`,
 * `pair_unavailable`) are HTTP 400 with the structured detail the UI renders; a genuine provider
 * outage (`swap_unavailable`: missing key, timeout, upstream 5xx) stays HTTP 503.
 */
function sendCrossSwapError(res: ApiResponse, error: CrossSwapError): void {
  const details = error.details;
  const body: Record<string, string> = { error: error.code, reason: error.reason };
  if (details.minAmount !== undefined) body['minAmount'] = details.minAmount;
  if (details.maxAmount !== undefined) body['maxAmount'] = details.maxAmount;
  if (details.message !== undefined) body['message'] = details.message;
  send(res, isCrossSwapClientError(error.code) ? 400 : 503, body);
}

async function swapHandler(route: string, req: ApiRequest, res: ApiResponse): Promise<void> {
  const readAssets = (
    body: Record<string, unknown> | null,
  ): { fromAsset: string; toAsset: string; fromAmountRaw: string } | null => {
    const fromAsset = body?.['fromAsset'];
    const toAsset = body?.['toAsset'];
    const fromAmountRaw = body?.['fromAmountRaw'];
    if (
      typeof fromAsset !== 'string' ||
      typeof toAsset !== 'string' ||
      typeof fromAmountRaw !== 'string' ||
      !/^\d+$/.test(fromAmountRaw)
    ) {
      return null;
    }
    return { fromAsset, toAsset, fromAmountRaw };
  };

  if (route === 'quote') {
    if (!methodAllowed(req, res, 'POST')) return;
    if (!guard(req, res, 'read').ok) return;
    const request = readAssets(readBody(req.body, 20_000));
    if (!request) {
      send(res, 400, { error: 'invalid_request' });
      return;
    }
    try {
      send(
        res,
        200,
        await getCrossSwapQuote(request, { config: loadCrossSwapConfig(process.env) }),
      );
    } catch (error) {
      if (error instanceof CrossSwapError) {
        sendCrossSwapError(res, error);
        return;
      }
      send(res, 500, { error: 'internal_error' });
    }
    return;
  }

  if (route === 'create') {
    if (!methodAllowed(req, res, 'POST')) return;
    const guarded = guard(req, res, 'heavy');
    if (!guarded.ok) return;
    if (guarded.signingDisabled) {
      send(res, 503, { error: 'signing_disabled' });
      return;
    }
    const body = readBody(req.body, 20_000);
    const assets = readAssets(body);
    const payoutAddress = body?.['payoutAddress'];
    if (!assets || typeof payoutAddress !== 'string') {
      send(res, 400, { error: 'invalid_request' });
      return;
    }
    const provider = body?.['provider'];
    const bridgeAddress = body?.['bridgeAddress'];
    const routeType = body?.['routeType'];
    if (routeType !== undefined && routeType !== 'direct' && routeType !== 'two_leg') {
      send(res, 400, { error: 'invalid_request', reason: 'invalid_route_type' });
      return;
    }
    if (bridgeAddress !== undefined && typeof bridgeAddress !== 'string') {
      send(res, 400, { error: 'invalid_request', reason: 'invalid_bridge_address' });
      return;
    }
    const providerId =
      provider === 'changenow' || provider === 'simpleswap' || provider === 'changelly'
        ? provider
        : undefined;
    try {
      send(
        res,
        200,
        await createCrossSwapOrder(
          {
            ...assets,
            payoutAddress,
            ...(providerId !== undefined ? { provider: providerId } : {}),
            ...(routeType !== undefined ? { routeType } : {}),
            ...(typeof bridgeAddress === 'string' ? { bridgeAddress } : {}),
          },
          { config: loadCrossSwapConfig(process.env) },
        ),
      );
    } catch (error) {
      if (error instanceof CrossSwapError) {
        sendCrossSwapError(res, error);
        return;
      }
      send(res, 500, { error: 'internal_error' });
    }
    return;
  }

  send(res, 404, { error: 'not_found' });
}

// ---------------------------------------------------------------- TRON

function sendTronError(res: ApiResponse, error: unknown): void {
  if (error instanceof TronError) {
    const status =
      error.code === 'invalid_request' || error.code === 'invalid_transaction' ? 400 : 503;
    send(res, status, { error: error.code });
    return;
  }
  send(res, 500, { error: 'internal_error' });
}

async function tronHandler(route: string, req: ApiRequest, res: ApiResponse): Promise<void> {
  const loaded = loadTronConfig(process.env);
  if (!loaded.ok) {
    send(res, 500, { error: 'server_misconfigured' });
    return;
  }
  const service = new TronService({ config: loaded.config });

  if (route === 'assets') {
    if (!methodAllowed(req, res, 'GET')) return;
    if (!guard(req, res, 'read').ok) return;
    send(res, 200, { assets: service.assets(), network: loaded.config.network });
    return;
  }

  if (route === 'portfolio' || route === 'activity') {
    if (!methodAllowed(req, res, 'GET')) return;
    if (!guard(req, res, 'read').ok) return;
    const address = first(req.query?.['address']) ?? '';
    if (!isTronAddress(address)) {
      send(res, 400, { error: 'invalid_address' });
      return;
    }
    try {
      if (route === 'portfolio') {
        send(res, 200, await service.portfolio(address));
      } else {
        send(res, 200, {
          items: await service.activity(address, readLimit(first(req.query?.['limit']), 20, 50)),
        });
      }
    } catch (error) {
      sendTronError(res, error);
    }
    return;
  }

  if (route === 'estimate') {
    if (!methodAllowed(req, res, 'POST')) return;
    if (!guard(req, res, 'read').ok) return;
    const body = readBody(req.body, 20_000);
    const address = str(body?.['address']);
    const to = str(body?.['to']);
    const assetId = str(body?.['assetId']);
    const amountRaw = str(body?.['amountRaw']);
    if (!address || !to || !assetId || !amountRaw) {
      send(res, 400, { error: 'invalid_request' });
      return;
    }
    try {
      send(res, 200, await service.estimate({ address, to, assetId, amountRaw }));
    } catch (error) {
      sendTronError(res, error);
    }
    return;
  }

  if (route === 'broadcast') {
    if (!methodAllowed(req, res, 'POST')) return;
    const guarded = guard(req, res, 'heavy');
    if (!guarded.ok) return;
    if (guarded.signingDisabled) {
      send(res, 503, { error: 'signing_disabled' });
      return;
    }
    const body = readBody(req.body, 200_000);
    const signed = body?.['signed'];
    const txID = str(body?.['txID']);
    const rawDataHex = str(body?.['raw_data_hex']);
    if (!txID || !rawDataHex || typeof signed !== 'object' || signed === null) {
      send(res, 400, { error: 'invalid_transaction' });
      return;
    }
    try {
      send(res, 200, await service.broadcast(signed, { txID, raw_data_hex: rawDataHex }));
    } catch (error) {
      sendTronError(res, error);
    }
    return;
  }

  send(res, 404, { error: 'not_found' });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const chain = first(req.query?.['chain']);
  const route = first(req.query?.['route']);
  if (chain === 'swap' && route) {
    return swapHandler(route, req, res);
  }
  if (!isChain(chain) || !route) {
    send(res, 404, { error: 'not_found' });
    return;
  }
  if (chain === 'evm') return evmHandler(route, req, res);
  if (chain === 'sol') return solHandler(route, req, res);
  if (chain === 'btc') return btcHandler(route, req, res);
  if (chain === 'tron') return tronHandler(route, req, res);
  return xrpHandler(route, req, res);
}

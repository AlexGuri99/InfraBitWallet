/**
 * EVM read/write service: portfolio, activity, fee estimation and broadcast.
 *
 * Everything external happens here (RPC, price, explorer), server-side. Keys never reach the
 * client, and every failure mode is fail-closed:
 * - a network with no RPC URL is reported in `failedNetworks`, not guessed;
 * - a price outage yields `usdValue: null`, never 0;
 * - activity without an explorer key is an empty list, never a fabricated history;
 * - a signed transaction is parsed and its chain id must match the requested network before
 *   it is broadcast.
 */
import {
  DEFAULT_PRIORITY_FEE_WEI,
  EVM_NATIVE_ASSET_ID,
  MAX_FEE_PER_GAS_WEI,
  MAX_GAS_LIMIT,
  NATIVE_TRANSFER_GAS_LIMIT,
  computeEip1559Fees,
  decodeUint256Result,
  encodeErc20BalanceOf,
  encodeErc20Transfer,
  findEvmToken,
  formatUnits,
  getEvmNetwork,
  isEvmNetworkId,
  isPinnedEvmAsset,
  normalizeAddress,
  withGasBuffer,
  type EvmActivityItem,
  type EvmAssetBalance,
  type EvmBroadcastResult,
  type EvmFeeEstimate,
  type EvmFeeEstimateRequest,
  type EvmNetworkConfig,
  type EvmNetworkId,
  type EvmNetworkPortfolio,
  type EvmPortfolio,
} from '@onezerowallet/chain-evm';
import { keccak256, parseTransaction, type Hex } from 'viem';
import { cached, TTL } from '../ton/cache.js';
import { ProviderError, fetchJson, type FetchLike } from '../ton/http.js';
import type { EvmServerConfig } from './config.js';
import { getEvmPrices } from './price.js';
import { hexToBigInt, hexToNumber, isHexString, rpcBatch, rpcCall } from './rpc.js';

export interface EvmReadOptions {
  config: EvmServerConfig;
  fetchImpl?: FetchLike | undefined;
  now?: (() => number) | undefined;
  signal?: AbortSignal | undefined;
  /** Restrict to a subset of the enabled networks. */
  networks?: readonly EvmNetworkId[] | undefined;
}

const MAX_ACTIVITY = 50;

function resolveNetworks(options: EvmReadOptions): EvmNetworkId[] {
  const enabled = options.config.enabledNetworks;
  if (!options.networks || options.networks.length === 0) return enabled;
  const requested = options.networks.filter((id) => enabled.includes(id));
  return requested.length > 0 ? requested : enabled;
}

function priceKeysFor(networks: readonly EvmNetworkId[]): string[] {
  const keys: string[] = [];
  for (const id of networks) {
    const network = getEvmNetwork(id);
    keys.push(network.nativePriceKey);
    for (const token of network.tokens) {
      keys.push(`${network.llamaChain}:${token.address}`);
    }
  }
  return keys;
}

function usdFor(balanceRaw: bigint, decimals: number, price: number | null): number | null {
  if (price === null) return null;
  const value = Number(formatUnits(balanceRaw, decimals)) * price;
  return Number.isFinite(value) ? value : null;
}

function assetBalance(
  network: EvmNetworkConfig,
  assetId: string,
  symbol: string,
  name: string,
  decimals: number,
  raw: bigint,
  price: number | null,
): EvmAssetBalance {
  return {
    network: network.id,
    assetId,
    symbol,
    name,
    decimals,
    standard: assetId === EVM_NATIVE_ASSET_ID ? 'native' : 'token',
    balanceRaw: raw.toString(),
    balance: formatUnits(raw, decimals),
    priceUsd: price,
    usdValue: usdFor(raw, decimals, price),
    pinned: isPinnedEvmAsset(network.id, assetId),
  };
}

async function readNetworkPortfolio(
  network: EvmNetworkConfig,
  address: string,
  prices: Map<string, number>,
  options: EvmReadOptions,
): Promise<EvmNetworkPortfolio> {
  const url = options.config.rpcUrls[network.id];
  if (!url) throw new ProviderError('evm');
  const calls = [
    { method: 'eth_getBalance', params: [address, 'latest'] },
    ...network.tokens.map((token) => ({
      method: 'eth_call',
      params: [{ to: token.address, data: encodeErc20BalanceOf(address) }, 'latest'],
    })),
  ];
  const results = await rpcBatch(url, calls, {
    fetchImpl: options.fetchImpl,
    signal: options.signal,
  });
  const native = results[0];
  if (!native || native.error || native.result === undefined) throw new ProviderError('evm');
  const nativeRaw = hexToBigInt(native.result);
  const assets: EvmAssetBalance[] = [
    assetBalance(
      network,
      EVM_NATIVE_ASSET_ID,
      network.nativeSymbol,
      network.nativeName,
      network.nativeDecimals,
      nativeRaw,
      prices.get(network.nativePriceKey) ?? null,
    ),
  ];
  network.tokens.forEach((token, index) => {
    const entry = results[index + 1];
    let raw = 0n;
    if (entry && !entry.error && typeof entry.result === 'string') {
      try {
        raw = decodeUint256Result(entry.result);
      } catch {
        raw = 0n;
      }
    }
    assets.push(
      assetBalance(
        network,
        token.address.toLowerCase(),
        token.symbol,
        token.name,
        token.decimals,
        raw,
        prices.get(`${network.llamaChain}:${token.address}`) ?? null,
      ),
    );
  });
  const totalUsd = assets.reduce((sum, asset) => sum + (asset.usdValue ?? 0), 0);
  return {
    network: network.id,
    chainId: network.chainId,
    address,
    assets,
    totalUsd,
    updatedAt: (options.now ?? Date.now)(),
  };
}

export async function getEvmPortfolio(
  address: string,
  options: EvmReadOptions,
): Promise<EvmPortfolio> {
  const normalized = normalizeAddress(address);
  if (!normalized) throw new Error('INVALID_EVM_ADDRESS');
  const networks = resolveNetworks(options);
  const now = options.now ?? Date.now;
  const key = `evm:portfolio:${normalized}:${networks.join(',')}`;
  return cached(
    key,
    TTL.portfolioMs,
    async () => {
      const prices = await getEvmPrices(priceKeysFor(networks), options);
      const results = await Promise.all(
        networks.map(async (id) => {
          try {
            return {
              ok: true as const,
              value: await readNetworkPortfolio(getEvmNetwork(id), normalized, prices, options),
            };
          } catch {
            return { ok: false as const, id };
          }
        }),
      );
      const portfolios = results
        .filter((entry): entry is { ok: true; value: EvmNetworkPortfolio } => entry.ok)
        .map((entry) => entry.value);
      const failedNetworks = results
        .filter((entry): entry is { ok: false; id: EvmNetworkId } => !entry.ok)
        .map((entry) => entry.id);
      if (portfolios.length === 0) throw new ProviderError('evm');
      const totalUsd = portfolios.reduce((sum, entry) => sum + (entry.totalUsd ?? 0), 0);
      return {
        address: normalized,
        networks: portfolios,
        failedNetworks,
        totalUsd,
        updatedAt: now(),
      };
    },
    now,
  );
}

function stringField(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' ? value : null;
}

function numberField(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value);
  return null;
}

function decimalField(record: Record<string, unknown>, key: string): bigint | null {
  const value = stringField(record, key);
  return value !== null && /^\d+$/.test(value) ? BigInt(value) : null;
}

async function explorerTransactions(
  network: EvmNetworkConfig,
  address: string,
  action: 'txlist' | 'tokentx',
  limit: number,
  options: EvmReadOptions,
): Promise<Record<string, unknown>[]> {
  const key = options.config.explorerApiKey;
  if (!key) return [];
  const query = new URLSearchParams({
    chainid: String(network.chainId),
    module: 'account',
    action,
    address,
    page: '1',
    offset: String(limit),
    sort: 'desc',
    apikey: key,
  });
  const json = await fetchJson<{ status?: string; result?: unknown }>(
    'evm-explorer',
    `${options.config.explorerApiBase}?${query.toString()}`,
    { fetchImpl: options.fetchImpl, signal: options.signal },
  );
  if (json.status !== '1' || !Array.isArray(json.result)) return [];
  return json.result.filter(
    (entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null,
  );
}

function mapNativeActivity(
  network: EvmNetworkConfig,
  address: string,
  tx: Record<string, unknown>,
): EvmActivityItem | null {
  const hash = stringField(tx, 'hash');
  const from = stringField(tx, 'from');
  const to = stringField(tx, 'to');
  if (!hash || !from || !to) return null;
  const value = decimalField(tx, 'value') ?? 0n;
  // Contract calls with no value are not wallet transfers; skip them rather than show 0.
  if (value <= 0n) return null;
  const incoming = to.toLowerCase() === address.toLowerCase();
  const gasUsed = decimalField(tx, 'gasUsed') ?? 0n;
  const gasPrice = decimalField(tx, 'gasPrice') ?? 0n;
  const feeRaw = gasUsed * gasPrice;
  const failed = stringField(tx, 'isError') === '1';
  return {
    chainId: 'evm',
    network: network.id,
    id: `${network.id}:${hash}:native`,
    direction: incoming ? 'in' : 'out',
    standard: 'native',
    symbol: network.nativeSymbol,
    decimals: network.nativeDecimals,
    amountRaw: value.toString(),
    amount: formatUnits(value, network.nativeDecimals),
    counterparty: incoming ? from : to,
    timestamp: numberField(tx, 'timeStamp') ?? 0,
    feeRaw: feeRaw.toString(),
    fee: formatUnits(feeRaw, network.nativeDecimals),
    status: failed ? 'failed' : 'ok',
    hash,
    comment: null,
    isScam: false,
  };
}

function mapTokenActivity(
  network: EvmNetworkConfig,
  address: string,
  tx: Record<string, unknown>,
  index: number,
): EvmActivityItem | null {
  const hash = stringField(tx, 'hash');
  const from = stringField(tx, 'from');
  const to = stringField(tx, 'to');
  const contract = stringField(tx, 'contractAddress');
  if (!hash || !from || !to || !contract) return null;
  // Curated allowlist only: an arbitrary ERC-20 transfer can spoof a symbol. Unlisted tokens are
  // not rendered (the portfolio only shows allowlisted tokens too).
  const token = findEvmToken(network.id, contract);
  if (!token) return null;
  const value = decimalField(tx, 'value') ?? 0n;
  if (value <= 0n) return null;
  const incoming = to.toLowerCase() === address.toLowerCase();
  const gasUsed = decimalField(tx, 'gasUsed') ?? 0n;
  const gasPrice = decimalField(tx, 'gasPrice') ?? 0n;
  const feeRaw = gasUsed * gasPrice;
  return {
    chainId: 'evm',
    network: network.id,
    id: `${network.id}:${hash}:${token.address.toLowerCase()}:${String(index)}`,
    direction: incoming ? 'in' : 'out',
    standard: 'token',
    symbol: token.symbol,
    decimals: token.decimals,
    amountRaw: value.toString(),
    amount: formatUnits(value, token.decimals),
    counterparty: incoming ? from : to,
    timestamp: numberField(tx, 'timeStamp') ?? 0,
    feeRaw: feeRaw.toString(),
    fee: formatUnits(feeRaw, network.nativeDecimals),
    status: 'ok',
    hash,
    comment: null,
    isScam: false,
  };
}

async function readNetworkActivity(
  network: EvmNetworkConfig,
  address: string,
  limit: number,
  options: EvmReadOptions,
): Promise<EvmActivityItem[]> {
  const [nativeTxs, tokenTxs] = await Promise.all([
    explorerTransactions(network, address, 'txlist', limit, options),
    explorerTransactions(network, address, 'tokentx', limit, options),
  ]);
  const items: EvmActivityItem[] = [];
  for (const tx of nativeTxs) {
    const item = mapNativeActivity(network, address, tx);
    if (item) items.push(item);
  }
  tokenTxs.forEach((tx, index) => {
    const item = mapTokenActivity(network, address, tx, index);
    if (item) items.push(item);
  });
  return items;
}

export async function getEvmActivity(
  address: string,
  limit: number,
  options: EvmReadOptions,
): Promise<EvmActivityItem[]> {
  const normalized = normalizeAddress(address);
  if (!normalized) throw new Error('INVALID_EVM_ADDRESS');
  if (!options.config.explorerApiKey) return [];
  const capped = Math.max(1, Math.min(limit, MAX_ACTIVITY));
  const networks = resolveNetworks(options);
  const now = options.now ?? Date.now;
  return cached(
    `evm:activity:${normalized}:${networks.join(',')}:${String(capped)}`,
    TTL.activityMs,
    async () => {
      const results = await Promise.all(
        networks.map((id) =>
          readNetworkActivity(getEvmNetwork(id), normalized, capped, options).catch(
            () => [] as EvmActivityItem[],
          ),
        ),
      );
      return results
        .flat()
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, capped);
    },
    now,
  );
}

function hexValue(value: bigint): string {
  return `0x${value.toString(16)}`;
}

export async function estimateEvmFee(
  request: EvmFeeEstimateRequest,
  options: EvmReadOptions,
): Promise<EvmFeeEstimate> {
  if (!isEvmNetworkId(request.network)) throw new Error('INVALID_EVM_NETWORK');
  const network = getEvmNetwork(request.network);
  const from = normalizeAddress(request.from);
  if (!from) throw new Error('INVALID_EVM_ADDRESS');
  const to = normalizeAddress(request.to);
  if (!to) throw new Error('INVALID_EVM_ADDRESS');
  if (!/^\d+$/.test(request.amountRaw)) throw new Error('INVALID_AMOUNT');
  const amount = BigInt(request.amountRaw);
  if (amount <= 0n) throw new Error('INVALID_AMOUNT');
  const token =
    request.assetId === EVM_NATIVE_ASSET_ID ? undefined : findEvmToken(network.id, request.assetId);
  if (request.assetId !== EVM_NATIVE_ASSET_ID && !token) throw new Error('TOKEN_NOT_ALLOWLISTED');
  const url = options.config.rpcUrls[network.id];
  if (!url) throw new ProviderError('evm');

  const call = token
    ? { to: token.address, value: '0x0', data: encodeErc20Transfer(to, amount) }
    : { to, value: hexValue(amount) };
  const results = await rpcBatch(
    url,
    [
      { method: 'eth_estimateGas', params: [{ from, ...call }, 'latest'] },
      { method: 'eth_maxPriorityFeePerGas', params: [] },
      { method: 'eth_getBlockByNumber', params: ['latest', false] },
      { method: 'eth_getTransactionCount', params: [from, 'pending'] },
      { method: 'eth_gasPrice', params: [] },
    ],
    { fetchImpl: options.fetchImpl, signal: options.signal },
  );

  const gasResult = results[0];
  if (!gasResult || gasResult.error || gasResult.result === undefined) {
    throw new ProviderError('evm');
  }
  const estimate = hexToBigInt(gasResult.result);
  const gasLimit = token
    ? withGasBuffer(estimate)
    : estimate > NATIVE_TRANSFER_GAS_LIMIT
      ? withGasBuffer(estimate)
      : NATIVE_TRANSFER_GAS_LIMIT;
  if (gasLimit > MAX_GAS_LIMIT) throw new Error('INVALID_GAS_LIMIT');

  const priorityResult = results[1];
  const priorityFee =
    priorityResult && !priorityResult.error && priorityResult.result !== undefined
      ? hexToBigInt(priorityResult.result)
      : null;
  const block = results[2]?.result;
  const baseFee =
    typeof block === 'object' &&
    block !== null &&
    isHexString((block as Record<string, unknown>)['baseFeePerGas'])
      ? hexToBigInt((block as Record<string, unknown>)['baseFeePerGas'])
      : null;
  const gasPriceResult = results[4];
  const gasPrice =
    gasPriceResult && !gasPriceResult.error && gasPriceResult.result !== undefined
      ? hexToBigInt(gasPriceResult.result)
      : null;

  const fees =
    baseFee !== null
      ? computeEip1559Fees({
          baseFeePerGas: baseFee,
          priorityFeePerGas:
            priorityFee ?? (gasPrice !== null ? gasPrice / 2n : DEFAULT_PRIORITY_FEE_WEI),
        })
      : gasPrice !== null
        ? { maxFeePerGas: gasPrice, maxPriorityFeePerGas: 0n }
        : null;
  if (!fees) throw new ProviderError('evm');
  if (fees.maxFeePerGas > MAX_FEE_PER_GAS_WEI) throw new Error('INVALID_MAX_FEE');

  const nonceResult = results[3];
  if (!nonceResult || nonceResult.error || nonceResult.result === undefined) {
    throw new ProviderError('evm');
  }
  const nonce = hexToNumber(nonceResult.result);

  const estimatedFeeRaw = gasLimit * fees.maxFeePerGas;
  const prices = await getEvmPrices([network.nativePriceKey], options);
  const price = prices.get(network.nativePriceKey) ?? null;
  const usdValue = usdFor(estimatedFeeRaw, network.nativeDecimals, price);
  return {
    network: network.id,
    chainId: network.chainId,
    nonce,
    gasLimit: gasLimit.toString(),
    maxFeePerGas: fees.maxFeePerGas.toString(),
    maxPriorityFeePerGas: fees.maxPriorityFeePerGas.toString(),
    estimatedFeeRaw: estimatedFeeRaw.toString(),
    nativeSymbol: network.nativeSymbol,
    usdValue,
  };
}

export async function broadcastEvmTransaction(
  rawTransaction: string,
  networkId: EvmNetworkId,
  options: EvmReadOptions,
): Promise<EvmBroadcastResult> {
  const network = getEvmNetwork(networkId);
  if (!/^0x[0-9a-fA-F]+$/.test(rawTransaction) || rawTransaction.length > 200_000) {
    throw new Error('INVALID_RAW_TRANSACTION');
  }
  let chainId: number | undefined;
  let type: string | undefined;
  let signed = false;
  try {
    const parsed = parseTransaction(rawTransaction as Hex);
    chainId = parsed.chainId;
    type = parsed.type;
    signed = parsed.r !== undefined && parsed.s !== undefined && parsed.yParity !== undefined;
  } catch {
    throw new Error('INVALID_RAW_TRANSACTION');
  }
  if (type !== 'eip1559') throw new Error('UNSUPPORTED_TRANSACTION_TYPE');
  if (!signed) throw new Error('INVALID_RAW_TRANSACTION');
  if (chainId !== network.chainId) throw new Error('WRONG_CHAIN_ID');
  const url = options.config.rpcUrls[networkId];
  if (!url) throw new ProviderError('evm');
  const localHash = keccak256(rawTransaction as Hex);
  const returned = await rpcCall<string>(url, 'eth_sendRawTransaction', [rawTransaction], {
    fetchImpl: options.fetchImpl,
    signal: options.signal,
  });
  const txHash = isHexString(returned) && returned.length === 66 ? returned : localHash;
  return { txHash, explorerUrl: `${network.explorerTxBase}${txHash}` };
}

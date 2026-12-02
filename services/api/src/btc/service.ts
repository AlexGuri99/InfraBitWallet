/**
 * Bitcoin service backed by mempool.space (no API key).
 *
 * All reads and the raw broadcast are server-side. UTXO selection and the exact fee come from
 * `@onezerowallet/chain-btc`; a malformed address or raw transaction fails before any network call.
 */
import {
  formatUnits,
  isValidAddress,
  selectUtxos,
  type BtcActivityItem,
  type BtcFeeEstimate,
  type BtcPortfolio,
  type BtcUtxo,
} from '@onezerowallet/chain-btc';
import { cached, TTL } from '../ton/cache.js';
import { ProviderError, fetchJson, type FetchLike } from '../ton/http.js';
import { getUsdPrices } from '../price.js';
import type { BtcServerConfig } from './config.js';

export interface BtcReadOptions {
  config: BtcServerConfig;
  fetchImpl?: FetchLike | undefined;
  now?: (() => number) | undefined;
  signal?: AbortSignal | undefined;
}

const BTC_PRICE_KEY = 'coingecko:bitcoin';

interface AddressStats {
  chain_stats?: { funded_txo_sum?: unknown; spent_txo_sum?: unknown } | undefined;
  mempool_stats?: { funded_txo_sum?: unknown; spent_txo_sum?: unknown } | undefined;
}

interface AddressTx {
  txid?: unknown;
  fee?: unknown;
  status?: { confirmed?: unknown; block_time?: unknown } | undefined;
  vin?: unknown;
  vout?: unknown;
}

interface UtxoEntry {
  txid?: unknown;
  vout?: unknown;
  value?: unknown;
  status?: { confirmed?: unknown } | undefined;
}

function numberField(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function bigintField(value: unknown): bigint | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  return null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function addressBalance(stats: AddressStats | undefined): bigint {
  const chain = stats?.chain_stats;
  const mempool = stats?.mempool_stats;
  const funded = bigintField(chain?.funded_txo_sum) ?? 0n;
  const spent = bigintField(chain?.spent_txo_sum) ?? 0n;
  const mempoolFunded = bigintField(mempool?.funded_txo_sum) ?? 0n;
  const mempoolSpent = bigintField(mempool?.spent_txo_sum) ?? 0n;
  return funded - spent + mempoolFunded - mempoolSpent;
}

async function btcPrice(options: BtcReadOptions): Promise<number | null> {
  const prices = await getUsdPrices([BTC_PRICE_KEY], {
    priceApiBase: options.config.priceApiBase,
    fetchImpl: options.fetchImpl,
    now: options.now,
    signal: options.signal,
  });
  return prices.get(BTC_PRICE_KEY) ?? null;
}

function usdFor(sats: bigint, price: number | null): number | null {
  if (price === null) return null;
  const value = Number(formatUnits(sats, 8)) * price;
  return Number.isFinite(value) ? value : null;
}

export async function getBtcPortfolio(
  address: string,
  options: BtcReadOptions,
): Promise<BtcPortfolio> {
  if (!isValidAddress(address)) throw new Error('INVALID_BITCOIN_ADDRESS');
  const now = options.now ?? Date.now;
  return cached(
    `btc:portfolio:${address}`,
    TTL.portfolioMs,
    async () => {
      const [stats, price] = await Promise.all([
        fetchJson<AddressStats>('btc', `${options.config.apiBase}/address/${address}`, {
          fetchImpl: options.fetchImpl,
          signal: options.signal,
        }).catch(() => {
          throw new ProviderError('btc');
        }),
        btcPrice(options),
      ]);
      const sats = addressBalance(stats);
      return {
        address,
        balanceRaw: sats.toString(),
        balance: formatUnits(sats, 8),
        priceUsd: price,
        usdValue: usdFor(sats, price),
        totalUsd: usdFor(sats, price),
        updatedAt: now(),
      };
    },
    now,
  );
}

function prevoutAddress(value: unknown): string | null {
  const entry = record(value);
  const prevout = entry ? record(entry['prevout']) : null;
  return prevout && typeof prevout['scriptpubkey_address'] === 'string'
    ? prevout['scriptpubkey_address']
    : null;
}

function prevoutValue(value: unknown): bigint | null {
  const entry = record(value);
  const prevout = entry ? record(entry['prevout']) : null;
  return prevout ? bigintField(prevout['value']) : null;
}

function voutAddress(value: unknown): string | null {
  const entry = record(value);
  return entry && typeof entry['scriptpubkey_address'] === 'string'
    ? entry['scriptpubkey_address']
    : null;
}

function mapAddressTx(address: string, raw: AddressTx): BtcActivityItem | null {
  const txid = typeof raw.txid === 'string' ? raw.txid : null;
  if (!txid) return null;
  const vins = list(raw.vin);
  const vouts = list(raw.vout);
  const outgoing = vins.some((entry) => prevoutAddress(entry) === address);
  const incomingSats = vouts.reduce<bigint>((sum, entry) => {
    const value = bigintField(record(entry)?.['value']) ?? 0n;
    return voutAddress(entry) === address ? sum + value : sum;
  }, 0n);
  const outgoingSats = outgoing
    ? vins.reduce<bigint>((sum, entry) => {
        return prevoutAddress(entry) === address ? sum + (prevoutValue(entry) ?? 0n) : sum;
      }, 0n) - incomingSats
    : 0n;
  const amount = outgoing ? outgoingSats : incomingSats;
  if (amount <= 0n) return null;
  const fee = bigintField(raw.fee) ?? 0n;
  const confirmed = raw.status?.confirmed === true;
  const blockTime = numberField(raw.status?.block_time) ?? 0;
  const counterparty = outgoing
    ? (vouts.map(voutAddress).find((entry) => entry !== null && entry !== address) ?? '')
    : (vins.map(prevoutAddress).find((entry) => entry !== address) ?? '');
  return {
    chainId: 'btc',
    id: txid,
    direction: outgoing ? 'out' : 'in',
    standard: 'native',
    symbol: 'BTC',
    decimals: 8,
    amountRaw: amount.toString(),
    amount: formatUnits(amount, 8),
    counterparty,
    timestamp: blockTime,
    feeRaw: fee.toString(),
    fee: formatUnits(fee, 8),
    status: confirmed ? 'ok' : 'pending',
    hash: txid,
    comment: null,
    isScam: false,
  };
}

export async function getBtcActivity(
  address: string,
  limit: number,
  options: BtcReadOptions,
): Promise<BtcActivityItem[]> {
  if (!isValidAddress(address)) throw new Error('INVALID_BITCOIN_ADDRESS');
  const capped = Math.max(1, Math.min(limit, 50));
  const now = options.now ?? Date.now;
  return cached(
    `btc:activity:${address}:${String(capped)}`,
    TTL.activityMs,
    async () => {
      const transactions = await fetchJson<unknown[]>(
        'btc',
        `${options.config.apiBase}/address/${address}/txs`,
        { fetchImpl: options.fetchImpl, signal: options.signal },
      );
      return list(transactions)
        .map((entry) => mapAddressTx(address, (entry ?? {}) as AddressTx))
        .filter((item): item is BtcActivityItem => item !== null)
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, capped);
    },
    now,
  );
}

interface FeeRecommendation {
  halfHourFee?: unknown;
  hourFee?: unknown;
  economyFee?: unknown;
  minimumFee?: unknown;
}

function recommendedFeeRate(raw: FeeRecommendation): number {
  for (const key of ['halfHourFee', 'hourFee', 'economyFee', 'minimumFee'] as const) {
    const value = numberField(raw[key]);
    if (value !== null && value > 0) return value;
  }
  throw new ProviderError('btc');
}

export interface BtcEstimateRequest {
  from: string;
  to: string;
  amountRaw: string;
}

export async function estimateBtcFee(
  request: BtcEstimateRequest,
  options: BtcReadOptions,
): Promise<BtcFeeEstimate> {
  if (!isValidAddress(request.from) || !isValidAddress(request.to)) {
    throw new Error('INVALID_BITCOIN_ADDRESS');
  }
  if (!/^\d+$/.test(request.amountRaw) || BigInt(request.amountRaw) <= 0n) {
    throw new Error('INVALID_AMOUNT');
  }
  const [utxosRaw, feesRaw, price] = await Promise.all([
    fetchJson<unknown[]>('btc', `${options.config.apiBase}/address/${request.from}/utxo`, {
      fetchImpl: options.fetchImpl,
      signal: options.signal,
    }),
    fetchJson<FeeRecommendation>('btc', `${options.config.apiBase}/v1/fees/recommended`, {
      fetchImpl: options.fetchImpl,
      signal: options.signal,
    }),
    btcPrice(options),
  ]);
  const utxos: BtcUtxo[] = list(utxosRaw)
    .map((entry) => {
      const value = entry as UtxoEntry;
      const txid = typeof value.txid === 'string' ? value.txid : null;
      const vout = numberField(value.vout);
      const amount = bigintField(value.value);
      if (!txid || vout === null || amount === null || value.status?.confirmed !== true) {
        return null;
      }
      return { txid, vout, value: amount };
    })
    .filter((entry): entry is BtcUtxo => entry !== null);
  const feeRate = recommendedFeeRate(feesRaw);
  const selection = selectUtxos({
    utxos,
    amount: BigInt(request.amountRaw),
    feeRate,
  });
  return {
    utxos: selection.inputs.map((utxo) => ({
      txid: utxo.txid,
      vout: utxo.vout,
      value: utxo.value.toString(),
    })),
    feeRate,
    feeRaw: selection.fee.toString(),
    changeRaw: selection.change.toString(),
    changeAddress: request.from,
    inputCount: selection.inputs.length,
    vbytes: selection.vbytes,
    nativeSymbol: 'BTC',
    usdValue: usdFor(selection.fee, price),
  };
}

export async function broadcastBtcTransaction(
  rawHex: string,
  options: BtcReadOptions,
): Promise<{ txid: string; explorerUrl: string }> {
  if (!/^[0-9a-fA-F]{20,}$/.test(rawHex) || rawHex.length % 2 !== 0) {
    throw new Error('INVALID_TRANSACTION');
  }
  const response = await fetch(`${options.config.apiBase}/tx`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: rawHex,
    ...(options.signal ? { signal: options.signal } : {}),
  });
  if (!response.ok) throw new ProviderError('btc', response.status);
  const txid = (await response.text()).trim();
  if (!/^[0-9a-fA-F]{64}$/.test(txid)) throw new ProviderError('btc');
  return { txid, explorerUrl: `https://mempool.space/tx/${txid}` };
}

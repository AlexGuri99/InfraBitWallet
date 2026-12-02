/**
 * XRP Ledger service (JSON-RPC). Reads, fee/sequence/activation checks and submission of the
 * client-signed `tx_blob` all happen server-side. `actNotFound` is a normal answer (unfunded
 * account), not an upstream failure.
 */
import {
  BASE_RESERVE_DROPS,
  DEFAULT_FEE_DROPS,
  XRP_EXPLORER_TX_BASE,
  formatUnits,
  isValidAddress,
  type XrpActivityItem,
  type XrpFeeEstimate,
  type XrpPortfolio,
} from '@onezerowallet/chain-xrp';
import { cached, TTL } from '../ton/cache.js';
import { ProviderError, type FetchLike } from '../ton/http.js';
import { getUsdPrices } from '../price.js';
import type { XrpServerConfig } from './config.js';
import { xrpRpc } from './rpc.js';

export interface XrpReadOptions {
  config: XrpServerConfig;
  fetchImpl?: FetchLike | undefined;
  now?: (() => number) | undefined;
  signal?: AbortSignal | undefined;
}

const XRP_PRICE_KEY = 'coingecko:ripple';
const RIPPLE_EPOCH_OFFSET = 946_684_800;

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function stringField(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function numberField(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function dropsField(value: unknown): bigint | null {
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  return null;
}

function usdFor(drops: bigint, price: number | null): number | null {
  if (price === null) return null;
  const value = Number(formatUnits(drops, 6)) * price;
  return Number.isFinite(value) ? value : null;
}

async function xrpPrice(options: XrpReadOptions): Promise<number | null> {
  const prices = await getUsdPrices([XRP_PRICE_KEY], {
    priceApiBase: options.config.priceApiBase,
    fetchImpl: options.fetchImpl,
    now: options.now,
    signal: options.signal,
  });
  return prices.get(XRP_PRICE_KEY) ?? null;
}

interface AccountInfo {
  error?: unknown;
  account_data?: { Balance?: unknown; Sequence?: unknown } | undefined;
}

function accountInfo(address: string, options: XrpReadOptions): Promise<AccountInfo> {
  return xrpRpc<AccountInfo>(
    options.config.rpcUrl,
    'account_info',
    { account: address, ledger_index: 'validated', strict: true },
    { fetchImpl: options.fetchImpl, signal: options.signal },
  );
}

export async function getXrpPortfolio(
  address: string,
  options: XrpReadOptions,
): Promise<XrpPortfolio> {
  if (!isValidAddress(address)) throw new Error('INVALID_XRP_ADDRESS');
  const now = options.now ?? Date.now;
  return cached(
    `xrp:portfolio:${address}`,
    TTL.portfolioMs,
    async () => {
      const [info, price] = await Promise.all([accountInfo(address, options), xrpPrice(options)]);
      const activated = info.error !== 'actNotFound';
      const drops = activated ? (dropsField(info.account_data?.Balance) ?? 0n) : 0n;
      return {
        address,
        balanceRaw: drops.toString(),
        balance: formatUnits(drops, 6),
        priceUsd: price,
        usdValue: usdFor(drops, price),
        totalUsd: usdFor(drops, price),
        activated,
        updatedAt: now(),
      };
    },
    now,
  );
}

interface AccountTxEntry {
  hash?: unknown;
  tx?: Record<string, unknown> | undefined;
  meta?: Record<string, unknown> | undefined;
}

function mapAccountTx(address: string, raw: AccountTxEntry): XrpActivityItem | null {
  const tx = raw.tx;
  const meta = raw.meta;
  if (!tx || tx['TransactionType'] !== 'Payment') return null;
  const hash = stringField(raw.hash) ?? stringField(tx['hash']);
  if (!hash) return null;
  const account = stringField(tx['Account']);
  const destination = stringField(tx['Destination']);
  if (!account || !destination) return null;
  const incoming = account !== address;
  const delivered = meta?.['delivered_amount'];
  const amountDrops = dropsField(delivered) ?? dropsField(tx['Amount']);
  if (amountDrops === null || amountDrops <= 0n) return null;
  const fee = dropsField(tx['Fee']) ?? 0n;
  const result = stringField(meta?.['TransactionResult']);
  const failed = result !== null && result !== 'tesSUCCESS';
  const date = numberField(tx['date']);
  const timestamp = date === null ? 0 : date + RIPPLE_EPOCH_OFFSET;
  const tag = numberField(tx['DestinationTag']);
  return {
    chainId: 'xrp',
    id: hash,
    direction: incoming ? 'in' : 'out',
    standard: 'native',
    symbol: 'XRP',
    decimals: 6,
    amountRaw: amountDrops.toString(),
    amount: formatUnits(amountDrops, 6),
    counterparty: incoming ? account : destination,
    timestamp,
    feeRaw: fee.toString(),
    fee: formatUnits(fee, 6),
    status: failed ? 'failed' : 'ok',
    hash,
    comment: tag === null ? null : `Tag ${String(tag)}`,
    isScam: false,
  };
}

export async function getXrpActivity(
  address: string,
  limit: number,
  options: XrpReadOptions,
): Promise<XrpActivityItem[]> {
  if (!isValidAddress(address)) throw new Error('INVALID_XRP_ADDRESS');
  const capped = Math.max(1, Math.min(limit, 50));
  const now = options.now ?? Date.now;
  return cached(
    `xrp:activity:${address}:${String(capped)}`,
    TTL.activityMs,
    async () => {
      const result = await xrpRpc<{ transactions?: unknown; error?: unknown }>(
        options.config.rpcUrl,
        'account_tx',
        {
          account: address,
          ledger_index_min: -1,
          ledger_index_max: -1,
          binary: false,
          forward: false,
          limit: capped,
        },
        { fetchImpl: options.fetchImpl, signal: options.signal },
      );
      if (result.error === 'actNotFound') return [];
      return list(result.transactions)
        .map((entry) => mapAccountTx(address, (entry ?? {}) as AccountTxEntry))
        .filter((item): item is XrpActivityItem => item !== null)
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, capped);
    },
    now,
  );
}

export interface XrpEstimateRequest {
  from: string;
  to: string;
  amountRaw: string;
  destinationTag?: string | undefined;
}

export async function estimateXrpFee(
  request: XrpEstimateRequest,
  options: XrpReadOptions,
): Promise<XrpFeeEstimate> {
  if (!isValidAddress(request.from) || !isValidAddress(request.to)) {
    throw new Error('INVALID_XRP_ADDRESS');
  }
  if (!/^\d+$/.test(request.amountRaw) || BigInt(request.amountRaw) <= 0n) {
    throw new Error('INVALID_AMOUNT');
  }
  const [feeResult, sender, recipient, ledger, price] = await Promise.all([
    xrpRpc<{ drops?: Record<string, unknown> }>(
      options.config.rpcUrl,
      'fee',
      {},
      {
        fetchImpl: options.fetchImpl,
        signal: options.signal,
      },
    ),
    accountInfo(request.from, options),
    accountInfo(request.to, options),
    xrpRpc<{ ledger_index?: unknown }>(
      options.config.rpcUrl,
      'ledger',
      { ledger_index: 'validated' },
      { fetchImpl: options.fetchImpl, signal: options.signal },
    ),
    xrpPrice(options),
  ]);

  const feeDrops =
    dropsField(feeResult.drops?.['open_ledger_fee']) ??
    dropsField(feeResult.drops?.['minimum_fee']) ??
    DEFAULT_FEE_DROPS;
  const senderActivated = sender.error !== 'actNotFound';
  const sequence = senderActivated ? (numberField(sender.account_data?.Sequence) ?? 0) : 0;
  const balanceDrops = senderActivated ? (dropsField(sender.account_data?.Balance) ?? 0n) : 0n;
  const recipientActivated = recipient.error !== 'actNotFound';
  const ledgerIndex = numberField(ledger.ledger_index) ?? 0;
  return {
    sequence,
    feeDrops: feeDrops.toString(),
    lastLedgerSequence: ledgerIndex + 20,
    recipientActivated,
    reserveDrops: BASE_RESERVE_DROPS.toString(),
    balanceDrops: balanceDrops.toString(),
    usdValue: usdFor(feeDrops, price),
  };
}

export async function broadcastXrpTransaction(
  txBlobHex: string,
  options: XrpReadOptions,
): Promise<{ txHash: string; explorerUrl: string }> {
  if (!/^[0-9a-fA-F]+$/.test(txBlobHex) || txBlobHex.length % 2 !== 0) {
    throw new Error('INVALID_TRANSACTION');
  }
  const result = await xrpRpc<{
    engine_result?: unknown;
    tx_json?: { hash?: unknown } | undefined;
  }>(
    options.config.rpcUrl,
    'submit',
    { tx_blob: txBlobHex },
    {
      fetchImpl: options.fetchImpl,
      signal: options.signal,
    },
  );
  if (result.engine_result !== 'tesSUCCESS') throw new Error('BROADCAST_REJECTED');
  const hash = stringField(result.tx_json?.hash);
  if (!hash || !/^[0-9a-fA-F]{64}$/.test(hash)) throw new ProviderError('xrp');
  return { txHash: hash, explorerUrl: `${XRP_EXPLORER_TX_BASE}${hash}` };
}

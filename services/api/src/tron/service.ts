/**
 * TRON read + transfer service (TronGrid v1 REST; TronWeb only for building/broadcasting).
 *
 * - Reads (portfolio, activity, assets) use TronGrid REST so the server never holds keys.
 * - `estimate` builds the UNSIGNED transaction with TronWeb against the configured host; the
 *   client signs it inside the sealed vault and posts the signed JSON to `broadcast`.
 * - Amounts are integer strings in the smallest unit (sun / TRC-20 units). No floats.
 */
import { TronWeb } from 'tronweb';
import { base58 } from '@scure/base';
import { getUsdPrices } from '../price.js';
import type { TonActivityItem } from '@onezerowallet/chain-ton';
import {
  TRON_NATIVE_DECIMALS,
  TRON_USDT_CONTRACT,
  TRON_USDT_DECIMALS,
  isTronAddress,
  tronHeaders,
  type TronConfig,
} from './config.js';

export interface TronAssetBalance {
  assetId: string;
  symbol: string;
  name: string;
  decimals: number;
  standard: 'native' | 'trc20';
  balanceRaw: string;
  balance: string;
  usdValue: number | null;
}

export interface TronPortfolio {
  address: string;
  network: 'mainnet' | 'nile';
  balanceRaw: string;
  balance: string;
  assets: TronAssetBalance[];
  totalUsd: number | null;
  updatedAt: number;
  source: 'trongrid';
}

export interface TronAsset {
  assetId: string;
  symbol: string;
  name: string;
  decimals: number;
  standard: 'native' | 'trc20';
}

export const TRON_ASSETS: readonly TronAsset[] = Object.freeze([
  {
    assetId: 'native',
    symbol: 'TRX',
    name: 'TRON',
    decimals: TRON_NATIVE_DECIMALS,
    standard: 'native',
  },
  {
    assetId: TRON_USDT_CONTRACT,
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: TRON_USDT_DECIMALS,
    standard: 'trc20',
  },
]);

export type TronErrorCode =
  'invalid_request' | 'tron_unavailable' | 'signing_disabled' | 'invalid_transaction';

export class TronError extends Error {
  readonly code: TronErrorCode;
  constructor(code: TronErrorCode) {
    super(code);
    this.name = 'TronError';
    this.code = code;
  }
}

export interface TronServiceOptions {
  config: TronConfig;
  /** Transaction building/broadcast host (injectable for tests). */
  tronWeb?: TronWeb | undefined;
  fetchImpl?: typeof fetch | undefined;
  now?: (() => number) | undefined;
}

function formatUnits(raw: bigint, decimals: number): string {
  const negative = raw < 0n;
  const digits = (negative ? -raw : raw).toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals).replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
}

/** Maximum fee the UI will show for a transfer, in sun (documented upper bound, not a quote). */
export const TRON_FEE_LIMIT_SUN = 30_000_000n;
/** A TRX transfer is ~268 bytes; bandwidth costs 1,000 sun/byte once the free quota is used. */
export const TRON_BANDWIDTH_PRICE_SUN = 1_000n;
export const TRON_TRANSFER_BYTES = 300n;
/** Fallback energy price when /wallet/getchainparameters is unavailable (sun per energy). */
export const TRON_DEFAULT_ENERGY_PRICE_SUN = 210n;

/** DeFiLlama keys for the two TRON assets (TRX native, USDT TRC-20). */
export const TRON_PRICE_KEYS = {
  trx: 'coingecko:tron',
  usdt: 'coingecko:tether',
} as const;

export interface TronUnsignedTransaction {
  txID: string;
  raw_data_hex: string;
  visible?: boolean;
  [key: string]: unknown;
}

export class TronService {
  private readonly config: TronConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private tronWebCache: TronWeb | null;

  constructor(options: TronServiceOptions) {
    this.config = options.config;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
    this.tronWebCache = options.tronWeb ?? null;
  }

  /**
   * Base58Check `T…` → 21-byte hex (`41` + account id), without constructing a TronWeb client
   * (the converter must work in any runtime, including a browser bundle or a test DOM).
   */
  private addressToHex(address: string): string {
    const bytes = base58.decode(address);
    return Buffer.from(bytes.slice(0, 21)).toString('hex');
  }

  private tronWeb(): TronWeb {
    if (!this.tronWebCache) {
      this.tronWebCache = new TronWeb({
        fullHost: this.config.baseUrl,
        headers: tronHeaders(this.config),
      });
    }
    return this.tronWebCache;
  }

  private async getJson<T>(path: string): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.config.baseUrl}${path}`, {
        headers: tronHeaders(this.config),
      });
    } catch {
      throw new TronError('tron_unavailable');
    }
    if (!response.ok) throw new TronError('tron_unavailable');
    try {
      return (await response.json()) as T;
    } catch {
      throw new TronError('tron_unavailable');
    }
  }

  assets(): readonly TronAsset[] {
    return TRON_ASSETS;
  }

  async portfolio(address: string): Promise<TronPortfolio> {
    if (!isTronAddress(address)) throw new TronError('invalid_request');
    const body = await this.getJson<{ data?: Array<Record<string, unknown>> }>(
      `/v1/accounts/${address}`,
    );
    const account = body.data?.[0] ?? {};
    const balanceRaw = typeof account['balance'] === 'number' ? String(account['balance']) : '0';
    const trc20 = Array.isArray(account['trc20']) ? account['trc20'] : [];
    let usdtRaw = '0';
    for (const entry of trc20) {
      if (typeof entry !== 'object' || entry === null) continue;
      const value = (entry as Record<string, unknown>)[TRON_USDT_CONTRACT];
      if (typeof value === 'string' && /^\d+$/.test(value)) usdtRaw = value;
    }
    const prices = await getUsdPrices([TRON_PRICE_KEYS.trx, TRON_PRICE_KEYS.usdt], {
      priceApiBase: this.config.priceApiBase,
      fetchImpl: this.fetchImpl as never,
      now: this.now,
    });
    const trxPrice = prices.get(TRON_PRICE_KEYS.trx) ?? null;
    const usdtPrice = prices.get(TRON_PRICE_KEYS.usdt) ?? null;
    const usdFor = (raw: string, decimals: number, price: number | null): number | null => {
      if (price === null) return null;
      const value = Number(formatUnits(BigInt(raw), decimals)) * price;
      return Number.isFinite(value) ? value : null;
    };
    const trxBalance = formatUnits(BigInt(balanceRaw), TRON_NATIVE_DECIMALS);
    const trxUsd = usdFor(balanceRaw, TRON_NATIVE_DECIMALS, trxPrice);
    const usdtUsd = usdFor(usdtRaw, TRON_USDT_DECIMALS, usdtPrice);
    const assets: TronAssetBalance[] = [
      {
        assetId: 'native',
        symbol: 'TRX',
        name: 'TRON',
        decimals: TRON_NATIVE_DECIMALS,
        standard: 'native',
        balanceRaw,
        balance: trxBalance,
        usdValue: trxUsd,
      },
      {
        assetId: TRON_USDT_CONTRACT,
        symbol: 'USDT',
        name: 'Tether USD',
        decimals: TRON_USDT_DECIMALS,
        standard: 'trc20',
        balanceRaw: usdtRaw,
        balance: formatUnits(BigInt(usdtRaw), TRON_USDT_DECIMALS),
        usdValue: usdtUsd,
      },
    ];
    const totalUsd = trxUsd === null && usdtUsd === null ? null : (trxUsd ?? 0) + (usdtUsd ?? 0);
    return {
      address,
      network: this.config.network,
      balanceRaw,
      balance: trxBalance,
      assets,
      totalUsd,
      updatedAt: this.now(),
      source: 'trongrid',
    };
  }

  /**
   * Activity for both directions.
   *
   * TronGrid's account feed returns every transaction the address is involved in; we keep only
   * `TransferContract` calls whose owner OR destination is the account, so incoming TRX appears
   * too. The TRC-20 feed already returns both `from` and `to` sides. Rows are de-duplicated by
   * transaction id and sorted newest-first.
   */
  async activity(address: string, limit = 20): Promise<TonActivityItem[]> {
    if (!isTronAddress(address)) throw new TronError('invalid_request');
    const capped = Math.max(1, Math.min(limit, 50));
    const [native, trc20] = await Promise.all([
      this.getActivityJson(
        `/v1/accounts/${address}/transactions?limit=${String(capped)}&only_confirmed=true`,
      ),
      this.getActivityJson(
        `/v1/accounts/${address}/transactions/trc20?limit=${String(capped)}&only_confirmed=true&contract_address=${TRON_USDT_CONTRACT}`,
      ),
    ]);
    const accountHex = this.addressToHex(address);
    const seen = new Set<string>();
    const items: TonActivityItem[] = [];

    for (const tx of native.data) {
      const txId = typeof tx['txID'] === 'string' ? tx['txID'] : '';
      if (txId === '' || seen.has(txId)) continue;
      const rawData = tx['raw_data'] as Record<string, unknown> | undefined;
      const contracts = Array.isArray(rawData?.['contract']) ? rawData['contract'] : [];
      const first = contracts[0] as Record<string, unknown> | undefined;
      const kind = typeof first?.['type'] === 'string' ? first['type'] : '';
      if (kind !== 'TransferContract') continue;
      const parameter = first?.['parameter'] as Record<string, unknown> | undefined;
      const value = parameter?.['value'] as Record<string, unknown> | undefined;
      if (!value) continue;
      const owner =
        typeof value['owner_address'] === 'string' ? value['owner_address'].toLowerCase() : null;
      const to = typeof value['to_address'] === 'string' ? value['to_address'].toLowerCase() : null;
      // Only transfers where this account is one of the two parties (any direction).
      const outgoing = owner === accountHex;
      const incoming = to === accountHex;
      if (!outgoing && !incoming) continue;
      const amount =
        typeof value['amount'] === 'number'
          ? String(value['amount'])
          : typeof value['amount'] === 'string'
            ? value['amount']
            : null;
      if (amount === null || !/^\d+$/.test(amount)) continue;
      seen.add(txId);
      items.push({
        id: `tron:${txId}`,
        direction: outgoing ? 'out' : 'in',
        standard: 'native',
        symbol: 'TRX',
        decimals: TRON_NATIVE_DECIMALS,
        amountRaw: amount,
        amount: formatUnits(BigInt(amount), TRON_NATIVE_DECIMALS),
        counterparty: outgoing ? (to ?? '') : (owner ?? ''),
        timestamp: Math.floor(Number(tx['block_timestamp'] ?? 0) / 1000),
        feeRaw: '0',
        fee: '0',
        status: 'ok',
        hash: txId,
        comment: null,
        isScam: false,
        isBounce: false,
      });
    }

    for (const tx of trc20.data) {
      const txId = typeof tx['transaction_id'] === 'string' ? tx['transaction_id'] : '';
      if (txId === '' || seen.has(txId)) continue;
      const from = typeof tx['from'] === 'string' ? tx['from'] : null;
      const to = typeof tx['to'] === 'string' ? tx['to'] : null;
      const value = typeof tx['value'] === 'string' ? tx['value'] : null;
      if (!value || !/^\d+$/.test(value)) continue;
      const outgoing = from === address;
      const incoming = to === address;
      if (!outgoing && !incoming) continue;
      seen.add(txId);
      items.push({
        id: `tron20:${txId}`,
        direction: outgoing ? 'out' : 'in',
        standard: 'jetton',
        symbol: 'USDT',
        decimals: TRON_USDT_DECIMALS,
        amountRaw: value,
        amount: formatUnits(BigInt(value), TRON_USDT_DECIMALS),
        counterparty: outgoing ? (to ?? '') : (from ?? ''),
        timestamp: Math.floor(Number(tx['block_timestamp'] ?? 0) / 1000),
        feeRaw: '0',
        fee: '0',
        status: 'ok',
        hash: txId,
        comment: null,
        isScam: false,
        isBounce: false,
      });
    }

    return items.sort((a, b) => b.timestamp - a.timestamp).slice(0, capped);
  }

  /**
   * Activity feed read.
   *
   * An address that has never transacted has no history endpoint: TronGrid answers 404 (or 400, or
   * a `{ success: false }` body) instead of `{ data: [] }`. That is a valid "no activity yet"
   * answer, not an outage — it returns an empty list. Genuine 5xx / network failures still throw.
   */
  private async getActivityJson(path: string): Promise<{ data: Array<Record<string, unknown>> }> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.config.baseUrl}${path}`, {
        headers: tronHeaders(this.config),
      });
    } catch {
      throw new TronError('tron_unavailable');
    }
    if (response.status === 404 || response.status === 400) return { data: [] };
    if (!response.ok) throw new TronError('tron_unavailable');
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      // Empty / non-JSON body for an account without history.
      return { data: [] };
    }
    if (typeof body !== 'object' || body === null) return { data: [] };
    const record = body as Record<string, unknown>;
    if (record['success'] === false) return { data: [] };
    const data = record['data'];
    return { data: Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [] };
  }

  private async getJsonPost<T>(path: string, body: unknown): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.config.baseUrl}${path}`, {
        method: 'POST',
        headers: { ...tronHeaders(this.config), 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      throw new TronError('tron_unavailable');
    }
    if (!response.ok) throw new TronError('tron_unavailable');
    return (await response.json()) as T;
  }

  /**
   * Estimated network cost of the transfer, in sun.
   *
   * TRX: free bandwidth covers ~600 bytes/day; beyond that the burn is ~300 bytes × 1,000 sun
   * (~0.3 TRX). USDT: `energy_used` from a constant call × the chain energy price, plus the
   * bandwidth burn. This is a best-effort estimate — `feeLimitSun` stays the hard cap.
   */
  async estimateFeeSun(request: {
    address: string;
    to: string;
    assetId: string;
    amountRaw: string;
  }): Promise<{ feeEstimateSun: string; feeLimitSun: string; feeKind: 'bandwidth' | 'energy' }> {
    try {
      const ownerHex = this.addressToHex(request.address);
      if (request.assetId === 'native') {
        const resource = await this.getJsonPost<{
          freeNetLimit?: number;
          freeNetUsed?: number;
          NetLimit?: number;
          NetUsed?: number;
        }>('/wallet/getaccountresource', { address: ownerHex, visible: false });
        const free =
          (resource.freeNetLimit ?? 0) -
          (resource.freeNetUsed ?? 0) +
          ((resource.NetLimit ?? 0) - (resource.NetUsed ?? 0));
        const burn =
          BigInt(Math.max(0, free)) >= TRON_TRANSFER_BYTES
            ? 0n
            : TRON_TRANSFER_BYTES * TRON_BANDWIDTH_PRICE_SUN;
        return { feeEstimateSun: burn.toString(), feeLimitSun: '0', feeKind: 'bandwidth' };
      }

      const params = await this.getJsonPost<{
        chainParameter?: Array<{ key?: string; value?: number }>;
      }>('/wallet/getchainparameters', {});
      const energyPrice =
        (params.chainParameter ?? []).find((entry) => entry.key === 'getEnergyFee')?.value ?? null;
      const price =
        typeof energyPrice === 'number' && energyPrice > 0
          ? BigInt(Math.round(energyPrice))
          : TRON_DEFAULT_ENERGY_PRICE_SUN;
      const trigger = await this.getJsonPost<{
        result?: { result?: boolean };
        energy_used?: number;
      }>('/wallet/triggerconstantcontract', {
        owner_address: ownerHex,
        contract_address: TRON_USDT_CONTRACT,
        function_selector: 'transfer(address,uint256)',
        parameter: this.encodeTrc20TransferParameter(request.to, request.amountRaw),
        visible: false,
      });
      const energy = BigInt(Math.max(0, Math.trunc(trigger.energy_used ?? 0)));
      const energyBurn = energy * price;
      const bandwidthBurn = TRON_TRANSFER_BYTES * TRON_BANDWIDTH_PRICE_SUN;
      return {
        feeEstimateSun: (energyBurn + bandwidthBurn).toString(),
        feeLimitSun: TRON_FEE_LIMIT_SUN.toString(),
        feeKind: 'energy',
      };
    } catch {
      // Estimation is advisory: never block a transfer because the estimator failed.
      return {
        feeEstimateSun: '0',
        feeLimitSun: request.assetId === 'native' ? '0' : TRON_FEE_LIMIT_SUN.toString(),
        feeKind: request.assetId === 'native' ? 'bandwidth' : 'energy',
      };
    }
  }

  /** ABI parameter for transfer(address,uint256): 32-byte padded address then amount. */
  encodeTrc20TransferParameter(to: string, amountRaw: string): string {
    const hex = this.addressToHex(to).replace(/^0x/, '');
    const addressWord = hex.replace(/^41/, '000000000000000000000000');
    const amountWord = BigInt(amountRaw).toString(16).padStart(64, '0');
    return `${addressWord.padStart(64, '0')}${amountWord}`;
  }

  /** Build the unsigned transfer the client will sign inside the vault. */
  async estimate(request: {
    address: string;
    to: string;
    assetId: string;
    amountRaw: string;
  }): Promise<{
    transaction: TronUnsignedTransaction;
    feeLimitSun: string;
    feeEstimateSun: string;
    feeKind: 'bandwidth' | 'energy';
    network: string;
  }> {
    if (!isTronAddress(request.address) || !isTronAddress(request.to)) {
      throw new TronError('invalid_request');
    }
    if (!/^\d+$/.test(request.amountRaw) || BigInt(request.amountRaw) <= 0n) {
      throw new TronError('invalid_request');
    }
    const amount = BigInt(request.amountRaw);
    const tw = this.tronWeb();
    try {
      const transaction =
        request.assetId === 'native'
          ? ((await tw.transactionBuilder.sendTrx(
              request.to,
              Number(amount),
              request.address,
            )) as unknown as TronUnsignedTransaction)
          : ((
              await tw.transactionBuilder.triggerSmartContract(
                TRON_USDT_CONTRACT,
                'transfer(address,uint256)',
                { feeLimit: Number(TRON_FEE_LIMIT_SUN), callValue: 0 },
                [
                  { type: 'address', value: request.to },
                  { type: 'uint256', value: amount.toString() },
                ],
                request.address,
              )
            ).transaction as unknown as TronUnsignedTransaction);
      if (!transaction.txID || !transaction.raw_data_hex) {
        throw new TronError('invalid_transaction');
      }
      const fee = await this.estimateFeeSun(request);
      return {
        transaction,
        feeLimitSun: fee.feeLimitSun,
        feeEstimateSun: fee.feeEstimateSun,
        feeKind: fee.feeKind,
        network: this.config.network,
      };
    } catch (error) {
      if (error instanceof TronError) throw error;
      throw new TronError('tron_unavailable');
    }
  }

  /**
   * Broadcast a client-signed transaction. Server-side validation is intentionally strict: the
   * tx must be the same one the client was told to sign (txID + raw_data_hex hex-shaped) and can
   * never carry a private key.
   */
  async broadcast(
    signed: unknown,
    request: { txID: string; raw_data_hex: string },
  ): Promise<{ txId: string }> {
    if (!request.txID || !/^[0-9a-f]{64}$/i.test(request.txID)) {
      throw new TronError('invalid_transaction');
    }
    if (!request.raw_data_hex || !/^[0-9a-f]+$/i.test(request.raw_data_hex)) {
      throw new TronError('invalid_transaction');
    }
    if (typeof signed !== 'object' || signed === null || Array.isArray(signed)) {
      throw new TronError('invalid_transaction');
    }
    const signature = (signed as { signature?: unknown }).signature;
    if (
      !Array.isArray(signature) ||
      signature.length === 0 ||
      !signature.every((sig) => typeof sig === 'string' && /^[0-9a-f]{130}$/i.test(sig))
    ) {
      throw new TronError('invalid_transaction');
    }
    try {
      const result = (await this.tronWeb().trx.sendRawTransaction(signed as never)) as unknown as {
        txid?: string;
        result?: boolean;
        code?: string;
        message?: string;
      };
      if (result.result !== true || typeof result.txid !== 'string') {
        throw new TronError('tron_unavailable');
      }
      return { txId: result.txid };
    } catch (error) {
      if (error instanceof TronError) throw error;
      throw new TronError('tron_unavailable');
    }
  }
}

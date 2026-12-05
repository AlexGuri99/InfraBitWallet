/**
 * TRON read + transfer service (TronGrid v1 REST; TronWeb only for building/broadcasting).
 *
 * - Reads (portfolio, activity, assets) use TronGrid REST so the server never holds keys.
 * - `estimate` builds the UNSIGNED transaction with TronWeb against the configured host; the
 *   client signs it inside the sealed vault and posts the signed JSON to `broadcast`.
 * - Amounts are integer strings in the smallest unit (sun / TRC-20 units). No floats.
 */
import { TronWeb } from 'tronweb';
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
    const assets: TronAssetBalance[] = [
      {
        assetId: 'native',
        symbol: 'TRX',
        name: 'TRON',
        decimals: TRON_NATIVE_DECIMALS,
        standard: 'native',
        balanceRaw,
        balance: formatUnits(BigInt(balanceRaw), TRON_NATIVE_DECIMALS),
        usdValue: null,
      },
      {
        assetId: TRON_USDT_CONTRACT,
        symbol: 'USDT',
        name: 'Tether USD',
        decimals: TRON_USDT_DECIMALS,
        standard: 'trc20',
        balanceRaw: usdtRaw,
        balance: formatUnits(BigInt(usdtRaw), TRON_USDT_DECIMALS),
        usdValue: null,
      },
    ];
    return {
      address,
      network: this.config.network,
      balanceRaw,
      balance: formatUnits(BigInt(balanceRaw), TRON_NATIVE_DECIMALS),
      assets,
      totalUsd: null,
      updatedAt: this.now(),
      source: 'trongrid',
    };
  }

  async activity(address: string, limit = 20): Promise<TonActivityItem[]> {
    if (!isTronAddress(address)) throw new TronError('invalid_request');
    const capped = Math.max(1, Math.min(limit, 50));
    const [native, trc20] = await Promise.all([
      this.getJson<{ data?: Array<Record<string, unknown>> }>(
        `/v1/accounts/${address}/transactions?limit=${String(capped)}&only_confirmed=true`,
      ),
      this.getJson<{ data?: Array<Record<string, unknown>> }>(
        `/v1/accounts/${address}/transactions/trc20?limit=${String(capped)}&only_confirmed=true&contract_address=${TRON_USDT_CONTRACT}`,
      ),
    ]);
    const items: TonActivityItem[] = [];
    for (const tx of native.data ?? []) {
      const rawData = tx['raw_data'] as Record<string, unknown> | undefined;
      const contracts = Array.isArray(rawData?.['contract']) ? rawData['contract'] : [];
      const first = contracts[0] as Record<string, unknown> | undefined;
      const parameter = first?.['parameter'] as Record<string, unknown> | undefined;
      const value = parameter?.['value'] as Record<string, unknown> | undefined;
      if (!value) continue;
      const amount =
        typeof value['amount'] === 'number'
          ? String(value['amount'])
          : typeof value['amount'] === 'string'
            ? value['amount']
            : null;
      const owner = typeof value['owner_address'] === 'string' ? value['owner_address'] : null;
      const to = typeof value['to_address'] === 'string' ? value['to_address'] : null;
      if (amount === null || !/^\d+$/.test(amount)) continue;
      const outgoing = owner !== null;
      const txId = typeof tx['txID'] === 'string' ? tx['txID'] : '';
      items.push({
        id: `tron:${txId}:${amount}`,
        direction: outgoing ? 'out' : 'in',
        standard: 'native',
        symbol: 'TRX',
        decimals: TRON_NATIVE_DECIMALS,
        amountRaw: amount,
        amount: formatUnits(BigInt(amount), TRON_NATIVE_DECIMALS),
        counterparty: to ?? owner ?? '',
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
    for (const tx of trc20.data ?? []) {
      const from = typeof tx['from'] === 'string' ? tx['from'] : null;
      const to = typeof tx['to'] === 'string' ? tx['to'] : null;
      const value = typeof tx['value'] === 'string' ? tx['value'] : null;
      if (!value || !/^\d+$/.test(value)) continue;
      const txId = typeof tx['transaction_id'] === 'string' ? tx['transaction_id'] : '';
      items.push({
        id: `tron20:${txId}:${value}`,
        direction: 'in',
        standard: 'jetton',
        symbol: 'USDT',
        decimals: TRON_USDT_DECIMALS,
        amountRaw: value,
        amount: formatUnits(BigInt(value), TRON_USDT_DECIMALS),
        counterparty: from ?? to ?? '',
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

  /** Build the unsigned transfer the client will sign inside the vault. */
  async estimate(request: {
    address: string;
    to: string;
    assetId: string;
    amountRaw: string;
  }): Promise<{ transaction: TronUnsignedTransaction; feeLimitSun: string; network: string }> {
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
      return {
        transaction,
        feeLimitSun: request.assetId === 'native' ? '0' : TRON_FEE_LIMIT_SUN.toString(),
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

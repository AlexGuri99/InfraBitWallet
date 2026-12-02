/**
 * Solana read/write service: portfolio, activity, fee estimation and broadcast.
 *
 * All RPC and price traffic is server-side. Fail-closed rules: missing RPC → ProviderError;
 * unknown token mints are ignored; a fee outage yields `usdValue: null`; a malformed signed
 * transaction is rejected before any network call.
 */
import {
  ATA_RENT_LAMPORTS,
  BASE_FEE_LAMPORTS,
  MAX_TRANSACTION_BYTES,
  NATIVE_SOL_PRICE_KEY,
  SOL_EXPLORER_TX_BASE,
  SOL_NATIVE_ASSET_ID,
  SOL_TOKENS,
  TOKEN_PROGRAM_ID,
  deriveAssociatedTokenAddress,
  findSolToken,
  formatUnits,
  isValidAddress,
  type SolActivityItem,
  type SolAssetBalance,
  type SolBroadcastResult,
  type SolFeeEstimate,
  type SolFeeEstimateRequest,
  type SolPortfolio,
  type SolTokenConfig,
} from '@onezerowallet/chain-sol';
import { base58, base64 } from '@scure/base';
import { cached, TTL } from '../ton/cache.js';
import { ProviderError, type FetchLike } from '../ton/http.js';
import type { SolServerConfig } from './config.js';
import { getSolPrices } from './price.js';
import { solRpcCall } from './rpc.js';

export interface SolReadOptions {
  config: SolServerConfig;
  fetchImpl?: FetchLike | undefined;
  now?: (() => number) | undefined;
  signal?: AbortSignal | undefined;
}

const MAX_ACTIVITY = 50;

interface BalanceResult {
  value?: unknown;
}

interface TokenAccount {
  account?: {
    data?: {
      parsed?: {
        info?: {
          mint?: unknown;
          tokenAmount?: { amount?: unknown; decimals?: unknown } | undefined;
        };
      };
    };
  };
}

interface TokenAccountsResult {
  value?: unknown;
}

interface TokenBalance {
  accountIndex?: unknown;
  mint?: unknown;
  owner?: unknown;
  uiTokenAmount?: { amount?: unknown; decimals?: unknown } | undefined;
}

interface ParsedInstruction {
  program?: unknown;
  parsed?: { type?: unknown; info?: Record<string, unknown> } | undefined;
}

interface TransactionResult {
  blockTime?: unknown;
  meta?:
    | {
        err?: unknown;
        fee?: unknown;
        preBalances?: unknown;
        postBalances?: unknown;
        preTokenBalances?: unknown;
        postTokenBalances?: unknown;
      }
    | null
    | undefined;
  transaction?: {
    message?: {
      accountKeys?: unknown;
      instructions?: unknown;
    };
  };
}

interface SignatureInfo {
  signature?: unknown;
  blockTime?: unknown;
  err?: unknown;
}

function numberField(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function bigintField(value: unknown): bigint | null {
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  return null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function accountKeyAt(value: unknown): string | null {
  if (typeof value === 'string') return value;
  const entry = record(value);
  return entry && typeof entry['pubkey'] === 'string' ? entry['pubkey'] : null;
}

function usdFor(raw: bigint, decimals: number, price: number | null): number | null {
  if (price === null) return null;
  const value = Number(formatUnits(raw, decimals)) * price;
  return Number.isFinite(value) ? value : null;
}

function tokenBalance(
  entry: TokenBalance,
  owner: string,
  mint: string,
): { amount: bigint; decimals: number } | null {
  if (entry.owner !== owner || entry.mint !== mint) return null;
  const amount = bigintField(entry.uiTokenAmount?.amount);
  const decimals = numberField(entry.uiTokenAmount?.decimals);
  if (amount === null || decimals === null) return null;
  return { amount, decimals };
}

function sumTokenBalances(entries: readonly TokenBalance[], owner: string, mint: string): bigint {
  let total = 0n;
  for (const entry of entries) {
    const parsed = tokenBalance(entry, owner, mint);
    if (parsed) total += parsed.amount;
  }
  return total;
}

export async function getSolPortfolio(
  address: string,
  options: SolReadOptions,
): Promise<SolPortfolio> {
  if (!isValidAddress(address)) throw new Error('INVALID_SOLANA_ADDRESS');
  const now = options.now ?? Date.now;
  return cached(
    `sol:portfolio:${address}`,
    TTL.portfolioMs,
    async () => {
      const [balance, tokenAccounts] = await Promise.all([
        solRpcCall<BalanceResult>(
          options.config.rpcUrl,
          'getBalance',
          [address, { commitment: 'confirmed' }],
          { fetchImpl: options.fetchImpl, signal: options.signal },
        ),
        solRpcCall<TokenAccountsResult>(
          options.config.rpcUrl,
          'getTokenAccountsByOwner',
          [
            address,
            { programId: TOKEN_PROGRAM_ID },
            { encoding: 'jsonParsed', commitment: 'confirmed' },
          ],
          { fetchImpl: options.fetchImpl, signal: options.signal },
        ),
      ]);

      const lamports = bigintField(balance.value) ?? 0n;
      const held = new Map<string, bigint>();
      for (const raw of list(tokenAccounts.value)) {
        const info = (raw as TokenAccount).account?.data?.parsed?.info;
        const mint = info?.mint;
        const amount = bigintField(info?.tokenAmount?.amount);
        if (typeof mint === 'string' && amount !== null && findSolToken(mint)) {
          held.set(mint, (held.get(mint) ?? 0n) + amount);
        }
      }

      const prices = await getSolPrices(
        [NATIVE_SOL_PRICE_KEY, ...SOL_TOKENS.map((token) => token.priceKey)],
        options,
      );
      const assets: SolAssetBalance[] = [
        {
          assetId: SOL_NATIVE_ASSET_ID,
          symbol: 'SOL',
          name: 'Solana',
          decimals: 9,
          standard: 'native',
          balanceRaw: lamports.toString(),
          balance: formatUnits(lamports, 9),
          priceUsd: prices.get(NATIVE_SOL_PRICE_KEY) ?? null,
          usdValue: usdFor(lamports, 9, prices.get(NATIVE_SOL_PRICE_KEY) ?? null),
          pinned: true,
        },
        ...SOL_TOKENS.map((token): SolAssetBalance => {
          const amount = held.get(token.mint) ?? 0n;
          return {
            assetId: token.mint,
            symbol: token.symbol,
            name: token.name,
            decimals: token.decimals,
            standard: 'token',
            balanceRaw: amount.toString(),
            balance: formatUnits(amount, token.decimals),
            priceUsd: prices.get(token.priceKey) ?? null,
            usdValue: usdFor(amount, token.decimals, prices.get(token.priceKey) ?? null),
            pinned: true,
          };
        }),
      ];
      const totalUsd = assets.reduce((sum, asset) => sum + (asset.usdValue ?? 0), 0);
      return { address, assets, totalUsd, updatedAt: now() };
    },
    now,
  );
}

function tokenInstructionInfo(
  instructions: readonly ParsedInstruction[],
  mint: string,
  owner: string,
): { counterparty: string; direction: 'in' | 'out' } | null {
  for (const instruction of instructions) {
    const parsed = instruction.parsed;
    if (!parsed || (parsed.type !== 'transferChecked' && parsed.type !== 'transfer')) continue;
    const info = parsed.info;
    if (!info || info['mint'] !== mint) continue;
    const source = typeof info['source'] === 'string' ? info['source'] : null;
    const destination = typeof info['destination'] === 'string' ? info['destination'] : null;
    const authority = typeof info['authority'] === 'string' ? info['authority'] : null;
    if (authority === owner) {
      return { counterparty: destination ?? '', direction: 'out' };
    }
    return { counterparty: source ?? '', direction: 'in' };
  }
  return null;
}

function mapTransaction(
  address: string,
  signature: string,
  tx: TransactionResult,
): SolActivityItem[] {
  const meta = tx.meta;
  if (!meta) return [];
  const fee = bigintField(meta.fee) ?? 0n;
  const timestamp = numberField(tx.blockTime) ?? 0;
  const status = meta.err ? 'failed' : 'ok';
  const keys = list(tx.transaction?.message?.accountKeys).map(accountKeyAt);
  const ownerIndex = keys.indexOf(address);
  const instructions = list(tx.transaction?.message?.instructions) as ParsedInstruction[];
  const pre = list(meta.preBalances).map((value) => bigintField(value) ?? 0n);
  const post = list(meta.postBalances).map((value) => bigintField(value) ?? 0n);
  const preTokens = list(meta.preTokenBalances) as TokenBalance[];
  const postTokens = list(meta.postTokenBalances) as TokenBalance[];
  const items: SolActivityItem[] = [];

  if (ownerIndex >= 0) {
    const before = pre[ownerIndex] ?? 0n;
    const after = post[ownerIndex] ?? 0n;
    const delta = after - before;
    const transfer = instructions.find((instruction) => {
      const info = instruction.parsed?.info;
      if (!info || instruction.program !== 'system' || instruction.parsed?.type !== 'transfer') {
        return false;
      }
      return info['source'] === address || info['destination'] === address;
    });
    if (transfer && delta !== 0n) {
      const info = transfer.parsed?.info ?? {};
      const incoming = delta > 0n;
      // Outgoing balances include the network fee; the amount sent is delta + fee.
      const amount = incoming ? delta : -delta - fee;
      if (amount > 0n) {
        items.push({
          chainId: 'sol',
          id: signature,
          direction: incoming ? 'in' : 'out',
          standard: 'native',
          symbol: 'SOL',
          decimals: 9,
          amountRaw: amount.toString(),
          amount: formatUnits(amount, 9),
          counterparty: (() => {
            const value = incoming ? info['source'] : info['destination'];
            return typeof value === 'string' ? value : '';
          })(),
          timestamp,
          feeRaw: fee.toString(),
          fee: formatUnits(fee, 9),
          status,
          hash: signature,
          comment: null,
          isScam: false,
        });
      }
    }
  }

  for (const token of SOL_TOKENS) {
    const delta =
      sumTokenBalances(postTokens, address, token.mint) -
      sumTokenBalances(preTokens, address, token.mint);
    if (delta === 0n) continue;
    const routing = tokenInstructionInfo(instructions, token.mint, address);
    if (!routing) continue;
    const incoming = delta > 0n;
    items.push({
      chainId: 'sol',
      id: `${signature}:${token.mint}`,
      direction: incoming ? 'in' : 'out',
      standard: 'token',
      symbol: token.symbol,
      decimals: token.decimals,
      amountRaw: (incoming ? delta : -delta).toString(),
      amount: formatUnits(incoming ? delta : -delta, token.decimals),
      counterparty: routing.counterparty,
      timestamp,
      feeRaw: fee.toString(),
      fee: formatUnits(fee, 9),
      status,
      hash: signature,
      comment: null,
      isScam: false,
    });
  }

  return items;
}

export async function getSolActivity(
  address: string,
  limit: number,
  options: SolReadOptions,
): Promise<SolActivityItem[]> {
  if (!isValidAddress(address)) throw new Error('INVALID_SOLANA_ADDRESS');
  const capped = Math.max(1, Math.min(limit, MAX_ACTIVITY));
  const now = options.now ?? Date.now;
  return cached(
    `sol:activity:${address}:${String(capped)}`,
    TTL.activityMs,
    async () => {
      const signatures = await solRpcCall<unknown[]>(
        options.config.rpcUrl,
        'getSignaturesForAddress',
        [address, { limit: capped, commitment: 'confirmed' }],
        { fetchImpl: options.fetchImpl, signal: options.signal },
      );
      const entries = list(signatures) as SignatureInfo[];
      const transactions = await Promise.all(
        entries.map(async (entry) => {
          const signature = typeof entry.signature === 'string' ? entry.signature : null;
          if (!signature) return null;
          try {
            return {
              signature,
              tx: await solRpcCall<TransactionResult>(
                options.config.rpcUrl,
                'getTransaction',
                [
                  signature,
                  {
                    encoding: 'jsonParsed',
                    maxSupportedTransactionVersion: 0,
                    commitment: 'confirmed',
                  },
                ],
                { fetchImpl: options.fetchImpl, signal: options.signal },
              ),
            };
          } catch {
            return null;
          }
        }),
      );
      const items: SolActivityItem[] = [];
      for (const entry of transactions) {
        if (!entry) continue;
        items.push(...mapTransaction(address, entry.signature, entry.tx));
      }
      return items.sort((a, b) => b.timestamp - a.timestamp).slice(0, capped);
    },
    now,
  );
}

function tokenConfigFor(assetId: string): SolTokenConfig | undefined {
  if (assetId === SOL_NATIVE_ASSET_ID) return undefined;
  const token = findSolToken(assetId);
  if (!token) throw new Error('TOKEN_NOT_ALLOWLISTED');
  return token;
}

export async function estimateSolFee(
  request: SolFeeEstimateRequest,
  options: SolReadOptions,
): Promise<SolFeeEstimate> {
  if (!isValidAddress(request.from) || !isValidAddress(request.to)) {
    throw new Error('INVALID_SOLANA_ADDRESS');
  }
  if (!/^\d+$/.test(request.amountRaw) || BigInt(request.amountRaw) <= 0n) {
    throw new Error('INVALID_AMOUNT');
  }
  const token = tokenConfigFor(request.assetId);
  const latest = await solRpcCall<{
    value?: { blockhash?: unknown; lastValidBlockHeight?: unknown };
  }>(options.config.rpcUrl, 'getLatestBlockhash', [{ commitment: 'confirmed' }], {
    fetchImpl: options.fetchImpl,
    signal: options.signal,
  });
  const blockhash = latest.value?.blockhash;
  const lastValidBlockHeight = numberField(latest.value?.lastValidBlockHeight);
  if (typeof blockhash !== 'string' || lastValidBlockHeight === null) {
    throw new ProviderError('sol');
  }

  let requiresAtaCreation = false;
  if (token) {
    const ata = deriveAssociatedTokenAddress(request.to, token.mint);
    const account = await solRpcCall<{ value?: unknown }>(
      options.config.rpcUrl,
      'getAccountInfo',
      [ata, { encoding: 'base64', commitment: 'confirmed' }],
      { fetchImpl: options.fetchImpl, signal: options.signal },
    );
    requiresAtaCreation = account.value === null || account.value === undefined;
  }
  const ataRent = requiresAtaCreation ? ATA_RENT_LAMPORTS : 0n;
  const feeRaw = BASE_FEE_LAMPORTS + ataRent;
  const prices = await getSolPrices([NATIVE_SOL_PRICE_KEY], options);
  return {
    recentBlockhash: blockhash,
    lastValidBlockHeight,
    baseFeeRaw: BASE_FEE_LAMPORTS.toString(),
    ataRentRaw: ataRent.toString(),
    feeRaw: feeRaw.toString(),
    requiresAtaCreation,
    nativeSymbol: 'SOL',
    usdValue: usdFor(feeRaw, 9, prices.get(NATIVE_SOL_PRICE_KEY) ?? null),
  };
}

function isSignature(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    return base58.decode(value).length === 64;
  } catch {
    return false;
  }
}

export async function broadcastSolTransaction(
  payloadBase64: string,
  options: SolReadOptions,
): Promise<SolBroadcastResult> {
  let bytes: Uint8Array;
  try {
    bytes = base64.decode(payloadBase64);
  } catch {
    throw new Error('INVALID_TRANSACTION');
  }
  if (bytes.length <= 64 || bytes.length > MAX_TRANSACTION_BYTES) {
    throw new Error('INVALID_TRANSACTION');
  }
  const signature = await solRpcCall<string>(
    options.config.rpcUrl,
    'sendTransaction',
    [payloadBase64, { encoding: 'base64', preflightCommitment: 'confirmed' }],
    { fetchImpl: options.fetchImpl, signal: options.signal },
  );
  if (!isSignature(signature)) throw new ProviderError('sol');
  return {
    signature,
    explorerUrl: `${SOL_EXPLORER_TX_BASE}${signature}`,
  };
}

/**
 * Chain-agnostic contracts shared by every chain package, the Mini App and the API.
 *
 * The goal is that UI and API code look chains up through a ChainRegistry instead of branching on
 * `'ton'` everywhere. Each chain package implements ChainAdapter once; adding a chain becomes a
 * registration, not a refactor.
 *
 * Nothing here touches keys: signing is delegated through ChainSigner, which the vault session
 * implements. Amounts are decimal integer strings (smallest unit) or bigint, never floats.
 */

/** Stable identifiers for the chains this wallet can manage. */
export type ChainId = 'ton' | 'evm' | 'sol' | 'btc' | 'xrp' | 'tron';

/** Derivation/execution families. Several ChainIds can share a family (Base/BNB → 'evm'). */
export type ChainFamily = 'ton' | 'evm' | 'solana' | 'utxo' | 'xrpl' | 'tron';

/** What a chain can actually do today. The UI renders actions from these flags. */
export interface ChainCapabilities {
  send: boolean;
  receive: boolean;
  swap: boolean;
  stake: boolean;
  /** Text memo / comment support. */
  memo: boolean;
  /** XRP destination tag / XLM-style memo id. */
  destinationTag: boolean;
  /** Human-readable name resolution (e.g. TON DNS). */
  dns: boolean;
}

/** Static, non-secret description of a chain. Coin symbols are data, never UI constants. */
export interface ChainMetadata {
  id: ChainId;
  family: ChainFamily;
  name: string;
  nativeSymbol: string;
  nativeDecimals: number;
  /** Explorer link for a transaction hash. */
  explorerTxUrl: (txHash: string) => string;
  capabilities: ChainCapabilities;
}

/** One asset balance, tagged with its chain so unified portfolio lists can merge cleanly. */
export interface ChainAsset {
  chainId: ChainId;
  /** 'native' for the chain's coin, otherwise the chain-specific token id. */
  assetId: string;
  symbol: string;
  name: string;
  decimals: number;
  standard: 'native' | 'token';
  /** Smallest-unit balance as a decimal integer string. */
  balanceRaw: string;
  /** Human-readable balance. */
  balance: string;
  usdValue: number | null;
}

/** One activity entry, tagged with its chain for unified activity lists. */
export interface ChainActivityItem {
  chainId: ChainId;
  id: string;
  direction: 'in' | 'out';
  standard: 'native' | 'token';
  symbol: string;
  decimals: number;
  amountRaw: string;
  amount: string;
  counterparty: string;
  /** Epoch seconds from the chain. */
  timestamp: number;
  feeRaw: string;
  fee: string;
  status: 'ok' | 'failed' | 'pending';
  hash: string;
  comment: string | null;
  /** True when the transfer bounced/was refunded (chain-specific, optional). */
  isBounce?: boolean | undefined;
  isScam: boolean;
}

export interface ChainPortfolio {
  chainId: ChainId;
  address: string;
  assets: ChainAsset[];
  totalUsd: number | null;
  /** Epoch ms when the upstream data was fetched. */
  updatedAt: number;
}

export interface ChainAddressValidation {
  valid: boolean;
  /** Canonical form when the chain has one (raw address, checksummed address…). */
  normalized?: string | undefined;
  warnings: string[];
}

export interface ChainRequestOptions {
  signal?: AbortSignal | undefined;
}

export interface ChainActivityOptions extends ChainRequestOptions {
  limit?: number | undefined;
}

/** What the caller wants to send. Chain-agnostic; adapters add chain context in the draft. */
export interface ChainTransferRequest {
  from: string;
  to: string;
  /** Smallest-unit amount as a decimal integer string. */
  amountRaw: string;
  /** 'native' or a chain-specific token id. */
  assetId: string;
  /** Display-only symbol for the human-readable summary (balances come from the portfolio). */
  assetSymbol?: string | undefined;
  /** Display-only decimals for the human-readable summary (defaults to the native decimals). */
  assetDecimals?: number | undefined;
  memo?: string | undefined;
  destinationTag?: string | undefined;
}

/** An unsigned transfer description. Nothing has been signed yet. */
export interface ChainTransferDraft {
  chainId: ChainId;
  request: ChainTransferRequest;
  /** Human-readable summary generated from the request (shown before signing). */
  summary: string;
  /** Chain-specific opaque data the adapter needs to build the signed payload. */
  context?: unknown;
}

/** A signed payload ready to broadcast. */
export interface ChainSignedTransfer {
  chainId: ChainId;
  /** Serialized signed payload (base64 BoC, RLP hex, …). */
  payload: string;
  /** Locally computed transaction/message hash when known before broadcast. */
  localHash?: string | undefined;
  summary: string;
}

export interface ChainBroadcastResult {
  txHash: string;
  explorerUrl: string;
}

export interface ChainFeeEstimate {
  /** Network fee in the chain's smallest unit. */
  nativeAssetAmount: bigint;
  usdValue: number | null;
  breakdown: Record<string, bigint>;
}

export type ChainSignatureResult =
  { ok: true; signature: Uint8Array } | { ok: false; error: string };

/**
 * Signing delegation. The vault session satisfies this shape for TON today; future chain adapters
 * add their chain to the session. The adapter builds the payload and shows it before signing.
 */
export interface ChainSigner {
  signDigest(chainId: ChainId, accountIndex: number, digest: Uint8Array): ChainSignatureResult;
}

/** One chain implementation. Every method is chain-specific; the shapes are not. */
export interface ChainAdapter {
  readonly metadata: ChainMetadata;
  validateAddress(address: string): ChainAddressValidation;
  getPortfolio(address: string, options?: ChainRequestOptions): Promise<ChainPortfolio>;
  getActivity(address: string, options?: ChainActivityOptions): Promise<ChainActivityItem[]>;
  estimateFee(request: ChainTransferRequest): Promise<ChainFeeEstimate>;
  buildTransfer(request: ChainTransferRequest): Promise<ChainTransferDraft>;
  signTransfer(draft: ChainTransferDraft, signer: ChainSigner): Promise<ChainSignedTransfer>;
  broadcast(signed: ChainSignedTransfer): Promise<ChainBroadcastResult>;
}

export interface ChainRegistrationOptions {
  /** Enabled chains are the ones the UI may offer. Default true. */
  enabled?: boolean | undefined;
}

interface RegisteredChain {
  adapter: ChainAdapter;
  enabled: boolean;
}

/**
 * Lookup table for chain adapters. UI/API code asks the registry instead of importing a chain
 * package directly, so enabling a chain is a one-line change.
 */
export class ChainRegistry {
  private readonly chains = new Map<ChainId, RegisteredChain>();

  /** Register an adapter. Throws when the id is already registered (no silent overrides). */
  register(adapter: ChainAdapter, options: ChainRegistrationOptions = {}): this {
    const id = adapter.metadata.id;
    if (this.chains.has(id)) throw new Error(`CHAIN_ALREADY_REGISTERED: ${id}`);
    this.chains.set(id, { adapter, enabled: options.enabled ?? true });
    return this;
  }

  /** The adapter for a chain id, enabled or not, or undefined. */
  get(id: ChainId): ChainAdapter | undefined {
    return this.chains.get(id)?.adapter;
  }

  /** The adapter only when the chain is enabled (what UI flows should use). */
  getEnabled(id: ChainId): ChainAdapter | undefined {
    const entry = this.chains.get(id);
    return entry?.enabled === true ? entry.adapter : undefined;
  }

  has(id: ChainId): boolean {
    return this.chains.has(id);
  }

  /** Adapters the UI may offer, in registration order. */
  listEnabled(): ChainAdapter[] {
    return [...this.chains.values()].filter((entry) => entry.enabled).map((entry) => entry.adapter);
  }

  /** Every registered adapter, in registration order. */
  listAll(): ChainAdapter[] {
    return [...this.chains.values()].map((entry) => entry.adapter);
  }
}

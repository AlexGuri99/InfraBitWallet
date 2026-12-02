/**
 * Solana Mainnet constants and the curated SPL token allowlist.
 *
 * Sources (fetched 2026-12-02):
 * - System / Token / Associated Token program ids: https://docs.solana.com/developing/runtime-facilities/programs
 * - USDC mint: https://developers.circle.com/stablecoins/usdc-contract-addresses (Solana section)
 * - USDT mint: https://tether.to/en/supported-protocols/ and the Solana token registry
 * - Wrapped SOL mint (price key): https://github.com/solana-labs/token-list
 *
 * Only these mints are displayed or spendable; anything else is spam for this wallet. Adding a
 * token is a reviewed change to this file.
 */

export const SOL_DECIMALS = 9;
export const LAMPORTS_PER_SOL = 1_000_000_000n;

export const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111';
export const TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const ASSOCIATED_TOKEN_PROGRAM_ID = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';

/** Wrapped SOL mint — used only for the native price key. */
export const WRAPPED_SOL_MINT = 'So11111111111111111111111111111111111111112';
export const NATIVE_SOL_PRICE_KEY = `solana:${WRAPPED_SOL_MINT}`;

/** A transaction base fee is 5,000 lamports per signature. */
export const BASE_FEE_LAMPORTS = 5_000n;
/** Rent-exempt minimum for a 165-byte SPL token account (0.00203928 SOL). */
export const ATA_RENT_LAMPORTS = 2_039_280n;
/** Solana packet limit for a transaction. */
export const MAX_TRANSACTION_BYTES = 1232;

export const SOL_EXPLORER_TX_BASE = 'https://solscan.io/tx/';

export interface SolTokenConfig {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  /** DeFiLlama coin key (`solana:<mint>`). */
  priceKey: string;
}

export const SOL_TOKENS: readonly SolTokenConfig[] = Object.freeze([
  {
    mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 6,
    priceKey: 'solana:EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  },
  {
    mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: 6,
    priceKey: 'solana:Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
  },
] as const);

export const SOL_NATIVE_ASSET_ID = 'native' as const;

export function findSolToken(mint: string): SolTokenConfig | undefined {
  const key = mint.toLowerCase();
  return SOL_TOKENS.find((token) => token.mint.toLowerCase() === key);
}

export function isSolMintAllowlisted(mint: string): boolean {
  return findSolToken(mint) !== undefined;
}

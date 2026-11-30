/**
 * Navigation state for the wallet shell.
 *
 * PR 3 (Option 1) removed the floating bottom tab bar: Settings is now a gear in the Home header
 * and every destination keeps a Back affordance. `WalletTab` stays as the shell's route state so
 * the feature-flagged Market/Assistant shells can be re-enabled without touching the shell.
 */
export type WalletTab = 'wallet' | 'market' | 'assistant' | 'settings';

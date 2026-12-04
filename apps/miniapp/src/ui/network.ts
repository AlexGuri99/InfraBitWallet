/**
 * Network helpers shared by every screen. The active network comes from `/api/ton/config`, never
 * from a hardcoded constant: mainnet and testnet need different address forms, explorer URLs and
 * labels for the same key.
 */
import {
  tonAddressForNetwork,
  tonDisplayAddressForNetwork,
  type TonNetwork,
} from '@onezerowallet/chain-ton';

export interface TonConfig {
  network: TonNetwork;
  swapEnabled: boolean;
  stakingEnabled: boolean;
  swapFeeBps: number;
  referralConfigured: boolean;
  /** Operator-set maintenance copy shown at the top of the app, or null. */
  maintenanceBanner: string | null;
  /** Emergency stop: signing and broadcast are blocked while true. */
  signingDisabled: boolean;
}

/**
 * Fallback when `/api/ton/config` is unreachable or malformed.
 *
 * The network defaults to **mainnet**: silently moving a real user onto testnet would show the
 * wrong addresses, balances and explorer links for the wallet they actually hold. The risky
 * surfaces stay off (swaps and staking disabled), and the read APIs fail closed on a mismatch, so
 * a hiccup degrades to "offline" rather than to a wrong-network view.
 */
export const DEFAULT_TON_CONFIG: TonConfig = {
  network: 'mainnet',
  swapEnabled: false,
  stakingEnabled: false,
  swapFeeBps: 0,
  referralConfigured: false,
  maintenanceBanner: null,
  signingDisabled: false,
};

/** The receive/query address for the active network (non-bounceable by default). */
export interface TonAddressForms {
  addressBounceable: string;
  addressNonBounceable: string;
  addressTestnetBounceable: string;
  addressTestnetNonBounceable: string;
}

export function activeTonAddress(
  forms: TonAddressForms,
  network: TonNetwork,
  bounceable = false,
): string {
  return tonAddressForNetwork(
    {
      bounceable: forms.addressBounceable,
      nonBounceable: forms.addressNonBounceable,
      testnetBounceable: forms.addressTestnetBounceable,
      testnetNonBounceable: forms.addressTestnetNonBounceable,
    },
    network,
    bounceable,
  );
}

/** Render a raw `0:…` address in the active network's user-friendly form. */
export function displayTonAddress(raw: string, network: TonNetwork, bounceable = true): string {
  return tonDisplayAddressForNetwork(raw, network, bounceable);
}

/** Human-readable network name used in user-facing copy (TON on mainnet, TON Testnet on testnet). */
export function networkLabel(network: TonNetwork): string {
  return network === 'mainnet' ? 'TON' : 'TON Testnet';
}

/** Network-aware submitted copy shared by send, swap and stake. */
export function submittedBody(network: TonNetwork): string {
  return `Your transaction was submitted to ${networkLabel(network)}. It will appear in Activity when confirmed.`;
}

export function explorerBase(network: TonNetwork): string {
  return network === 'mainnet' ? 'https://tonviewer.com' : 'https://testnet.tonviewer.com';
}

export function explorerTransactionUrl(network: TonNetwork, hashHex: string): string {
  return `${explorerBase(network)}/transaction/${hashHex}`;
}

export function explorerMessageUrl(network: TonNetwork, hashHex: string): string {
  return `${explorerBase(network)}/message/${hashHex}`;
}

export function explorerHost(network: TonNetwork): string {
  return network === 'mainnet' ? 'tonviewer.com' : 'testnet.tonviewer.com';
}

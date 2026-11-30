# InfraBitWallet — Multichain Foundation (PR 3)

Status: foundation only. TON is still the **only enabled chain** in the UI and the only chain
with live read/write flows. PR 3 builds the contracts and key derivation that PR 4+ plug into, so
adding a chain does not require refactoring the app again.

## 1. Scope boundaries

- **No V4R2 TON import/signing.** Remains deferred (see `docs/DECISIONS.md`).
- **No live RPCs or UI flows for BTC/ETH/SOL/XRP.** No send/receive/portfolio screens for them.
- **No WalletConnect, no non-TON dApp browser.** Non-TON management stays native inside the wallet.
- TON stays primary (Telegram Wallet Guidelines compliance).
- `/api/ton/*` routes are unchanged and remain `Cache-Control: private, no-store`.
- CSP is unchanged: `script-src 'self' 'wasm-unsafe-eval'`, `connect-src 'self'`.

## 2. Derivation paths (`packages/crypto-vault/src/multichain.ts`)

One BIP-39 seed derives every chain. Keys never leave the vault session closure.

| Chain | Path                        | Primitive        | Notes                                                       |
| ----- | --------------------------- | ---------------- | ----------------------------------------------------------- |
| TON   | `m/44'/607'/{account}'`     | SLIP-10 Ed25519  | **Byte-identical** to `deriveTonKey` (regression-tested).   |
| TRON  | `m/44'/195'/{account}'/0/0` | BIP-32 secp256k1 | Kept for the existing session/public info.                  |
| EVM   | `m/44'/60'/0'/0/{address}`  | BIP-32 secp256k1 | Index 0 equals the legacy `m/44'/60'/0'/0/0`.               |
| SOL   | `m/44'/501'/{account}'/0'`  | SLIP-10 Ed25519  | Phantom/Solflare standard; base58 address = Ed25519 pubkey. |
| BTC   | `m/84'/0'/0'/0/{address}`   | BIP-32 secp256k1 | BIP-84 P2WPKH (`bc1…`) address encoded here.                |
| XRP   | `m/44'/144'/0'/0/{address}` | BIP-32 secp256k1 | Public key only; r-address encoding lands with the adapter. |

Sources: SLIP-10, SLIP-44, BIP-44, BIP-84, Solana docs, Trust Wallet vectors (see file headers).

Published vectors used in tests:

- BIP-84: `abandon … about` at `m/84'/0'/0'/0/0` → `bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu`.
- Trust Wallet Solana: `shoot island … above` at **their** `m/44'/501'/0'` →
  `2bUBiBNZyD29gP1oV6de7nxowMLoDBtopMMTGgMvjG5m`. The spec path (`…/0/0'`) is cross-checked
  against an independent Node/OpenSSL derivation.
- EVM/BTC/XRP BIP-32 paths cross-checked against ethers/viem.

### Account-type boundary

| Account type       | `supportedChains`                 |
| ------------------ | --------------------------------- |
| `bip39-multichain` | `ton, tron, evm, sol, btc, xrp`   |
| `ton-native-only`  | `ton` only — anything else throws |

`deriveChainKey()` throws `UnsupportedChainForAccountError` (typed, exported) when a
`ton-native-only` account requests a non-TON chain. `PublicAccountInfo.supportedChains` exposes the
read-only list; it contains no key material. Existing sealed vaults are untouched: the seal format
and unlock path did not change.

Zeroization: `withDerivedChainKey(seed, chain, options, fn)` zero-fills the private key in
`finally`; `derivePublicChainKey()` zero-fills before returning public material only.

## 3. `ChainAdapter` contract (`packages/core/src/chain.ts`)

```ts
type ChainId = 'ton' | 'evm' | 'sol' | 'btc' | 'xrp';
type ChainFamily = 'ton' | 'evm' | 'solana' | 'utxo' | 'xrpl';

interface ChainAdapter {
  readonly metadata: ChainMetadata; // id, family, name, nativeSymbol/Decimals, explorer, capabilities
  validateAddress(address: string): ChainAddressValidation;
  getPortfolio(address: string, options?): Promise<ChainPortfolio>;
  getActivity(address: string, options?): Promise<ChainActivityItem[]>;
  estimateFee(request: ChainTransferRequest): Promise<ChainFeeEstimate>;
  buildTransfer(request: ChainTransferRequest): Promise<ChainTransferDraft>; // unsigned
  signTransfer(draft: ChainTransferDraft, signer: ChainSigner): Promise<ChainSignedTransfer>;
  broadcast(signed: ChainSignedTransfer): Promise<ChainBroadcastResult>;
}
```

- `ChainAsset` and `ChainActivityItem` are tagged with `chainId`, so unified portfolio/activity
  lists can merge chains without new types.
- `ChainSigner` is the only signing surface; the vault session implements it. Adapters build the
  payload and the UI shows the decoded summary before signing.
- `ChainCapabilities` (`send`, `receive`, `swap`, `stake`, `memo`, `destinationTag`, `dns`) gate
  actions in the UI.
- `ChainRegistry` (`register`, `get`, `getEnabled`, `listEnabled`, `listAll`) is how UI/API code
  looks chains up. Duplicate registration throws; disabled adapters stay registered but unlisted.

### TON implementation (`packages/chain-ton/src/adapter.ts`)

`TonChainAdapter` **wraps** the live helpers (`normalizeTonAddress`, `buildTonTransfer`,
`buildJettonTransfer`, `decodeSignedTransfer`) and injected read/broadcast/fee dependencies. It
changes no signing, swap or staking behavior; the existing screens keep calling those helpers until
PR 4 moves them onto the adapter. Missing dependencies fail closed (`READ_PROVIDER_REQUIRED`,
`FEE_ESTIMATOR_REQUIRED`, `BROADCAST_NOT_CONFIGURED`) rather than inventing fees or results.

`TonChainAdapter.metadata.nativeSymbol` is `GRAM` (network is TON; the coin was renamed
2026-06-15). This is configuration data, not a provider-supplied symbol.

## 4. Mini App wiring

- `apps/miniapp/src/ui/chains.ts` builds the registry. `ENABLED_CHAIN_IDS = ['ton']`.
- `AssetView.chain` and activity rows use `ChainId` / `ChainActivityItem`; Home, Coin Detail,
  Transaction Detail and the shell consume chain-tagged models.
- Home/Settings native symbol and decimals come from registry metadata.
- Navigation: the bottom tab bar was removed (Option 1). Settings is a header gear; Settings has a
  `< Back` pill. Activity uses the freed bottom viewport with safe-area padding.

## 5. Rollout order

1. **`evm`** — `packages/chain-evm` adapter, 0x swap, `ChainRegistry.register(..., {enabled:true})`.
2. **`sol`** — adapter + signing surface in the session.
3. **`btc`** — UTXO adapter (BIP-84 addresses already derived).
4. **`xrp`** — XRPL adapter (destination tag support).
5. **Cross-chain swaps** — only after per-chain send/receive is live and reviewed.

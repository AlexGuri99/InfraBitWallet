# @onezerowallet/api

Stateless API service for InfraBitWallet. Not deployed yet; the P2 TON read proxy lands here.

## Environment variables (server-only)

Copy the names below into `services/api/.env.local` (gitignored) or set them as Vercel
Environment Variables for the API project. Never put them in the Mini App, in any `VITE_*`
variable, in a URL, in docs, in tests or in chat.

| Variable                    | Meaning                                                                           |
| --------------------------- | --------------------------------------------------------------------------------- |
| `TON_NETWORK`               | `testnet` (default) or `mainnet`. Mainnet requires the owner's explicit approval. |
| `TON_DATA_PROVIDER`         | `toncenter` (default) or `tonapi`.                                                |
| `TONCENTER_TESTNET_API_KEY` | TON Center testnet key, sent as `X-API-Key` to `https://testnet.toncenter.com`.   |
| `TONCENTER_API_KEY`         | TON Center mainnet key; only used when `TON_NETWORK=mainnet`.                     |
| `TONAPI_API_KEY`            | TonAPI key, sent as `Authorization: Bearer …`.                                    |

Empty/whitespace values mean "not configured" and the public endpoints are used with lower
rate limits. Configuration loading and header construction live in `src/config.ts`
(`loadServerConfig`, `providerRequestHeaders`, `providerBaseUrl`).

Local runs do not load `.env.local` automatically yet: pass it explicitly, e.g.
`node --env-file=.env.local …`, or export the variables in your shell. Vercel injects them.

### Swap proxy (P3a, STON.fi DEX v2)

| Variable                    | Meaning                                                                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `STON_API_BASE_URL`         | Optional mainnet REST override; defaults to the documented `https://api.ston.fi` (mainnet-only, per docs.ston.fi).                         |
| `STON_TESTNET_API_BASE_URL` | Testnet quote endpoint. STON.fi publishes no testnet REST API, so testnet swaps fail closed (`swap_unavailable`) until this is configured. |
| `STON_REFERRAL_ADDRESS`     | Reviewed fee recipient for the 35 bps direct-DEX referral fee. When unset no fee is collected (the quote reports `feeBps: 0`).             |
| `STON_ALLOWED_ROUTERS`      | Optional comma-separated allowlist; quotes routed through any other router are rejected (`unsupported_dex`).                               |

Referral values are **basis points**: `35` = 0.35%. The client hard-rejects anything above 100 bps
so pips-style values (3500) can never be substituted.

### EVM proxy (PR 4)

All EVM provider access is server-side; the Mini App calls `/api/evm/*` only.

| Variable                | Meaning                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| `EVM_RPC_ETHEREUM`      | RPC URL override for Ethereum (chain 1). Defaults to a public PublicNode endpoint.                |
| `EVM_RPC_BASE`          | RPC URL override for Base (chain 8453).                                                           |
| `EVM_RPC_ARBITRUM`      | RPC URL override for Arbitrum One (chain 42161).                                                  |
| `EVM_RPC_BSC`           | RPC URL override for BNB Smart Chain (chain 56).                                                  |
| `EVM_RPC_POLYGON`       | RPC URL override for Polygon PoS (chain 137).                                                     |
| `EVM_ENABLED_NETWORKS`  | Optional comma list (default all five). Unknown names are ignored.                                |
| `EVM_EXPLORER_API_KEY`  | Etherscan V2 key for `/api/evm/activity`. Unset ⇒ activity returns `{ items: [] }` (fail closed). |
| `EVM_EXPLORER_API_BASE` | Explorer API override; defaults to `https://api.etherscan.io/v2/api`.                             |
| `EVM_PRICE_API_BASE`    | Price API override; defaults to the keyless DeFiLlama `https://coins.llama.fi`.                   |

Routes: `GET /api/evm/portfolio`, `GET /api/evm/activity`, `POST /api/evm/estimate-fee`,
`POST /api/evm/broadcast`. All four are served by one dynamic Vercel function
(`apps/miniapp/api/evm/[route].ts`) to stay within the Hobby 12-function budget. All responses set `Cache-Control: private, no-store`; broadcast also
honours `SIGNING_DISABLED` and the shared rate limiter.

### Solana proxy (PR 5)

| Variable             | Meaning                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `SOL_RPC_URL`        | Solana Mainnet RPC endpoint. Defaults to the public `https://api.mainnet-beta.solana.com`. |
| `SOL_PRICE_API_BASE` | Price endpoint override. Defaults to the keyless DeFiLlama `https://coins.llama.fi`.       |

Routes: `GET /api/sol/portfolio`, `GET /api/sol/activity`, `POST /api/sol/estimate-fee`,
`POST /api/sol/broadcast` — all served by one dynamic function (`apps/miniapp/api/sol/[route].ts`)
to keep the deployment at 12/12 Vercel Hobby functions.

### Bitcoin and XRP proxies (PR 6)

All four chain families share `apps/miniapp/api/chain/[chain]/[route].ts` (11/12 functions).

| Variable             | Meaning                                                          |
| -------------------- | ---------------------------------------------------------------- |
| `BTC_API_BASE`       | mempool.space API base. Defaults to `https://mempool.space/api`. |
| `BTC_PRICE_API_BASE` | Optional price endpoint override (defaults to DeFiLlama).        |
| `XRP_RPC_URL`        | XRPL JSON-RPC endpoint. Defaults to `https://xrplcluster.com/`.  |
| `XRP_PRICE_API_BASE` | Optional price endpoint override (defaults to DeFiLlama).        |

Routes: `GET /api/chain/{btc,xrp}/portfolio`, `GET /api/chain/{btc,xrp}/activity`,
`POST /api/chain/{btc,xrp}/estimate-fee`, `POST /api/chain/{btc,xrp}/broadcast`.

### Cross-chain swaps (2026-12-02, multi-provider 2026-12-07)

| Variable                | Meaning                                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| `SWAP_API_BASE`         | ChangeNOW v2 REST base. Defaults to `https://api.changenow.io`.                                |
| `SWAP_API_KEY`          | ChangeNOW integrator key. Unset ⇒ ChangeNOW is skipped (other providers may still answer).     |
| `SIMPLESWAP_API_KEY`    | SimpleSwap v3 key (`x-api-key`). Unset ⇒ SimpleSwap is skipped gracefully.                     |
| `SIMPLESWAP_API_BASE`   | Optional SimpleSwap base. Defaults to `https://api.simpleswap.io`.                             |
| `CHANGELLY_API_KEY`     | Changelly v2 public key. Requires the private key; either missing ⇒ Changelly is skipped.      |
| `CHANGELLY_PRIVATE_KEY` | Changelly v2 private key used for the request signature.                                       |
| `CHANGELLY_API_BASE`    | Optional Changelly base. Defaults to `https://api.changelly.com/v2`.                           |
| `TONSTAKERS_API_BASE`   | Optional staking-metrics base. Defaults to public `https://tonapi.io` (with keyless fallback). |

Providers are tried in the order **ChangeNOW → SimpleSwap → Changelly**. A `pair_unavailable`
answer rolls over to the next configured provider; if all direct providers pause `A → B` and
neither side is USDT, the API returns a single `routeType: 'two_leg'` quote/order through USDT
(`bridgeAsset: 'USDT'`). Routes: `POST /api/chain/swap/quote` and `POST /api/chain/swap/create`
(the latter accepts `provider`, `routeType` and `bridgeAddress`).

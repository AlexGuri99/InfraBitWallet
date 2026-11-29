# **InfraBitWallet** · [infrabitwallet.vercel.app](https://infrabitwallet.vercel.app)

**A fast, self-custodial TON wallet built as a Telegram Mini App.** Swap TON and jettons through STON.fi v2 with a transparent 0.35% wallet fee, stake TON with Tonstakers, and run everything under a strict Content-Security-Policy with zero third-party scripts.

<!-- TODO: add docs/assets/banner.png -->

You hold your keys. The recovery phrase and private keys are generated and used only on your device — never transmitted, logged, or sent to analytics. There are no trackers, ad SDKs, or external scripts in the bundle.

> **Status:** TON Testnet-ready. Mainnet is intentionally gated behind treasury/referral sign-off, an independent security audit, and a manual 1–2 TON smoke test. Swap and staking surfaces are enabled by server config, not hardcoded.

---

## Why **InfraBitWallet**?

**💎 Built natively for TON & Telegram** — Designed for Telegram Mini Apps on iOS, Android, Desktop, and Web, with Bot API 8.0 fullscreen, dynamic safe-area insets, a vertical swipe-to-close lock, and Telegram theme sync for Mint Light / Forest & Citron dark chrome.

**🔄 Transparent 0.35% swaps (STON.fi v2)** — Swap TON and jettons through STON.fi's DEX v2 SDK at a flat 0.35% wallet fee (35 bps), shown as its own line item before you sign and hard-capped at 1% in client code. Quotes are fetched server-side; the swap payload is built and signed on your device.

**💰 Liquid TON staking (Tonstakers)** — Stake and unstake TON through Tonstakers (tsTON) with reviewed protocol constants, a 1 TON minimum, a `none` wallet-fee policy in v1, and explicit gas reserves (1 TON to stake, 1.05 TON to unstake — protocol reserves, refunded when unused, listed separately from fees).

**🛡️ Strict CSP & zero third-party scripts** — Runs under `script-src 'self' 'wasm-unsafe-eval'` and `connect-src 'self'`: no `telegram-web-app.js`, no analytics, no ad SDKs, no external fonts. The signed `initData` is read from Telegram's `tgWebAppData` launch-hash parameter and verified server-side.

**🔐 Hardened local vault** — An AES-256-GCM vault keyed by Argon2id (WebAssembly) with a 6-digit PIN policy, persisted exponential backoff on wrong PINs, a mandatory 3-word recovery-phrase quiz on creation, optional Telegram biometrics, and auto-lock on inactivity and background.

**👁️ Pre-sign emulation & decoded reviews** — Every transfer, swap, and stake is decoded from the exact signed payload and emulated fail-closed before signing. The review screen is rendered from the payload, not from form state.

**🗂️ Multi-wallet management** — Create, import, switch, and remove multiple wallets inside one vault; keys never leak across sessions.

**⚙️ Verifiable architecture** — A strict TypeScript monorepo with 500+ unit and property tests (including vault cryptography) and 88 Playwright E2E tests on Chromium and WebKit, all run by one `pnpm verify` gate.

---

## 🔗 Links

- **Live Mini App:** https://infrabitwallet.vercel.app
- **Repository:** https://github.com/AlexGuri99/InfraBitWallet
- **Issues:** https://github.com/AlexGuri99/InfraBitWallet/issues
- **Docs:** [Threat model](docs/THREAT_MODEL.md) · [Security headers & CSP](docs/SECURITY_HEADERS.md) · [Fees](docs/FEES.md) · [Decisions](docs/DECISIONS.md) · [Architecture](docs/ARCHITECTURE.md) · [Progress](docs/PROGRESS.md)

<!-- TODO: Telegram bot → https://t.me/InfraBitWalletBot -->
<!-- TODO: Support channel or email → -->
<!-- TODO: X / Twitter profile → -->

---

## 🛠️ For developers

**Contents:** [Requirements](#requirements) · [Architecture](#architecture) · [Local Setup](#local-setup) · [Environment Variables](#environment-variables) · [Dev Mode & Verification](#dev-mode--verification) · [Security Model](#security-model) · [Support Us](#support-us) · [License](#license)

### Requirements

| Tool    | Version (from this repository)                           |
| ------- | -------------------------------------------------------- |
| Node.js | `22.22.2` — `engines: >=22.22.2 <23`, pinned in `.nvmrc` |
| pnpm    | `12.21.0` — `packageManager` field; `engines: >=9.0.0`   |
| Git     | Any recent version                                       |

Developed and verified on Windows 11 (PowerShell and Git Bash). CI runs on Ubuntu; all scripts are plain Node/pnpm with no platform-specific shell, so macOS and Linux work the same way.

### Architecture

| Path                                           | What lives there                                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `apps/miniapp`                                 | Telegram Mini App — React 19, Vite, Tailwind, Zustand, strict CSP                           |
| `services/api`                                 | Keyless, stateless TON read/write service — provider proxying, `initData` auth, rate limits |
| `packages/crypto-vault`                        | BIP-39/BIP-32 derivation, Argon2id + AES-256-GCM vault, biometrics, backoff                 |
| `packages/chain-ton`                           | TON adapter — Wallet V5R1 transfers, jettons, signed-BoC decoding, emulation types          |
| `packages/swap-ton`                            | STON.fi DEX v2 payloads and the 35 bps fee policy with a 100 bps hard cap                   |
| `packages/staking-ton`                         | Tonstakers liquid-staking payloads (`StakingFeePolicy = none`)                              |
| `packages/core`                                | Shared types, amount math (`bigint` only), fee cap, security-header tests                   |
| `packages/chain-evm`, `chain-tron`, `swap-evm` | EVM/TRON adapters and the 0x swap provider (outside the v1 TON surfaces)                    |
| `docs`                                         | Threat model, fees, security headers, decisions, progress                                   |

### Local Setup

```bash
git clone https://github.com/AlexGuri99/InfraBitWallet.git
cd InfraBitWallet
pnpm install
pnpm dev
```

`pnpm dev` serves the Mini App UI (Vite). The `/api/ton/*` handlers run on Vercel and read `process.env`; without an API runtime the home screen shows its Offline state by design — it never renders a false `$0.00`. Create an untracked `.env` (git-ignored) or set the variables in your Vercel project.

### Environment Variables

All of these are **server-side only** (`services/api/src/config.ts`). Never expose them as `VITE_*` — the Mini App bundle is public.

| Variable                    | Default               | Behaviour                                                                                                                           |
| --------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `TON_NETWORK`               | `testnet`             | Data network. `mainnet` requires owner sign-off; the client falls back to testnet if config fails.                                  |
| `TON_DATA_PROVIDER`         | `toncenter`           | `toncenter` or `tonapi`.                                                                                                            |
| `TONCENTER_API_KEY`         | unset                 | Mainnet TON Center key (public rate limits without it).                                                                             |
| `TONCENTER_TESTNET_API_KEY` | unset                 | Testnet TON Center key.                                                                                                             |
| `TONAPI_API_KEY`            | unset                 | TonAPI key for prices, jetton metadata, and the fallback read path.                                                                 |
| `STON_API_BASE_URL`         | `https://api.ston.fi` | STON.fi REST base for mainnet quotes.                                                                                               |
| `STON_TESTNET_API_BASE_URL` | unset                 | Operator-provided testnet quote endpoint; testnet swaps stay disabled without it.                                                   |
| `STON_REFERRAL_ADDRESS`     | unset                 | Reviewed fee recipient. Unset ⇒ `swapFeeBps = 0` (no fee collected) and a startup warning on mainnet.                               |
| `STON_ALLOWED_ROUTERS`      | unset                 | Optional comma-separated router allowlist; quotes from other routers are rejected.                                                  |
| `REQUIRE_TELEGRAM_AUTH`     | `false`               | `true` enforces `X-Telegram-Init-Data` HMAC on every provider route; `/api/ton/config` stays public. Requires `TELEGRAM_BOT_TOKEN`. |
| `TELEGRAM_BOT_TOKEN`        | unset                 | Used only to verify `initData`; never logged or returned. Trimmed, with one surrounding quote pair stripped.                        |

### Dev Mode & Verification

| Command            | What it does                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`         | Mini App dev server (Vite).                                                                                                                             |
| `pnpm build`       | Build every workspace package and the Mini App.                                                                                                         |
| `pnpm test`        | Unit and property suites across all packages.                                                                                                           |
| `pnpm test:e2e`    | Playwright E2E (Chromium + WebKit) against a production preview build on port `4173`.                                                                   |
| `pnpm e2e:install` | Install the Chromium and WebKit browsers Playwright needs.                                                                                              |
| `pnpm format`      | Prettier write (use `pnpm format:check` in CI).                                                                                                         |
| `pnpm verify`      | The full gate: build libs → lint → type-check → unit tests → ESM smoke → builds → Prettier check → `pnpm audit` (high) → license scan → Playwright E2E. |

The first `pnpm verify` downloads the Playwright browsers, so expect a longer run.

### Security Model

- **Keys never leave the device.** The vault is AES-256-GCM with an Argon2id-derived key, mixed with a Telegram `SecureStorage` device secret when available. IndexedDB stores only the sealed envelope.
- **Signed `initData` auth.** The API verifies `X-Telegram-Init-Data` with HMAC-SHA256 keyed by the raw bot-token digest, checks `auth_date` freshness (24 h, 5 min future skew), and logs rejections as route + reason code only — never the header, user payload, or token.
- **Rate limits.** 60 reads/min and 20 heavy/min per caller, keyed by the verified Telegram user id (or the first `x-forwarded-for` hop when auth is off).
- **Locked-down browser surface.** `default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'` (Argon2id), `connect-src 'self'`, `font-src 'self'`, and `frame-ancestors` limited to Telegram. No third-party scripts, analytics, or external fonts.
- **Fail closed.** Pre-sign emulation, decoded payload reviews, contract/router allowlists, and a 1% fee hard cap in client code.
- **Not independently audited yet.** An external audit and bug bounty are planned before mainnet. Read [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) and [docs/SECURITY_HEADERS.md](docs/SECURITY_HEADERS.md) for the full model.

---

## Support Us

Pull requests and issues are welcome — please open an [issue](https://github.com/AlexGuri99/InfraBitWallet/issues) first for anything larger than a fix. If you would like to support development, the TON address is:

```
UQCSUGB8aG5yT9h-_27kPACu8ZRTuonSzhFH5wkuP1oRS6Gf
```

---

## License

No `LICENSE` file exists in this repository yet, so the code is all rights reserved by default. Dependency licenses are allow-listed and enforced on every `pnpm verify` run — see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md). A project license will be added before any redistribution; until then, please open an issue before reusing the code.

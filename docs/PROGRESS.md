# InfraBitWallet — Progress

Project start: 2026-11-20

## Phase Plan

### P0: Scaffold — CI — Telegram SDK — Theming — Vercel — Docs

**Status:** ✅ Complete (2026-11-20)

| Task                                                                    | Status                                                                                          |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Create pnpm monorepo structure (workspaces)                             | ✅ Done                                                                                         |
| Initialize `apps/miniapp` (React + Vite + Tailwind + TypeScript strict) | ✅ Done                                                                                         |
| Initialize all packages with tsconfig + vitest                          | ✅ Done                                                                                         |
| Verify `@telegram-apps/sdk` identity and license                        | ✅ Done — same project as `@tma.js/sdk`, renamed. MIT license. Source: npm registry (pnpm view) |
| Install and configure Telegram SDK                                      | ✅ Done                                                                                         |
| Create mock Telegram environment for local dev                          | ✅ Done                                                                                         |
| Set up Telegram theming + safe areas                                    | ✅ Done                                                                                         |
| Set up CI pipeline                                                      | ✅ Done                                                                                         |
| Set up ESLint + Prettier                                                | ✅ Done                                                                                         |
| Set up Vitest + Playwright skeleton                                     | ✅ Done                                                                                         |
| Vercel preview config with strict CSP                                   | ✅ Done                                                                                         |
| Create docs skeleton                                                    | ✅ Done                                                                                         |
| Create THIRD_PARTY_LICENSES.md                                          | ✅ Done                                                                                         |
| Create UNVERIFIED.md                                                    | ✅ Done                                                                                         |
| Create LEGAL_TODO.md                                                    | ✅ Done                                                                                         |
| Create SECURITY_HEADERS.md with CSP rationale                           | ✅ Done                                                                                         |
| Pin Node to LTS v22 (.nvmrc, engines, CI)                               | ✅ Done                                                                                         |
| Pin GitHub Actions to full commit SHAs                                  | ✅ Done                                                                                         |
| Add Renovate config                                                     | ✅ Done                                                                                         |
| Fix pnpm install scripts (allow esbuild)                                | ✅ Done                                                                                         |
| Fix CSP for Telegram iframe embedding                                   | ✅ Done                                                                                         |
| Add CSP security test                                                   | ✅ Done                                                                                         |
| Add section 13 (differentiators) to PROJECT_BRIEF.md                    | ✅ Done                                                                                         |
| Verify all CI checks pass (lint, type-check, test, format)              | ✅ Done                                                                                         |

---

### P1a: Vault and Derivation (Library Only)

**Status:** ✅ Complete (2026-11-20)

All P1a tasks are now complete. The vault module (`packages/crypto-vault`) implements:

- BIP-39 mnemonic generation, validation, normalization (@scure/bip39)
- Multi-chain derivation: TON (SLIP-10/Ed25519), TRON (BIP-32/secp256k1), EVM (BIP-32/secp256k1)
- AES-256-GCM seed encryption (WebCrypto)
- Passcode wrap (Argon2id via hash-wasm)
- Device-secret wrap (HKDF-SHA256 combined with passcode key)
- Biometric wrap (AES-256-GCM with biometric token)
- StorageAdapter interface (SecureStorage, IndexedDB, InMemory)
- Session handling (narrow sign API, zero-fill, auto-lock)
- Exponential backoff + optional wipe
- No secret leakage tests (console stubbing, error messages)
- Unit tests: BIP-39 vectors, address derivation vectors, vault round trips
- Property tests (fast-check) for mnemonic normalization + vault round trips (5-20 runs)
- Bundle scan for secrets in unit tests
- docs/VAULT_DESIGN.md, docs/SECURITY_HEADERS.md

---

### P1c: Vault UI support, browser proof, CSP hardening

**Status:** ✅ In progress (Part 1 complete — 2026-11-20)

| Task                                                                           | Status  |
| ------------------------------------------------------------------------------ | ------- |
| Fix verify/CI scripts (--if-present on build, no ; true)                       | ✅ Done |
| Valibot override to >=1.4.2 (fixes GHSA-vqpr-j7v3-hqw9, GHSA-5qjj-4xww-7phc)   | ✅ Done |
| Node engine requirements set to >=22.22.2 (matching jsdom)                     | ✅ Done |
| .nvmrc, CI, .gitattributes for cross-platform line endings                     | ✅ Done |
| Add `wasm-unsafe-eval` to CSP for hash-wasm WebAssembly (Argon2id)             | ✅ Done |
| Document CSP rationale in SECURITY_HEADERS.md                                  | ✅ Done |
| Vault format v2: store encrypted mnemonic for phrase re-display                | ✅ Done |
| V1 → v2 migration support + tests                                              | ✅ Done |
| Researched Telegram BiometricManager docs (authenticate always prompts)        | ✅ Done |
| Corrected biometric model in VAULT_DESIGN.md (dual-factor, accurate storage)   | ✅ Done |
| Added "What we do NOT protect against" to VAULT_DESIGN.md                      | ✅ Done |
| Playwright E2E vault browser test (Chrome, prod CSP, Argon2id)                 | ✅ Done |
| Bundle secret scan test (dist JS/HTML for mnemonics, keys, tokens)             | ✅ Done |
| Updated UNVERIFIED.md with 3 new items (frame-ancestors, OWASP, SecureStorage) | ✅ Done |

**Remaining for P1c Part 2:**

| Task                                                  | Status     |
| ----------------------------------------------------- | ---------- |
| Real address test vectors for all chains              | Pending    |
| TON interoperability tests (testnet)                  | Pending    |
| Verify GRAM rename impact (fetch TON Center response) | UNVERIFIED |
| Test with WebKit in Playwright (CI matrix expansion)  | Pending    |

---

### Stage A: Review fixes (2026-11-21)

Branch `stage-a-fixes`. A0–A5 were completed earlier in this branch; A6–A11 in this round.
(Older P1a/P1c bullets above overstated what was implemented — e.g. a working biometric wrap
and "dual-factor" model. `docs/VAULT_DESIGN.md` now matches the code.)

| ID  | Task                                                | Status | Evidence (file › test)                                                                                |
| --- | --------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------- |
| A0  | E2E in a fresh clone; verify includes e2e + install | DONE   | `e2e-prepare.mjs`, `secret-scan.test.ts`, `playwright.config.ts`                                      |
| A1  | TON/TRON/EVM intermediate forms, no fake address    | DONE   | `derivation.ts`, `index.test.ts › A1:`                                                                |
| A2  | Session keeps keys in a closure                     | DONE   | `session.ts`, `session.test.ts`                                                                       |
| A3  | Remove seed export, allowlist public API            | DONE   | `index.ts`, `index.test.ts › A3:`                                                                     |
| A4  | Real AAD binding, KDF bounds, migration             | DONE   | `vault.ts`, `vault.test.ts › A4:`                                                                     |
| A5  | Real published vectors                              | DONE   | `vectors.test.ts`, `fixtures/`                                                                        |
| A6  | Biometrics (enable/unlock/disable)                  | DONE   | `vault.ts`, `biometric.test.ts`                                                                       |
| A7  | Passcode policy + measureKdf                        | DONE   | `vault.ts`, `policy.test.ts`                                                                          |
| A8  | Backoff rewrite, rate_limited, wipe, listeners      | DONE   | `backoff.ts`, `backoff.test.ts`, `session.ts`                                                         |
| A9  | Device secret, seal store, adapters, VaultManager   | DONE   | `device-secret.ts`, `seal-store.ts`, `indexeddb.ts`, `vault-manager.ts`, `apps/miniapp/src/adapters/` |
| A10 | Misc fixes (HKDF form, errors, logging, dead code)  | DONE   | `vault.ts` (v4), `mnemonic.ts`, `logging.test.ts`, `seal-store.test.ts`                               |
| A11 | Docs match code                                     | DONE   | `VAULT_DESIGN.md`, `THREAT_MODEL.md`, `DECISIONS.md`, `UNVERIFIED.md`                                 |

Open decisions: account-index convention (see DECISIONS.md) — recommendation pending owner
approval. Cadence: one commit per task.

---

### Stage B: Real addresses and TON interoperability (2026-11-21)

| ID  | Task                                                          | Status                   | Evidence                                                                  |
| --- | ------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------- |
| B1  | EVM EIP-55, TRON base58check, TON V5R1 addresses + validators | DONE                     | `address.ts`, `address.test.ts`, wired in `session.ts`                    |
| B1  | Receive UX rule (non-bounceable for uninitialized wallets)    | DONE                     | `docs/VAULT_DESIGN.md` §12                                                |
| B2  | TON interop research (Keeper/Ledger) + recommendation         | DONE — awaiting approval | `docs/DECISIONS.md` (Stage B decision)                                    |
| B2  | TON-native phrase import as a TON-only account; seal v5       | DONE                     | `account-type.ts`, `mnemonic.ts`, `derivation.ts`, `account-type.test.ts` |
| B3  | Live TON API native coin symbol                               | DONE                     | TonAPI returns `TON` (not GRAM) — recorded in UNVERIFIED.md               |
| B3  | WebKit in Playwright                                          | DONE locally             | `playwright.config.ts`; 16 e2e passed locally                             |
| B3  | @telegram-apps/sdk mock smoke test                            | DONE                     | `apps/miniapp/src/test/sdk-smoke.test.ts`                                 |

---

### Stage C: Onboarding, unlock and backup UI (2026-11-21)

| Area                                                                                                                                                                                                              | Status             | Evidence                                                                                               |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------ |
| Welcome + risk disclosure + anti-phishing notice                                                                                                                                                                  | DONE               | `ui/onboarding.tsx › WelcomeScreen`; `ui-onboarding.test.tsx`                                          |
| Create (BIP-39 / TON-native) with passcode policy                                                                                                                                                                 | DONE               | `PasscodeSetupScreen`, `App.createWallet`; policy test                                                 |
| Show recovery phrase (explicit tap, warnings, hide on background)                                                                                                                                                 | DONE               | `PhraseScreen`; E2E "phrase screen is empty until…"                                                    |
| Backup verification (3 random positions, retry)                                                                                                                                                                   | DONE               | `VerifyScreen`; component + E2E flows                                                                  |
| Import (phrase + passcode + account type)                                                                                                                                                                         | DONE               | `ImportScreen`; component + E2E "imports a wallet phrase"                                              |
| Unlock with backoff countdown and biometric button                                                                                                                                                                | DONE               | `ui/wallet.tsx › UnlockScreen`; `ui-wallet.test.tsx`, E2E                                              |
| Auto-lock: inactivity (vault) + Telegram deactivated (adapter)                                                                                                                                                    | DONE               | `App` polling + `installTelegramLifecycleHooks`                                                        |
| Settings: reveal (re-auth), change passcode, biometrics, auto-lock, wipe, test backup                                                                                                                             | DONE               | `SettingsScreen`; component + E2E reveal flow                                                          |
| No secrets in state/storage/DOM                                                                                                                                                                                   | DONE               | uncontrolled inputs + `secretHolder`; E2E IndexedDB dump test                                          |
| Component tests (Testing Library)                                                                                                                                                                                 | DONE               | 10 UI tests                                                                                            |
| Playwright flows (Chromium + WebKit)                                                                                                                                                                              | DONE               | 32 e2e total (16 per browser)                                                                          |
| Accessibility checks                                                                                                                                                                                              | DONE (without axe) | `a11y.spec.ts`; axe-core is MPL-2.0 and was not added (see UNVERIFIED)                                 |
| i18n scaffold                                                                                                                                                                                                     | DONE               | `src/i18n.ts`                                                                                          |
| Onboarding UX refactor (2026-11-22): Create = phrase -> verify -> passcode; Import = 12/24 numbered grid with smart paste -> auto-detected type -> passcode; shared passcode screen with explicit A7 requirements | DONE               | `ui/onboarding.tsx`, `ui/import.tsx`, `ui/passcode.tsx`, `vault/detect.ts`; 44 component tests, 32 e2e |
| PIN policy temporarily relaxed to a 4-digit numeric PIN (weak PINs rejected); documented as pre-mainnet debt                                                                                                      | DONE               | `vault.ts`, `policy.test.ts`, docs/DECISIONS.md, THREAT_MODEL.md, UNVERIFIED.md #21                    |
| Home redesign: monogram + pill tabs + Testnet, gradient hero with masked balance and copy-address pill, 4 action buttons, asset list with inline badges, Receive sheet, Activity empty state                      | DONE               | `ui/wallet.tsx`, `ui-home.test.tsx`, e2e                                                               |
| Create backup verification temporarily skipped (2-step Create: phrase -> PIN); Settings -> Test your backup retained                                                                                              | DONE               | `App.tsx`, `ui/onboarding.tsx`, DECISIONS.md, UNVERIFIED.md #22                                        |

---

### P1b: UI — Onboarding, Unlock, Backup Screens

**Status:** ✅ Complete (implemented during P1c/P2; this table was stale — corrected 2026-11-27)

---

### P2a: TON Testnet read layer (2026-11-22)

### P2b: TON Testnet send (2026-11-22)

- V5R1 transfer builder/decoder with testnet wallet id invariant, TON + TEP-74 jetton, bounce rules, Max gas buffer: `packages/chain-ton/src/wallet.ts` (26 package tests).
- `/api/ton/wallet-state|emulate|broadcast` handlers + services with TON Center primary / TonAPI fallback, validation, no key leakage; esm-smoke compiles and invokes all five handlers.
- 3-step Send sheet: form validation (testnet prefixes only), review rendered from decoded signed BoC + emulation, Confirm & Send, Submitted link, optimistic Pending activity + polling refresh.

| Area                                                                                 | Status | Evidence                                               |
| ------------------------------------------------------------------------------------ | ------ | ------------------------------------------------------ |
| TON types + BigInt formatting, testnet address selection, comment neutralization     | DONE   | `packages/chain-ton/src/*`, `index.test.ts` (16 tests) |
| Same-origin `/api/ton/portfolio` + `/api/ton/activity` proxies with keys server-side | DONE   | `apps/miniapp/api/ton/*`, `services/api/src/ton/*`     |
| TON Center v3 primary + TonAPI fallback, caching, validation, clean errors           | DONE   | `service.test.ts` (mocked upstream)                    |
| Home live balances/jettons/skeleton/offline retry, testnet 0Q address + inline QR    | DONE   | `ui/home.tsx`, `ui-home.test.tsx`, e2e                 |
| Activity list + sanitized detail modal + tonviewer link                              | DONE   | `ui/home.tsx`, component + e2e                         |

---

### P2c: Visual design system (2026-11-23)

Implemented `DESIGN.md` across `apps/miniapp` without changing vault security invariants or the
live P2a/P2b TON read/send behaviour.

| Area                                                                                       | Status | Evidence                                                       |
| ------------------------------------------------------------------------------------------ | ------ | -------------------------------------------------------------- |
| Self-hosted Plus Jakarta Sans + JetBrains Mono (OFL-1.1), `font-src 'self'`                | DONE   | `main.tsx`, `index.css`, Vite `assetsInlineLimit: 0`           |
| Dual-theme semantic tokens + `data-theme` toggle persisted in non-secret prefs             | DONE   | `index.css`, `ui/preferences.tsx`, design e2e                  |
| Telegram chrome sync (`setBackgroundColor`, `setHeaderColor`)                              | DONE   | `ui/preferences.tsx`                                           |
| Wallet home: top bar, connected hero + 4-action dock, funds, grouped activity              | DONE   | `ui/home.tsx`, `ui-home.test.tsx`, e2e                         |
| Floating 4-tab nav (Wallet, Market, Assistant, Settings)                                   | DONE   | `ui/nav.tsx`, `ui/wallet-shell.tsx`, e2e                       |
| Deposit/Fund, live Send/Sell, Trade shell, Earn shell                                      | DONE   | `ui/deposit.tsx`, `ui/send.tsx`, `ui/trade.tsx`, `ui/earn.tsx` |
| Coin Detail (live balance + filtered activity, preview chart)                              | DONE   | `ui/coin-detail.tsx`, e2e                                      |
| Transaction Detail (hero amount, dimmed address middle, hash link, Repeat)                 | DONE   | `ui/tx-detail.tsx`, e2e                                        |
| Market + Assistant preview shells, labelled coming-soon rows                               | DONE   | `ui/market.tsx`, `ui/assistant.tsx`                            |
| Onboarding / create / import / PIN restyle, no phrase clipboard, no mandatory 3-word check | DONE   | `ui/onboarding.tsx`, `ui/import.tsx`, `ui/passcode.tsx`        |
| License allowlist gains OFL-1.1                                                            | DONE   | `scripts/license-check.mjs`, `THIRD_PARTY_LICENSES.md`         |

---

### P2d: Branded coin icons (2026-11-23)

| Area                                                                              | Status                                                | Evidence                                             |
| --------------------------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------- |
| `react-web3-icons` (MIT, `sideEffects: false`) named imports for TON/USDT/TRX/ETH | DONE                                                  | `ui/coin-icons.tsx`, `package.json`                  |
| 40px circular coin avatars (56px on Coin Detail), crisp in both themes            | DONE                                                  | `ui/common.tsx` `TokenAvatar`, screen rows           |
| Unknown jetton monogram (deterministic tinted background + 2 letters, no fetch)   | DONE                                                  | `ui/coin-icons.tsx`, `coin-icons.test.tsx`           |
| Inline SVG only — no `<img>`, no remote logo host, no `data:` fonts               | DONE                                                  | design e2e (zero image requests, no external origin) |
| Bundle delta                                                                      | +3.94 kB raw / +1.86 kB gzip (1,566.99 → 1,570.93 kB) | build log                                            |

---

### P2e: Fullscreen toggle + Telegram safe areas (2026-11-23)

| Area                                                                            | Status | Evidence                                            |
| ------------------------------------------------------------------------------- | ------ | --------------------------------------------------- |
| Bot API 8.0+ detect (`requestFullscreen`/`exitFullscreen` + version guard)      | DONE   | `telegram/fullscreen.tsx`                           |
| `fullscreenChanged` / `fullscreenFailed` subscriptions with `offEvent` cleanup  | DONE   | `telegram/fullscreen.tsx`, `ui-fullscreen.test.tsx` |
| Browser Fullscreen API fallback; button hidden when neither is supported        | DONE   | `telegram/fullscreen.tsx`, unit test                |
| `safeAreaInset` + `contentSafeAreaInset` merged into `--app-safe-top/bottom`    | DONE   | `applySafeAreaVars`, `PhoneFrame`                   |
| 36×36 top-bar control beside Privacy Eye, expand/compress icons, `aria-pressed` | DONE   | `ui/home.tsx`, `ui/icons.tsx`                       |
| 4 utility buttons single-line at 360px; DESIGN §5.1 updated                     | DONE   | `DESIGN.md`, fullscreen E2E                         |
| Failure toast (`"Fullscreen isn't available on this device"`)                   | DONE   | `ui-toast`, unit test                               |

---

### P2f: First live testnet send — emulation parsing + review formatting (2026-11-25)

| Area                                                                                                      | Status | Evidence                                                             |
| --------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------- |
| `/api/ton/emulate` parses the real TON Center shape (`transactions` hash map, `account_states`, `trace`)  | DONE   | `services/api/src/ton/write.ts`, `write.test.ts` (7 emulation cases) |
| TonAPI fallback parses `MessageConsequences` (`trace.transaction` + children), not a `result` wrapper     | DONE   | `write.test.ts` (TonAPI fixture)                                     |
| Fees accept JSON numbers (real schema) and decimal strings; balance deltas from state hashes or messages  | DONE   | `write.test.ts`                                                      |
| Empty/unparseable upstream still fails closed; shape-only `console.warn` (top-level keys, no BoC/address) | DONE   | `logEmptyEmulation`, unit test                                       |
| Review amount/fee formatted in token units; recipient shown as testnet `0Q…`/`kQ…`                        | DONE   | `ui/send.tsx`, `toTestnetDisplayAddress`, `ui-home.test.tsx`         |

---

### P2g: Non-bounceable send to `uninit` recipient — false-positive abort (2026-11-25)

| Area                                                                                                         | Status | Evidence                                  |
| ------------------------------------------------------------------------------------------------------------ | ------ | ----------------------------------------- |
| Harmless child abort (`compute_ph` skipped `no_state`, no bounce/exit/action code) no longer fails emulation | DONE   | `isHarmlessUninitCredit`, `write.test.ts` |
| Root sender abort, any non-zero `exit_code`/`action.result_code`, or a bounce phase stays fail-closed        | DONE   | `write.test.ts` (root abort, bounce case) |
| `bounce.type === "ok"` / TonAPI `bounce_phase` maps to `willBounce` + warning                                | DONE   | `readBouncePhase`, `write.test.ts`        |

---

### P2h: Transaction / Pending Detail polish (2026-11-25)

| Area                                                                                         | Status | Evidence                                    |
| -------------------------------------------------------------------------------------------- | ------ | ------------------------------------------- |
| Pending detail counterparty rendered in testnet `kQ…`/`0Q…` form (raw `0:…` no longer shown) | DONE   | `ui/tx-detail.tsx`, `ui-tx-detail.test.tsx` |
| Copy button copies the displayed friendly address; 6/6 highlight retained                    | DONE   | `ui/tx-detail.tsx`, component test          |
| Timestamp breathing room below the sticky header (`pt-3` on the detail content column)       | DONE   | `ui/tx-detail.tsx`                          |

---

### P2: TON — Receive, Balances, History, Prices, Send

**Status:** ✅ Complete for TON Testnet (P2a read layer, P2b send, P2h detail polish; see those sections). HMAC initData validation and mainnet network wiring land in later phases.

| Task                                                     | Notes                          |
| -------------------------------------------------------- | ------------------------------ |
| TON ChainAdapter implementation                          |                                |
| TON Center API data provider                             |                                |
| Verify GRAM rename impact on TON Center/TonAPI responses | UNVERIFIED — see UNVERIFIED.md |
| GRAM + USDT jetton balance display                       |                                |
| TON address validation (bounceable/non-bounceable)       |                                |
| TON V5R1 wallet deployment                               |                                |
| Build + estimate GRAM transfer                           |                                |
| Build + estimate USDT jetton transfer                    |                                |
| Send confirmation screen                                 |                                |
| Fiat price integration                                   |                                |
| Portfolio/history UI                                     |                                |

---

### P3: TON Swap + GRAM Staking

**Status:** ✅ Complete for TON (P3a live STON.fi v2 swaps, P3b live Tonstakers staking; both testnet-gated). TRON swaps remain deferred.

| Task                                                                                                                                                                                                                                | Notes          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| STON.fi swap provider integration (direct DEX v2 SDK)                                                                                                                                                                               |                |
| Swap quote UI (price, impact, route)                                                                                                                                                                                                |                |
| **0.35% fee enforcement via referralValue: 35 (bps)**                                                                                                                                                                               |                |
| **Required fee tests:** (a) Build real swap payload, assert encoded fee = 0.35% of amount. (b) Assert 1% client-side cap rejects larger values, including a mistaken pips value (3500 pips passed as bps must be clamped/rejected). | Planned for P3 |
| Slippage settings (default 1%, warn >5%)                                                                                                                                                                                            |                |
| Tonstakers staking integration                                                                                                                                                                                                      |                |
| Staking dashboard (APY, balance, rewards)                                                                                                                                                                                           |                |
| Stake/unstake flow                                                                                                                                                                                                                  |                |
| Liquid staking vs pool staking explainer                                                                                                                                                                                            |                |

---

### P4: TRON — Receive, Send, Energy Handling

**Status:** ⛔ Not started — out of v1 scope. TRON/EVM receive surfaces were REMOVED from the app in P9 so no address for an unsupported chain is ever shown.

| Task                                                                                                  | Notes                          |
| ----------------------------------------------------------------------------------------------------- | ------------------------------ |
| TRON ChainAdapter implementation                                                                      |                                |
| TronGrid data provider                                                                                |                                |
| Verify Circle USDC on TRON status                                                                     | UNVERIFIED — see UNVERIFIED.md |
| TRX balance + TRC-20 USDT                                                                             |                                |
| TRON address validation + resource display (energy/bandwidth)                                         |                                |
| Energy/bandwidth estimation + display                                                                 |                                |
| Build + estimate TRX transfer                                                                         |                                |
| Build + estimate USDT TRC-20 transfer                                                                 |                                |
| **TRON swap is DEFERRED from v1** — no provider with a verified atomic integrator-fee mechanism found |                                |

---

### P5: Ethereum/EVM — Receive, Send, Swap

**Status:** ⛔ Not started — out of v1 scope; EVM receive rows/tabs removed in P9.

| Task                                                         | Notes                          |
| ------------------------------------------------------------ | ------------------------------ |
| EVM ChainAdapter implementation                              |                                |
| Alchemy (Infura fallback) data provider                      |                                |
| Check: does 0x add its own fee on top of our integrator fee? | UNVERIFIED — see UNVERIFIED.md |
| Review 0x commercial terms before production                 | See LEGAL_TODO.md              |
| ETH + ERC-20 USDT/USDC                                       |                                |
| EIP-55 checksum validation                                   |                                |
| EIP-1559 fee estimation                                      |                                |
| Build + estimate ETH transfer                                |                                |
| Build + estimate ERC-20 transfer                             |                                |
| 0x Swap API integration                                      |                                |
| Exact-amount ERC-20 approvals (or Permit2)                   |                                |
| Approval step in swap flow                                   |                                |

---

### P6: Hardening — Accessibility — i18n — Launch

**Status:** ◐ Partial — a11y checks, i18n scaffold, 84 Playwright E2E and CI are in place; WCAG AA audit, full security review, LAUNCH_CHECKLIST.md and the audit/bug-bounty gate remain before mainnet.

| Task                                     | Notes |
| ---------------------------------------- | ----- |
| WCAG AA audit and fixes                  |       |
| i18n scaffold + English content          |       |
| Playwright E2E tests                     |       |
| Testnet integration tests (all chains)   |       |
| Security review                          |       |
| LAUNCH_CHECKLIST.md                      |       |
| LEGAL_TODO.md — review and close items   |       |
| Treasury admin scripts                   |       |
| Mainnet gate + launch checklist          |       |
| Incident-response runbook                |       |
| Kill switch + maintenance banner         |       |
| Recommend independent audit + bug bounty |       |

---

## Open Questions

1. TON derivation path: is `m/44'/607'/0'` (hardened only) still the standard? Some wallets use different patterns. (SLIP-44 confirms 607.)
2. Does 0x add its own protocol/network fee on top of our integrator fee? Check before P5.
3. SunSwap V4 docs — need to determine if there's an atomic swap integrator fee parameter for future TRON swap inclusion.
4. `@telegram-apps/sdk` vs `@tma.js/sdk` — **ANSWERED:** Same project, renamed. `@telegram-apps/sdk` is current (v3.11.8), MIT license. `@tma.js/sdk` is legacy (v3.3.0). Source: npm registry metadata (both share `telegram-mini-apps-dev` org, both MIT).

---

### P3a: Live TON swaps via STON.fi DEX v2 (2026-11-25)

| Area                                                                                                       | Status | Evidence                                             |
| ---------------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------- |
| `@ston-fi/sdk` v2 adapter with 35 bps referral (`referralValue`), 100 bps hard cap, bps/pips guard         | DONE   | `packages/swap-ton/src/fees.ts`, tests               |
| Offline payload builder: TON→jetton, jetton→TON, jetton→jetton (`to`, `value`, body BoC)                   | DONE   | `packages/swap-ton/src/payload.ts`, tests            |
| Signed-payload decoder used by the anti-drainer review                                                     | DONE   | `decodeSwapPayload`, tests                           |
| Same-origin `GET /api/ton/swap/assets` + `POST /api/ton/swap/quote` with strict validation and fail-closed | DONE   | `services/api/src/ton/swap.ts`, `swap.test.ts`       |
| V5R1 `buildSwapTransfer` in chain-ton (signed inside the vault closure)                                    | DONE   | `packages/chain-ton/src/wallet.ts`                   |
| Trade UI: selectors, flip, Max + gas reserve, slippage presets, debounced quote, decoded review, broadcast | DONE   | `apps/miniapp/src/ui/trade.tsx`, `ui-trade.test.tsx` |
| Testnet: official v2.1 router/pTON documented, quotes require an operator endpoint; disabled otherwise     | DONE   | `services/api/README.md`, e2e                        |
| Mainnet REST path kept behind the network switch (mainnet still requires owner sign-off)                   | DONE   | `SwapService`, config                                |

---

### P3b: Tonstakers liquid staking (tsTON) + Activity list polish (2026-11-26)

Branch `feat/p3b-tonstakers-earn`. Sources verified 2026-11-26: `tonstakers/tonstakers-sdk`
(constants + message layout, MIT), `ton-blockchain/liquid-staking-contract` (opcodes, pool.func
deposit semantics), TonAPI OpenAPI + live mainnet `/v2/staking/pool`, `/v2/jettons`, `/v2/accounts`.

| Area                                                                                                      | Status | Evidence                                                    |
| --------------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------- |
| Tonstakers adapter: reviewed pools, `StakingFeePolicy = none`, 1 TON minimum, 1 / 1.05 / 1.1 TON reserves | DONE   | `packages/staking-ton/src/payload.ts`, `index.test.ts`      |
| Offline stake (`pool::deposit` `0x47d54391`) and unstake (tsTON burn `0x595f07bc`, 3 modes) builders      | DONE   | `buildStakePayload`, `buildUnstakePayload`, tests           |
| Decoder for the anti-drainer review (amount recovered from the signed value; mode/owner decoded)          | DONE   | `decodeStakingPayload`, tests                               |
| Same-origin `GET /api/ton/staking/info` with fail-closed testnet, Tonstakers-only validation              | DONE   | `services/api/src/ton/staking.ts`, `staking.test.ts`, route |
| Earn UI: live overview (APY, tsTON + TON value, rate, TVL, stakers, liquidity), Stake/Unstake, Max        | DONE   | `apps/miniapp/src/ui/earn.tsx`, `ui-earn.test.tsx`          |
| Unstake mode selector (Standard / Instant / Best rate) with explainers                                    | DONE   | `earn.tsx`, component + e2e tests                           |
| V5R1 signing → decoded BoC review → emulate (fail-closed) → broadcast → Pending Activity                  | DONE   | `earn.tsx`, `ui-earn.test.tsx`, `earn.spec.ts`              |
| Earn Playwright E2E: stake, instant unstake, unavailable state, both themes, zero CSP violations          | DONE   | `apps/miniapp/src/test/e2e/earn.spec.ts`                    |
| Activity date pills: local `Today` / `Yesterday`, older `Month D`                                         | DONE   | `ui/asset.ts`, `test/activity.test.ts`                      |
| Activity rows: `HH:MM` under the amount, address line no longer carries the time; comments separated      | DONE   | `ui/home.tsx`, `ui-home.test.tsx`                           |

**Untested / open:** live Tonstakers mainnet broadcast (mainnet remains gated behind owner
sign-off, CLAUDE.md §6); TonAPI serializes `total_amount` as a JSON number (display-only), so
TVL/rate above 2^53 are approximate — documented in DECISIONS.md.

---

### Chore: InfraBitWallet rebrand + fullscreen visibility (2026-11-26)

Branch `chore/infrabitwallet-and-fullscreen`.

| Area                                                                         | Status | Evidence                                                           |
| ---------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------ |
| All user-facing `OneZeroWallet` strings → `InfraBitWallet` (UI, docs, tests) | DONE   | `index.html`, `i18n.ts`, `onboarding.tsx`, `wallet.tsx`, docs      |
| Monograms `10`/`OZ` → `IB`                                                   | DONE   | `onboarding.tsx`, `wallet.tsx`, `home.tsx`, `DESIGN.md`            |
| `localStorage` `ozw.*` → `infrabit.*` with one-time migration                | DONE   | `ui/preferences.tsx`, `test/storage.test.ts`                       |
| IndexedDB `onezerowallet` → `infrabitwallet` (Testnet data not carried)      | DONE   | `packages/crypto-vault/src/indexeddb.ts`, e2e                      |
| Fullscreen: retry late WebApp injection + late method attach + Settings row  | DONE   | `TelegramProvider.tsx`, `telegram/fullscreen.tsx`, `ui/wallet.tsx` |
| Component tests for late injection, late methods, Settings toggle            | DONE   | `test/ui-fullscreen.test.tsx`                                      |

---

### P4: InfraBit logo, phrase copy and multi-wallet (2026-11-27)

Branch `feat/logo-copy-multiwallet`.

| Area                                                                                                                                          | Status | Evidence                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------- |
| InfraBit logo replaces the rounded monogram (welcome, unlock, settings card); favicon/apple-touch-icon                                        | DONE   | `ui/logo.tsx`, `src/assets/infrabit-logo-512.png`, `public/favicon.png`, `index.html` |
| "Copy phrase" beside "Hide phrase" on both phrase screens: tab-separated words, `Copied` toast, 60s clipboard clear, security reminder        | DONE   | `ui/clipboard.ts`, `ui/onboarding.tsx`, `ui-wallets.test.tsx`                         |
| Top-left pill renamed from the app name to the active wallet label; opens **My Wallets**                                                      | DONE   | `ui/home.tsx`, `ui/wallet-shell.tsx`                                                  |
| Settings: logo + active wallet label card, **My Wallets** entry; `COMING SOON` Add/Import removed                                             | DONE   | `ui/wallet.tsx`                                                                       |
| Multi-wallet storage: one sealed v5 envelope per wallet under `vault_wallets`; legacy `vault_seal` migrated into slot 1 without re-encryption | DONE   | `packages/crypto-vault/src/wallets.ts`, `wallets.test.ts`                             |
| Create / import (12 & 24 words) / switch / rename / remove a wallet; remove needs that wallet's phrase                                        | DONE   | `VaultManager.addWallet/switchWallet/renameWallet/removeWallet`, `ui/wallets.tsx`     |
| One unlock opens every wallet (one Argon2id run per wallet) so switching is passcode-free                                                     | DONE   | `unlockWalletSet`, `wallets.test.ts`                                                  |
| Passcode rotation, biometric enable/disable and wipe cover every wallet                                                                       | DONE   | `VaultManager.changePasscode/enableBiometric/disableBiometric/wipe`                   |
| Unit + component + Playwright tests for logo, copy and multi-wallet                                                                           | DONE   | `crypto-vault/wallets.test.ts`, `ui-wallets.test.tsx`, `e2e/wallets.spec.ts`          |

**Untested / open:** switching a large wallet set costs one Argon2id derivation per wallet at
unlock (see DECISIONS.md); adding or removing a wallet drops biometric wraps and the user must
re-enable biometrics; the copy fallback (`execCommand`) is best-effort and cannot always clear the
clipboard on browsers that deny programmatic writes.

---

### P5: Trade/Earn spacing, single chevron and mobile fullscreen (2026-11-27)

Branch `fix/trade-earn-padding-and-mobile-fullscreen`.

| Area                                                                                                    | Status | Evidence                                                      |
| ------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------- |
| Top breathing room under the sticky header on Trade and Earn (form + review) via `pt-3`                 | DONE   | `ui/trade.tsx`, `ui/earn.tsx`, `e2e/design.spec.ts`           |
| Trade asset selects use `appearance-none` so only the custom chevron renders                            | DONE   | `ui/trade.tsx`, `e2e/design.spec.ts`                          |
| Mobile fullscreen via `TelegramWebviewProxy` (`web_app_request_fullscreen` / `web_app_exit_fullscreen`) | DONE   | `telegram/fullscreen.tsx`, `test/ui-fullscreen.test.tsx`      |
| Optimistic bridge toggle reverts with a toast when Telegram ignores the request                         | DONE   | `fullscreen.tsx`, `ui-fullscreen.test.tsx`                    |
| Bridge-aware detection keeps the control hidden on pre-8.0 clients                                      | DONE   | `telegramBridgeFullscreenSupported`, `ui-fullscreen.test.tsx` |
| 360–390px mobile viewport: toggle visible, inside the viewport, Settings row present                    | DONE   | `e2e/fullscreen.spec.ts`                                      |

**Root cause:** mobile Telegram clients expose the WebView bridge but not the Bot API 8.0
`requestFullscreen` methods on every client build, and mobile WebViews do not implement the
standard browser Fullscreen API — both old detection paths returned false. See DECISIONS.md.

---

### P6: iOS fullscreen native events + safe-area clearance (2026-11-27)

Branch `fix/ios-fullscreen-insets-and-events`.

| Area                                                                                                   | Status | Evidence                                            |
| ------------------------------------------------------------------------------------------------------ | ------ | --------------------------------------------------- |
| Intercept `Telegram.WebView.receiveEvent` (snake_case) alongside `WebApp.onEvent`, preserving handlers | DONE   | `telegram/fullscreen.tsx`, `ui-fullscreen.test.tsx` |
| `fullscreen_changed` confirms the bridge request and clears the 1.5 s timer (no false error toast)     | DONE   | `fullscreen.tsx`, unit + Playwright mobile test     |
| `safe_area_changed` / `content_safe_area_changed` update `--tg-*-inset-*` and the shell padding        | DONE   | `fullscreen.tsx`, `ui-fullscreen.test.tsx`          |
| Shell + sticky headers pad by safe-area + content-safe-area; 48 px fallback in fullscreen, 0 on exit   | DONE   | `ui/common.tsx`, unit test                          |
| Request fresh insets via `web_app_request_safe_area` / `web_app_request_content_safe_area`             | DONE   | `requestBridgeSafeArea`, e2e assertion              |
| Fullscreen icon direction: outward expand when not fullscreen, inward collapse when fullscreen         | DONE   | unit icon-path assertions                           |

**Untested:** real iOS hardware; verified against the documented wire format and simulated native
events. See DECISIONS.md for the root cause.

---

### P7: TelegramGameProxy native events (iOS) (2026-11-27)

Branch `fix/ios-telegram-game-proxy-events`.

| Area                                                                                                                     | Status | Evidence                                           |
| ------------------------------------------------------------------------------------------------------------------------ | ------ | -------------------------------------------------- |
| Early-boot dispatcher installed from `main.tsx` (no inline script) across TelegramGameProxy / legacy / WebView / message | DONE   | `telegram/native-events.ts`, `main.tsx`            |
| Pre-subscribe event buffer (max 32), microtask flush safe under StrictMode remounts                                      | DONE   | `native-events.ts`, `ui-fullscreen.test.tsx`       |
| Object AND JSON-string `eventData` parsing, unknown events ignored, read-only globals tolerated                          | DONE   | `parseNativeTelegramEvent`, unit + e2e tests       |
| `fullscreen_changed` cancels the 1.5 s timer, re-requests both safe areas, keeps collapse icon + clearance               | DONE   | `fullscreen.tsx`, unit + Playwright mobile test    |
| Safe-area events via TelegramGameProxy update computed top padding; content inset resets to 0px on exit                  | DONE   | `ui-fullscreen.test.tsx`, `e2e/fullscreen.spec.ts` |

**Untested:** real iOS hardware; verified against the documented wire format and simulated native
events on both Playwright engines.

---

### P8: Telegram swipe lock + native chrome colours (2026-11-27)

Branch `feat/telegram-swipe-lock-and-chrome`.

| Area                                                                                                   | Status | Evidence                                        |
| ------------------------------------------------------------------------------------------------------ | ------ | ----------------------------------------------- |
| `disableVerticalSwipes` + `web_app_setup_swipe_behavior { allow_vertical_swipe: false }` on ready      | DONE   | `telegram/bridge.ts`, `TelegramProvider`, tests |
| Swipe lock re-asserted on every `fullscreen_changed` (native + WebApp events)                          | DONE   | `fullscreen.tsx`, `ui-telegram-chrome.test.tsx` |
| `overscroll-behavior-y: none` on html/body/#root and the phone frame                                   | DONE   | `index.css`, `ui/common.tsx`                    |
| `web_app_set_header_color` / `web_app_set_background_color` + WebApp methods on mount and theme toggle | DONE   | `telegram/bridge.ts`, `ui/preferences.tsx`      |
| Exact DESIGN.md canvas hexes (`#DFF2E6` / `#0A0F0D`, dark header no longer `bg_color`)                 | DONE   | `ui/preferences.tsx`, `bridge.ts`               |

**Untested:** real iOS hardware; verified through the bridge recorder in unit tests and the
mobile Playwright flow.

---

### P9: Server-driven network wiring + TON-only v1 surfaces (2026-11-27)

Branch `feat/mainnet-network-wiring`.

| Area                                                                                                                 | Status | Evidence                                                       |
| -------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------- |
| `GET /api/ton/config` (network, swapEnabled, stakingEnabled, swapFeeBps, referralConfigured; no secrets)             | DONE   | `apps/miniapp/api/ton/config.ts`, `services/api/src/config.ts` |
| Startup warning when mainnet runs without a usable `STON_REFERRAL_ADDRESS` (no key/address in the message)           | DONE   | `config.ts`, `config.test.ts`                                  |
| Mini App fetches the config at startup and fails closed to testnet with swaps/staking disabled                       | DONE   | `src/ton/config.ts`, `App.tsx`, `ton-config.test.ts`           |
| Active network threaded through shell/home/send/trade/earn/tx-detail: API calls, UQ vs 0Q addresses, Send validation | DONE   | `ui/network.ts`, screens, `ui-mainnet.test.tsx`                |
| Network-specific explorer links (`tonviewer.com` vs `testnet.tonviewer.com`) and pending counterparties              | DONE   | `ui/network.ts`, `tx-detail.tsx`                               |
| TESTNET badge / "TON Testnet" only on testnet                                                                        | DONE   | `home.tsx`, `tx-detail.tsx`                                    |
| Deposit is TON-only; TRON/EVM receive tabs + QR removed; TRON/EVM home rows removed                                  | DONE   | `deposit.tsx`, `wallet-shell.tsx`, unit + e2e                  |
| E2E mainnet + testnet flows                                                                                          | DONE   | `src/test/e2e/mainnet.spec.ts`, config mocks in all e2e mocks  |

**Remaining for mainnet launch:** API authentication/rate limiting, PIN/backup policy (P0 items from the pre-mainnet audit), treasury sign-off, and the manual 1–2 TON smoke test.

---

### P10: Pre-mainnet security hardening (API auth, PIN/backup, legal) (2026-11-27)

Branch `feat/mainnet-security-hardening`.

| Area                                                                                              | Status | Evidence                                                                         |
| ------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------- |
| `REQUIRE_TELEGRAM_AUTH` + `TELEGRAM_BOT_TOKEN`; fail closed when auth is on without a token       | DONE   | `services/api/src/config.ts`, `config.test.ts`                                   |
| initData HMAC verification (official spec, constant-time, 24h/5min freshness)                     | DONE   | `telegram/auth.ts`, `auth.test.ts`                                               |
| Auth enforced on all provider routes; `/api/ton/config` stays public; clean bypass when disabled  | DONE   | `api-guard.ts`, all handlers, `api-guard.test.ts`                                |
| Client sends `X-Telegram-Init-Data` on every `/api/ton/*` call                                    | DONE   | `src/ton/api.ts`                                                                 |
| Fixed-window rate limits (reads 60/min, heavy 20/min) with `429` + `Retry-After`, pluggable store | DONE   | `rate-limit.ts`, `api-guard.ts`, tests                                           |
| 6-digit PIN policy (old 4-digit vaults still unlock/rotate)                                       | DONE   | `packages/crypto-vault/src/vault.ts`, `policy.test.ts`                           |
| Mandatory 3-word backup quiz on Create (onboarding + My Wallets)                                  | DONE   | `onboarding.tsx` `VerifyScreen keepPhrase`, `App.tsx`, `wallets.tsx`, unit + e2e |
| Self-hosted Terms of Use / Privacy Policy sheets (onboarding + Settings → About & legal)          | DONE   | `ui/legal.tsx`, e2e                                                              |

**Remaining P0 before the mainnet switch:** treasury/referral sign-off, independent audit + bug
bounty, jurisdiction/sanctions/ToS legal review, and the manual 1–2 TON mainnet smoke test.

---

### P10.1: Telegram `initData` from the launch hash (2026-11-29)

Branch `fix/telegram-initdata-from-hash`. Live clients without `telegram-web-app.js` have no
`window.Telegram.WebApp.initData`; every protected `/api/ton/*` call returned `401`.

| Area                                                                                           | Status | Evidence                                              |
| ---------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------- |
| Capture `tgWebAppData` from `location.hash` (query fallback), outer layer decoded exactly once | DONE   | `src/telegram/init-data.ts`, `src/main.tsx`           |
| Cache in memory + `sessionStorage` (`infrabit_tg_init_data`), restricted-WebView safe          | DONE   | `init-data.ts`, `init-data.test.ts`                   |
| `X-Telegram-Init-Data` from `getTelegramInitData()` on every `/api/ton/*` call                 | DONE   | `src/ton/api.ts`                                      |
| Tests: real HMAC round-trip (no double decode), persistence, precedence, E2E hash-only boot    | DONE   | `init-data.test.ts`, `src/test/e2e/init-data.spec.ts` |

---

### P10.2: Server-side initData HMAC fix + 401 diagnostics (2026-11-29)

Branch `fix/telegram-auth-verify`. Valid live payloads were rejected with `401 unauthorized`
because the payload HMAC was keyed with the HEX TEXT of `secret_key` instead of its raw bytes.

| Area                                                                                        | Status | Evidence                                                                           |
| ------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------- |
| HMAC keyed with the raw 32-byte `secret_key` digest (Telegram spec), auth_date in seconds   | DONE   | `services/api/src/telegram/auth.ts`                                                |
| Case-insensitive `x-telegram-init-data` lookup (any casing, `string \| string[]`)           | DONE   | `api-guard.ts`                                                                     |
| One-line 401 diagnostics: route path + reason code only, never initData/user/token          | DONE   | `api-guard.ts`, `api-guard.test.ts`                                                |
| `TELEGRAM_BOT_TOKEN` trimmed; one surrounding quote pair stripped with a value-free warning | DONE   | `config.ts`, `config.test.ts`                                                      |
| Tests: independent spec signer, full Vercel adapter → guard → verifier path, regression     | DONE   | `auth.test.ts`, `api-guard.test.ts`, `apps/miniapp/test/api/ton/portfolio.test.ts` |

---

### P10.3: Swap assets/quotes — payload, pair default and no-route (2026-11-29)

Branch `fix/swap-assets-and-quote`. Trade froze on a 3.9 MB asset dump and quotes 503'd after ~8 s.

| Area                                                                                                   | Status | Evidence                                         |
| ------------------------------------------------------------------------------------------------------ | ------ | ------------------------------------------------ |
| Assets use `POST /v1/assets/query` (essential tag, limit 50), filtered and cached 5 min                | DONE   | `services/api/src/ton/swap.ts`                   |
| Native TON + canonical mainnet USDT always first; user-held jettons appended                           | DONE   | `swap.ts`, `apps/miniapp/api/ton/swap/assets.ts` |
| Response capped at 50 assets and < 30 kB (asserted in tests)                                           | DONE   | `swap.test.ts`                                   |
| Trade: loading selectors, 50-option UI cap, USDT-by-address default, 350 ms debounce, abortable quotes | DONE   | `ui/trade.tsx`, `ui/trade-defaults.ts`           |
| Quote: 400/404/422 → fast `no_route` (404), 5xx/timeout → `swap_unavailable` (503)                     | DONE   | `swap.ts`, `apps/miniapp/api/ton/swap/quote.ts`  |
| One safe `console.warn` per quote failure (`stage`, `status`, `ms`, `code` only)                       | DONE   | `swap.ts`, `swap.test.ts`                        |

---

### P11: Mainnet smoke-test fixes, Gram rebrand and live-UI cleanup (2026-11-29)

Branch `fix/mainnet-pr1-polish`. First live mainnet pass verified receive, send, swap and 0.35%
fee accrual (STON.fi vault `balance: 1016` micro-USDT).

| Area                                                                                  | Status | Evidence                                             |
| ------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------- |
| Authenticated `/api/ton/*` responses are `Cache-Control: private, no-store`           | DONE   | `apps/miniapp/api/ton/**`                            |
| Network-aware submitted/empty copy (no hardcoded "TON Testnet")                       | DONE   | `ui/network.ts`, send/trade/earn                     |
| Receipt: single header label; non-bounceable UQ… counterparty                         | DONE   | `ui/tx-detail.tsx`                                   |
| MAX sends the exact displayed amount (no hidden CARRY_ALL sweep)                      | DONE   | `ui/send.tsx`                                        |
| Swap assets: thin-query union, tolerant parsing, honest Trade polish                  | DONE   | `services/api/src/ton/swap.ts`, `ui/trade.tsx`       |
| Token icons resolve by canonical address; local GRAM/USDT/tsTON/NOT/DOGS/STON marks   | DONE   | `ui/coin-icons.tsx`                                  |
| Native coin rebranded Gram/GRAM in the UI (network stays TON)                         | DONE   | `ui/asset.ts`, send/tx/home/coin-detail              |
| Market/Assistant tabs behind feature flags (off); inert Sell/chart/settings rows gone | DONE   | `ui/features.ts`, `ui/nav.tsx`, screens              |
| `maintenanceBanner` + `signingDisabled` in `/api/ton/config`; broadcast fails closed  | DONE   | `services/api/src/config.ts`, `api/ton/broadcast.ts` |
| CI triggers on `master`; home-test wait hardened                                      | DONE   | `.github/workflows/ci.yml`, `ui-home.test.tsx`       |

---

### P12: Live pricing, trust badges, Home formatting, `.ton` DNS (2026-11-29)

Branch `feat/mainnet-pr2-pricing-and-polish`.

| Area                                                                                       | Status   | Evidence                                                                                  |
| ------------------------------------------------------------------------------------------ | -------- | ----------------------------------------------------------------------------------------- |
| STON.fi asset parser reads nested `meta.*` and `dex_price_usd`; popular-first ordering     | DONE     | `services/api/src/ton/swap.ts`, `swap.test.ts`                                            |
| Jetton USD prices in `/api/ton/portfolio` and `totalUsd` (cached query map + per-asset)    | DONE     | `ton/pricing.test.ts`, `service.ts`, `token-registry.ts`                                  |
| Home trust badges: Verified / Unverified / Scam; spoofed GRAM/TON jettons flagged          | DONE     | `ui/asset.ts`, `ui/home.tsx`                                                              |
| Home amounts `x.xxx` with `<0.001` dust; Coin Detail / Receipt keep full precision         | DONE     | `ui/asset.ts`, `format-home.test.ts`                                                      |
| `.ton` DNS: authenticated `/api/ton/dns` (TonAPI → TON Center), Send form + Review display | DONE     | `ton/dns.ts`, `api/ton/dns.ts`, `ui/send.tsx`                                             |
| Coin Detail: Receive ↓ icon, working Swap action with Trade prefill                        | DONE     | `ui/coin-detail.tsx`, `ui/trade.tsx`, `wallet-shell.tsx`                                  |
| Wallet V4R2 import/signing                                                                 | DEFERRED | Needs wallet-version persistence through seal/session and every builder; see DECISIONS.md |

---

### P13: Multichain foundation + navigation cleanup (PR 3, 2026-11-30)

Branch `feat/pr3-multichain-foundation`. Foundation only: TON remains the sole enabled chain and
no live BTC/ETH/SOL/XRP flows were added. V4R2 import/signing stays deferred.

| Area                                                                                   | Status   | Evidence                                                    |
| -------------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------- |
| Bottom tab bar removed; Settings is a Home header gear (`aria-label="Settings"`)       | DONE     | `ui/nav.tsx`, `ui/home.tsx`, `ui/wallet-shell.tsx`          |
| Settings gains a `< Back` pill; Home/Activity use safe-area bottom padding             | DONE     | `ui/wallet.tsx`, `ui/home.tsx`                              |
| Playwright/unit tests navigate via the gear (Chromium + WebKit)                        | DONE     | `e2e/design.spec.ts`, `e2e/onboarding.spec.ts`, `ui-*.test` |
| Multichain derivation: TON (identical), TRON, EVM, SOL, BTC (BIP-84), XRP              | DONE     | `crypto-vault/src/multichain.ts`, `multichain.test.ts`      |
| `supportedChains` in public account metadata; `ton-native-only` throws typed error     | DONE     | `session.ts`, `multichain.test.ts`                          |
| Zeroizing helpers (`withDerivedChainKey`, `derivePublicChainKey`)                      | DONE     | `multichain.ts`, `multichain.test.ts`                       |
| `ChainAdapter`/`ChainMetadata`/`ChainRegistry` in core                                 | DONE     | `core/src/chain.ts`, `chain.test.ts`                        |
| `TonChainAdapter` wrapping live TON builders, fail-closed dependencies                 | DONE     | `chain-ton/src/adapter.ts`, `adapter.test.ts`               |
| Mini App consumes `ChainId`-tagged assets/activity via the registry (TON only enabled) | DONE     | `ui/chains.ts`, `ui/asset.ts`, `ui/wallet-shell.tsx`        |
| `/api/ton/*` unchanged (`private, no-store`); CSP unchanged                            | DONE     | `apps/miniapp/api/ton/**`, `vercel.json`                    |
| Architecture note                                                                      | DONE     | `docs/MULTICHAIN.md`                                        |
| Wallet V4R2 import/signing                                                             | DEFERRED | See DECISIONS.md                                            |

---

### P14: EVM chains — Ethereum, Base, Arbitrum, BNB Smart Chain, Polygon (PR 4, 2026-12-01)

Branch `feat/pr4-evm-chains`. TON stays the primary/default network; EVM is managed natively in
the wallet UI. No WalletConnect, no external dApp browser, no EVM swaps/staking. All provider
traffic (RPC, prices, explorer) is server-side, so CSP `connect-src 'self'` is unchanged.

| Area                                                                                       | Status      | Evidence                                                                                     |
| ------------------------------------------------------------------------------------------ | ----------- | -------------------------------------------------------------------------------------------- |
| `packages/chain-evm`: adapter for 5 networks sharing `m/44'/60'/0'/0/0`, EIP-55 addresses  | DONE        | `chain-evm/src/{adapter,networks,address}.ts`                                                |
| Curated ERC-20 allowlist (USDC, USDT, WETH, WBTC, WBNB) from primary sources               | DONE        | `chain-evm/src/networks.ts`, `docs/DECISIONS.md`                                             |
| EIP-1559 fee arithmetic, gas limits, unsigned builder + signature assembly                 | DONE        | `chain-evm/src/{fees,transfer,abi}.ts`                                                       |
| Fail-closed adapter (no provider / fee estimator / broadcaster → typed error)              | DONE        | `chain-evm/src/adapter.ts`, `adapter.test.ts`                                                |
| `GET /api/evm/portfolio`, `GET /api/evm/activity` (private, no-store, authenticated)       | DONE        | `apps/miniapp/api/evm/[route].ts`                                                            |
| `POST /api/evm/estimate-fee`, `POST /api/evm/broadcast` (kill switch + rate limit)         | DONE        | `apps/miniapp/api/evm/[route].ts`                                                            |
| Server RPC config with defaults and per-network overrides; DeFiLlama prices (cached)       | DONE        | `services/api/src/evm/{config,rpc,price,service}.ts`                                         |
| Home: TON first, then non-zero EVM assets + pinned ETH/USDC (ETH/Base), badges, combined $ | DONE        | `ui/home.tsx`, `ui/asset.ts`, `ui/wallet-shell.tsx`                                          |
| Receive: TON/EVM tabs with the shared `0x…` address note                                   | DONE        | `ui/deposit.tsx`                                                                             |
| Send native/ERC-20 with fee preview (native + USD) and local EIP-1559 signing              | DONE        | `ui/send-evm.tsx`, `evm/api.ts`                                                              |
| Coin Detail / Transaction Receipt for EVM (network badge, explorer, full precision)        | DONE        | `ui/coin-detail.tsx`, `ui/tx-detail.tsx`                                                     |
| `ton-native-only` wallets hide EVM and explain why in Settings                             | DONE        | `ui/chains.ts`, `ui/wallet.tsx`, `ui-evm.test.tsx`                                           |
| Unit tests: EIP-55, calldata, serialization + signature recovery, fail-closed, handlers    | DONE        | `chain-evm/src/*.test.ts`, `services/api/src/evm/*.test.ts`, `test/api/evm/handlers.test.ts` |
| E2E: multi-network Home, EVM Receive QR/address, EVM Send (mocked RPC), TON-only hiding    | DONE        | `src/test/e2e/evm.spec.ts`                                                                   |
| EVM activity without `EVM_EXPLORER_API_KEY`                                                | FAIL-CLOSED | Returns `{ items: [] }`; never a fabricated history                                          |
| Base/BNB activity on Etherscan V2 free tier                                                | UNVERIFIED  | Etherscan lists Base and BSC as paid-tier for API keys                                       |
| EVM swaps / staking                                                                        | DEFERRED    | Out of PR 4 scope                                                                            |

---

### P15: Solana — SOL + curated SPL tokens (PR 5, 2026-12-02)

Branch `feat/pr5-solana-chain`. TON stays the primary/default network; Solana is managed natively
in the wallet UI. No dApp browser or Wallet Standard injection is added, and every RPC/price call
stays server-side so CSP `connect-src 'self'` is unchanged. The Vercel Hobby budget is now 12/12.

| Area                                                                                      | Status   | Evidence                                                                       |
| ----------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------ |
| `packages/chain-sol`: Base58 address validation, curated mints, PDA/ATA derivation        | DONE     | `chain-sol/src/{address,pda,constants}.ts`                                     |
| Instruction builders: System transfer, TransferChecked, idempotent ATA creation           | DONE     | `chain-sol/src/instructions.ts`, `instructions.test.ts`                        |
| Legacy message compiler, canonical account ordering, Ed25519 signing, base64 wire format  | DONE     | `chain-sol/src/transaction.ts`, `transaction.test.ts`                          |
| `SolChainAdapter` with fail-closed injected provider / fee / broadcast / context          | DONE     | `chain-sol/src/adapter.ts`, `adapter.test.ts`                                  |
| Vault: `sol` in `PublicAccountInfo` + Ed25519 message signing (zero-filled key)           | DONE     | `crypto-vault/src/session.ts`                                                  |
| Server: portfolio (`getBalance` + `getTokenAccountsByOwner`), DeFiLlama prices (cached)   | DONE     | `services/api/src/sol/{service,price}.ts`, `service.test.ts`                   |
| Server: activity (`getSignaturesForAddress` + parsed transactions), fee, broadcast        | DONE     | `services/api/src/sol/service.ts`, `service.test.ts`                           |
| Single Vercel function `api/sol/[route].ts` (12/12 functions); guard, limits, kill switch | DONE     | `apps/miniapp/api/sol/[route].ts`, `test/api/sol/handlers.test.ts`             |
| Home: TON → EVM → Solana rows (SOL badge), unified USD total                              | DONE     | `ui/home.tsx`, `ui/asset.ts`, `ui/wallet-shell.tsx`                            |
| Receive: Solana tab with Base58 address + QR                                              | DONE     | `ui/deposit.tsx`                                                               |
| Send: native SOL + curated SPL tokens, ATA rent note, local signing, Solscan receipt      | DONE     | `ui/send-sol.tsx`, `sol/api.ts`                                                |
| `ton-native-only` wallets hide Solana                                                     | DONE     | `ui/chains.ts`, `ui-sol.test.tsx`                                              |
| Unit tests: chain-sol (21), API handlers/services, UI (6), boundary/function budget       | DONE     | `chain-sol/src/*.test.ts`, `services/api/src/sol/*.test.ts`, `ui-sol.test.tsx` |
| Playwright E2E: Home rows, Receive, Send (mocked RPC), TON-only hiding                    | DONE     | `src/test/e2e/sol.spec.ts` (Chromium + WebKit)                                 |
| Solana swaps / staking                                                                    | DEFERRED | Out of PR 5 scope                                                              |

---

### P16: Bitcoin, XRP, unified chain router and chain-badge avatars (PR 6, 2026-12-02)

Branch `feat/pr6-btc-xrp-and-icons`. TON stays primary; Bitcoin and XRP are native UI flows.
Serverless functions dropped from 12/12 to **11/12** by replacing `api/evm/[route].ts` and
`api/sol/[route].ts` with one `api/chain/[chain]/[route].ts`. No dApp browser or injection hooks.
All RPC/price calls remain server-side (CSP unchanged).

| Area                                                                                     | Status | Evidence                                                                          |
| ---------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------- |
| Unified `/api/chain/<chain>/<route>` router (EVM, Solana, BTC, XRP) — 11/12 functions    | DONE   | `apps/miniapp/api/chain/[chain]/[route].ts`, boundary test                        |
| `packages/chain-btc`: Bech32 validation (P2WPKH + P2TR recipients), UTXO selection, dust | DONE   | `chain-btc/src/{address,utxo}.ts`, tests                                          |
| BIP-143 sighash, witness serialization, DER signature, fail-closed adapter               | DONE   | `chain-btc/src/{transaction,adapter}.ts`, tests                                   |
| `packages/chain-xrp`: Base58Check `r…`, Destination Tag bounds, 1 XRP reserve guard      | DONE   | `chain-xrp/src/{address,constants}.ts`, tests                                     |
| Canonical Payment serialization + SHA-512Half, DER signing, tx_blob                      | DONE   | `chain-xrp/src/{serialization,adapter}.ts`, tests                                 |
| Vault exposes BTC (`bc1q…`) and XRP (`r…`) addresses; signs their 32-byte digests        | DONE   | `crypto-vault/src/{address,session}.ts`                                           |
| Server BTC service (mempool.space): portfolio/activity/fee/broadcast                     | DONE   | `services/api/src/btc/*`, `service.test.ts`                                       |
| Server XRP service (XRPL JSON-RPC): portfolio/activity/fee/activation/broadcast          | DONE   | `services/api/src/xrp/*`, `service.test.ts`                                       |
| `TokenAvatar` cutout chain badge; inline native marks for BTC/XRP/SOL/BNB/POL/USDC       | DONE   | `components/TokenAvatar.tsx`, `ui/coin-icons.tsx`, token-avatar test              |
| Home order TON → EVM → Solana → Bitcoin → XRP; unified USD total                         | DONE   | `ui/home.tsx`, `ui/wallet-shell.tsx`, `ui/asset.ts`                               |
| Receive tabs for Bitcoin and XRP (with destination-tag note); Send flows + explorers     | DONE   | `ui/deposit.tsx`, `ui/send-btc.tsx`, `ui/send-xrp.tsx`, `ui/tx-detail.tsx`        |
| Tests: chain packages, services, handlers, TokenAvatar, Playwright Chromium + WebKit     | DONE   | `chain-*/src/*.test.ts`, `test/api/chain/handlers.test.ts`, `e2e/btc-xrp.spec.ts` |
| Bitcoin/XRP swaps or staking                                                             | N/A    | Out of scope                                                                      |

---

### P17: Tonstakers live metrics fix + cross-chain swaps (2026-12-02)

Branch `feat/earn-and-crosschain-swap`. CSP and the 11/12 serverless budget are unchanged; all
provider traffic stays server-side.

| Area                                                                                       | Status | Evidence                                                                                      |
| ------------------------------------------------------------------------------------------ | ------ | --------------------------------------------------------------------------------------------- |
| Staking metrics fall back to keyless public TonAPI when a configured key is rejected       | DONE   | `services/api/src/ton/staking.ts`, `staking.test.ts`                                          |
| Optional `TONSTAKERS_API_BASE`; public TonAPI fallback if it fails                         | DONE   | `services/api/src/config.ts`, `staking.ts`                                                    |
| Sanitized 503 diagnostics (`reason`) + server warning                                      | DONE   | `apps/miniapp/api/ton/staking/info.ts`                                                        |
| Earn displays **TON** (native) with tsTON liquid-staking output                            | DONE   | `ui/earn.tsx`                                                                                 |
| Cross-chain swap service (ChangeNOW v2-compatible REST) with 9-chain registry              | DONE   | `services/api/src/swap/{assets,crosschain}.ts`, tests                                         |
| `POST /api/chain/swap/quote` and `/create` in the unified router (still 11 functions)      | DONE   | `apps/miniapp/api/chain/[chain]/[route].ts`, `test/api/chain`                                 |
| Trade mode switch: TON↔TON stays on STON.fi; every other pair uses the provider            | DONE   | `ui/trade-router.tsx`, `ui/crosschain-trade.tsx`                                              |
| All-chain sell/buy selectors with cutout chain badges; quote, min, time and network fee    | DONE   | `ui/crosschain-trade.tsx`, `src/swap/assets.ts`                                               |
| Order creation uses `payinAddress`/`payinExtraId`; source transfer via the chain adapter   | DONE   | `ui/crosschain-trade.tsx`                                                                     |
| Tests: staking fallback, swap service, router routes, Trade routing, E2E Chromium + WebKit | DONE   | `staking.test.ts`, `swap/*.test.ts`, `ui-trade-crosschain.test.tsx`, `e2e/crosschain.spec.ts` |

---

### P18: iOS safe-area re-sync, biometrics enable flow, multi-provider swaps (2026-12-07)

| Area                                                                                      | Status | Evidence                                                                              |
| ----------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------- |
| Safe-area re-sync on foreground/`activated`/fullscreen events + 44px fullscreen floor     | DONE   | `telegram/fullscreen.tsx`, `ui-fullscreen.test.tsx`                                   |
| Safe-area re-sync immediately on vault unlock (100ms/400ms follow-ups)                    | DONE   | `App.tsx`, `fullscreen.tsx`                                                           |
| Settings biometrics: init → requestAccess → openSettings fallback → authenticate → token  | DONE   | `ui/wallet.tsx`, `ui-wallet.test.tsx`                                                 |
| Provider cascade ChangeNOW → SimpleSwap → Changelly (skip when unset, roll over on pause) | DONE   | `services/api/src/swap/{crosschain,changenow,simpleswap,changelly}.ts`, cascade tests |
| Automated 2-leg `A → USDT → B` quote + composite order creation                           | DONE   | `crosschain.ts`, `provider-cascade.test.ts`                                           |
| `2-step route via USDT` badge on the Trade review card                                    | DONE   | `ui/crosschain-trade.tsx`                                                             |

---

### P19: `USD₮` normalization, TON-USDT cross-chain swaps, grouped Trade picker (2026-12-08)

Branch `fix/usdt-ton-swaps-and-picker`. STON.fi/TonAPI label Tether `USD₮` (U+20AE); every symbol
comparison now normalizes it to `USDT`, so TON USDT is recognized as the cross-chain asset it is.

| Area                                                                                        | Status | Evidence                                                                            |
| ------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------- |
| Shared `normalizeTokenSymbol` (built `@onezerowallet/chain-ton`, used client + API)         | DONE   | `chain-ton/src/format.ts`, `swap/crosschain.ts`, `swap/assets.ts`                   |
| `USD₮ · ton` → any non-TON chain routes to the cross-chain quote (never "TON only")         | DONE   | `ui/trade-router.tsx`, `swap/assets.ts`, `test/swap-assets.test.ts`                 |
| Cross-chain deposit signs a TEP-74 (`0xf8a7ea5`) jetton transfer for `USD₮ · ton`           | DONE   | `ui/crosschain-trade.tsx`, `ui-trade-crosschain.test.tsx`                           |
| 2-leg USDT fallback skips the redundant USDT → USDT leg 1 when selling TON USDT             | DONE   | `swap/crosschain.ts`, `provider-cascade.test.ts`                                    |
| STON.fi quote: USDT → TON resolves; 4xx/liquidity bodies are `400 no_route`, not opaque 503 | DONE   | `ton/swap.ts`, `ton/http.ts`, `api/ton/swap/quote.ts`, `ton/swap.test.ts`           |
| Trade UI surfaces the quote error next to a 0.0 "You buy" (Review never silently disabled)  | DONE   | `ui/trade.tsx`, `ui/trade-router.tsx`, `ui-trade.test.tsx`                          |
| Trade picker grouped by coin, ranked by market volume, branded `@web3icons/react` marks     | DONE   | `ui/trade-asset-{groups,picker}.tsx`, `ui/coin-icons.tsx`, `trade-grouping.test.ts` |
| Branded network marks replace letter discs in `TokenAvatar` cutout badges                   | DONE   | `components/TokenAvatar.tsx`, `coin-icons.test.tsx`                                 |

---

### P20: Swap stabilization — router allowlist, proactive minimums, USDT hubs (2026-12-08)

| Area                                                                                    | Status | Evidence                                                                           |
| --------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------- |
| `STON_ALLOWED_ROUTERS` normalized via `Address.parse().toRawString()` (EQ…/UQ…/0:…)     | DONE   | `services/api/src/ton/swap.ts`, `swap.test.ts`                                     |
| Rejected router's canonical `EQ…` returned in the structured error (`router`)           | DONE   | `ton/swap.ts`, `api/ton/swap/quote.ts`, `swap.test.ts`                             |
| Proactive provider minimum when a pair returns no_quote/no bound (0.804 TON → USDT·eth) | DONE   | `swap/crosschain.ts`, `swap/{changenow,simpleswap}.ts`, `provider-cascade.test.ts` |
| Universal USDT hub fallback via `USDT · tron` then `USDT · bsc` (BEP-20 id fixed)       | DONE   | `swap/crosschain.ts`, `provider-cascade.test.ts`                                   |
| Actionable no-quote copy ("Amount is too small for this network's fees…")               | DONE   | `ui/crosschain-trade.tsx`, `ui-trade-crosschain.test.tsx`                          |
| STON router warning rendered once on the unified Trade view                             | DONE   | `ui/trade.tsx`, `ui/trade-router.tsx`, `ui-trade.test.tsx`                         |

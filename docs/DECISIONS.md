# InfraBitWallet — Decisions

## Decision: TON Swap Provider → STON.fi (direct DEX v2 SDK)

**Status:** Accepted

**Recommendation:** STON.fi DEX v2 via the direct DEX v2 SDK, using `referralValue` in basis points.

**Reasons:**

- Established TON DEX with deepest liquidity.
- Direct SDK supports `referralValue` parameter (bps): 35 bps = 0.35%.
- Fee accrues in DEX v2 Vault for controlled withdrawal.
- Permissively documented API — no copyleft concerns.

**Source:** https://docs.ston.fi/developer-section/omniston/referral-fees (fetched 2026-11-20)

**License:** STON.fi SDK is MIT. API usage is free. No restrictive terms identified.

**Fee mechanism (v1):** Direct DEX v2 SDK with `referralValue: 35` (35 bps = 0.35%) and a referral/receiving address.

**⚠️ bps vs pips warning:** STON.fi OmniSton v1beta8 API (`integrator_fee_pips`) uses pips (1 pip = 0.0001%). The direct DEX v2 SDK (`referralValue`) uses bps (1 bps = 0.01%). 0.35% = **35 bps** = **3500 pips**. The swap-payload builder must use the correct unit for the chosen interface. A mistaken pips value (3500) passed as bps would be rejected by the 1% client-side cap (test required).

**Risks:**

- API rate limits (mitigate: cache quotes, fallback mode).
- SDK versioning — breaking changes.
- DEX V2 Vault withdrawal requires SDK integration.

---

## Decision: EVM Swap Aggregator → 0x Swap API

**Status:** Accepted (provisional — legal review needed)

**Recommendation:** 0x Swap API (https://0x.org)

**Reasons:**

- Leading EVM swap aggregator, routes through all major DEXes.
- Native integrator fee support via `swapFeeRecipient`, `swapFeeBps`, `swapFeeToken`.
- Supports multi-recipient fee splitting.
- Free tier available (higher volume needs custom pricing).
- Covers Ethereum mainnet + potential future chains (Base, BNB, Arbitrum).

**Source:** https://docs.0x.org/ (fetched 2026-11-20)

**License:** 0x API License Agreement (terms apply for commercial use). Free tier available for dev/test. **Must review commercial terms before production revenue-sharing use** — see `docs/LEGAL_TODO.md`.

**Fee mechanism:** `swapFeeRecipient` address receives `swapFeeBps: 35` (0.35%) of sellAmount. Fee token must be buyToken or sellToken. Trade surplus optional via `tradeSurplusRecipient` (custom plan). 0x may also add its own protocol/network fee — the total cost shown to the user must include everything.

**Risks:**

- API dependency — 0x could change terms, pricing, or availability.
- Centralization risk — single point of failure for EVM swaps.
- **Could 0x add its own fee?** UNVERIFIED — need to check `fees.integratorFee` vs total quote cost before P5.
- License terms for commercial use need legal review.
- API rate limits on free tier.

---

## Decision: TRON Swap — DEFERRED from v1

**Status:** Future work — no suitable provider found for v1

**Finding:** SunSwap V4 (https://sun.io) is the dominant DEX on TRON (current version is V4, which replaces the earlier JustSwap/SunSwap V1-V3 branding). SUN.io also offers SunCurve (stablecoins) and PSM. However, **no documented integrator fee mechanism** was found in the available SunSwap or TRON developer documentation that would support a verifiable atomic fee collection at swap time.

**Source:** https://docs.sun.io/ (fetched 2026-11-20)

**What was checked:**

- SunSwap V4 documentation — swap contract interfaces
- TRON developer hub — TRC-20 swap standards
- SUN.io documentation pages

**Requirement for future inclusion:**
A TRON swap provider must support a verified, atomic integrator-fee mechanism that:

1. Encodes the fee in the swap transaction itself (not a separate transfer).
2. Prevents the user or the swap contract from bypassing the fee.
3. Supports a verifiable fee amount (0.35%) at quote/execution time.

Until then, TRON v1 covers receive and send (TRX, USDT) with energy handling only.

**Risks:**

- Two-transaction fee approach (swap + parallel transfer) was considered and rejected per project guidance: excessive TRON energy/bandwidth costs.
- TRON DeFi ecosystem less mature than EVM — aggregator options are limited.
- SunSwap's terms of service need review.

---

## Decision: GRAM Staking Provider → Tonstakers

**Status:** Accepted

**Recommendation:** Tonstakers (https://tonstakers.com)

**Reasons:**

- Largest TON liquid staking protocol by TVL.
- Full TypeScript SDK available (`tonstakers-sdk` on npm, MIT license).
- `partnerCode` field in SDK allows tracking referrals (no fee in v1, but infrastructure ready).
- Liquid staking via tsTON — users can use tsTON in DeFi.
- Instant unstaking available ("within minutes").
- `getCurrentApy()` returns live APY.
- Automatic compounding ~every 18 hours.

**Source:** https://tonstakers.com/ and https://github.com/tonstakers/tonstakers-sdk (fetched 2026-11-20)

**License:** Tonstakers SDK: MIT.

**Fee mechanism:** None in v1 (`StakingFeePolicy: 'none'`). The SDK's `partnerCode` field is available for future revenue share if policy changes.

**Risks:**

- Smart contract risk (though established protocol).
- Instant unstaking liquidity depends on pool.
- APY is variable and market-dependent.
- Unstaking gas reserve: SDK adds 1 TON fee reserve on stake, 1.05 TON gas for unstake.

---

## Decision: TON Data Provider → TON Center API (with tonconsole.com fallback)

**Status:** Accepted (provisional — GRAM rename impact UNVERIFIED)

**Recommendation:** TON Center API (https://toncenter.com/api/v2/) with fallback to tonconsole.com (https://tonconsole.com/api).

**Reasons:**

- Free tier available (rate-limited).
- REST API for addresses, balances, transactions, jettons.
- Well-documented, widely used.
- Supports testnet.

**Source:** https://toncenter.com/api/v2/ (fetched 2026-11-20)

**License:** Free API tier — rate limits apply. Terms of service standard.

**Risks:**

- **GRAM rename impact UNVERIFIED:** Need to check live TON Center/TonAPI responses in P2 for what they return post-rename. Assumption that they still return "TON" needs verification.
- Rate limits on free tier may require API key (paid upgrade) for production.
- API deprecation risk.
- Mitigation: abstract behind a `TonDataProvider` interface with fallback chaining.

---

## Decision: TRON Data Provider → TronGrid (with fallback to full node RPC)

**Status:** Accepted

**Recommendation:** TronGrid (https://trongrid.io) with FullNode HTTP API as local fallback.

**Reasons:**

- Official TRON infrastructure provider by TRON DAO.
- Scales to production.
- REST + gRPC endpoints for balances, TRC-20, transactions, resources (energy/bandwidth).
- Free tier with API key.

**Source:** https://developers.tron.network/ (fetched 2026-11-20)

**License:** Free tier available. Paid tiers for higher rate limits.

**Risks:**

- Centralization — TronGrid is the primary provider.
- API key needed for rate limits.
- Mitigation: maintain ability to connect directly to public FullNode HTTP endpoints.

---

## Decision: EVM Data Provider → Alchemy (with Infura fallback)

**Status:** Accepted

**Recommendation:** Alchemy (https://alchemy.com) with Infura (https://infura.io) as fallback.

**Reasons:**

- Leading EVM RPC provider, supports all EVM chains.
- Rich API: balances, token metadata, transaction history (via Transfers API), gas estimation.
- Free tier generous enough for development.
- Viem support (our chosen EVM library).

**License:** Standard API terms. Free tier, paid for production scale.

**Risks:**

- Rate limits on free tier.
- API key exposure mitigated by proxying through our keyless API.
- Mitigation: abstract behind `EvmDataProvider` interface, fallback to Infura or public RPCs.

---

## Decision: State Management → Zustand

**Status:** Accepted

**Reasons:**

- Minimal boilerplate compared to Redux Toolkit.
- First-class TypeScript support.
- Works well with React without context providers.
- Lightweight (~1KB).
- Easy to test with store outside React components.

---

## Decision: Package Manager → pnpm

**Status:** Accepted

**Reasons:**

- Strict dependency isolation prevents phantom dependencies.
- Faster installs with content-addressable store.
- Built-in workspace support for monorepo.
- Dependency install scripts disabled unless explicitly allowlisted (security).

**CI impact:** CI uses `pnpm install --frozen-lockfile`. Audit uses `pnpm audit`.

---

## Complete Findings List (Research Results from 2026-11-20)

**10 items identified:**

| #   | Item                                                                                                                                                                                                                  | Verdict                               |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| 1   | **STON.fi fee parameter** — Brief says `referralValue: 35` (bps). Current OmniSton v1beta8 uses `integrator_fee_pips: 3500` (pips). Direct DEX v2 SDK uses `referralValue` in bps. For v1 we use direct SDK with bps. | ✅ bps corrected; pips warning added  |
| 2   | **SunSwap version** — Brief says "e.g. SunSwap." Current docs show SunSwap V4 is latest (not V2). Ecosystem includes SunCurve, PSM, Universal Router.                                                                 | ✅ V4 noted; TRON swaps deferred      |
| 3   | **SunSwap integrator fee undocumented** — No fee mechanism found for atomic collection.                                                                                                                               | 🚫 TRON swap excluded from v1         |
| 4   | **`@telegram-apps/sdk` vs `@tma.js/sdk`** — Brief references `@telegram-apps/sdk`. Docs reference `@tma.js/sdk@4`. Need to verify if same project.                                                                    | UNVERIFIED — verify before P0 install |
| 5   | **GRAM rename — API impact** — Brief says TON→GRAM 2026-06-15. Tonstakers uses "GRAM." SLIP-44 still shows "TON." Impact on TON Center API responses unknown.                                                         | UNVERIFIED — add P2 check task        |
| 6   | **TRON derivation path** — `m/44'/195'/0'/0/0` confirmed from SLIP-44. Some wallets vary change/address_index usage.                                                                                                  | ✅ Confirmed per SLIP-44              |
| 7   | **0x API commercial terms** — Free tier available. API License Agreement needs review before production revenue-sharing.                                                                                              | → docs/LEGAL_TODO.md                  |
| 8   | **TRON "no USDC" claim** — Brief says Circle ended native USDC on TRON. Date and current status of existing USDC need verification.                                                                                   | UNVERIFIED — verify in P4             |
| 9   | **TON wallet V5R1** — Confirmed: "Most wallet apps use Wallet V5R1... by default."                                                                                                                                    | ✅ Confirmed                          |
| 10  | **Derivation paths confirmed** — TON `m/44'/607'/0'`, TRON `m/44'/195'/0'/0/0`, ETH `m/44'/60'/0'/0/0` all from SLIP-44.                                                                                              | ✅ Confirmed                          |

---

## Decision: Account-index convention in derivation paths (OPEN — needs owner approval)

**Status:** Proposed (2026-11-21). Code has NOT changed; current behaviour is described below.

**What the code does now**

| Chain    | Path                | Account index lives on |
| -------- | ------------------- | ---------------------- |
| TON      | `m/44'/607'/N'`     | hardened account level |
| TRON     | `m/44'/195'/N'/0/0` | hardened account level |
| Ethereum | `m/44'/60'/N'/0/0`  | hardened account level |

So account 0 matches the common single-account path on every chain. Account 1 and beyond take a
different branch from wallets that vary the last (non-hardened) component instead.

**Verified facts**

- BIP-44 defines `m / purpose' / coin_type' / account' / change / address_index`; purpose, coin
  type and account are hardened; change and address_index use public derivation. Accounts are
  numbered from 0. Source: https://github.com/bitcoin/bips/blob/master/bip-0044.mediawiki
  (fetched 2026-11-21).
- SLIP-44 fixes the coin types (607 TON, 195 TRON, 60 ETH). Source:
  https://github.com/satoshilabs/slips/blob/master/slip-0044.md

**Not verified this session** (see UNVERIFIED.md): the exact path each of MetaMask, Ledger Live,
TronLink and Tonkeeper uses for _additional_ accounts, and whether they place the index on the
hardened account level or the non-hardened address_index. Source fetches returned 404/redirects.

**Options**

1. Keep `…/N'/…` (current; matches the common "account" reading of BIP-44 and Ledger-Live-style
   hardened account levels, per the fact above).
2. Use `…/0/…/N` (address_index), matching wallets that derive extra accounts as addresses of
   account 0.
3. Expose a per-chain convention setting at import time and store which one was used.

**Recommendation:** option 1 for v1 **plus** a documented import note explaining that only
account 0 is guaranteed to match other wallets until the conventions are confirmed, and option 3
later if users report import mismatches. Do not change the derivation until the owner approves and
the per-wallet conventions are verified with sources.

**Consequence if we get it wrong:** a user who imports their 24 words into another wallet and
selects "account 2" in our app may see a different address there, and may think funds are lost.
The recovery phrase is the same; only the account branch differs.

---

## Decision: TON account model — BIP-39 default, TON-native import supported

**Status:** Accepted (2026-11-21; owner approved Stage B). The code now supports both account types in the seal
(`accountType: 'bip39-multichain' | 'ton-native-only'`). The default for new wallets remains
`bip39-multichain`. The branding/UX choice is NOT final and needs the owner's approval.

### Verified facts (sources fetched 2026-11-21)

- **TON-native derivation** (`@ton/crypto`, MIT — `mnemonic/mnemonic.js`, mirroring
  `ton-blockchain/ton tonlib/keys/Mnemonic.cpp`):
  `entropy = HMAC-SHA512(words, "")`; valid iff
  `PBKDF2-SHA512(entropy, "TON seed version", 100000/256, 64)[0] === 0`;
  seed = `PBKDF2-SHA512(entropy, "TON default seed", 100000, 64)`; Ed25519 key = seed[0..32].
  It uses the BIP-39 English wordlist but NOT the BIP-39 checksum or seed derivation.
- **BIP-39 derivation** is different: `PBKDF2-SHA512("mnemonic"+passphrase, "mnemonic", 2048)`.
  The same 24 words therefore give unrelated keys under the two schemes.
- **Tonkeeper** (`tonkeeper/tonkeeper-web`, Apache-2.0, public source):
  - validates TON phrases with `@ton/crypto mnemonicValidate`;
  - also accepts BIP-39 phrases and derives TON with `mnemonicToSeed` + SLIP-10
    `pathFor('ton') = "m/44'/607'/0'"` + `keyPairFromSeed` (files: `service/mnemonicService.ts`,
    `chains/derivation.ts`);
  - classifies a phrase that is valid both ways as "two readings compete … the two derive
    different keys" (`service/importWalletKindPreviewService.ts`);
  - previews holdings "across every wallet version".
- **Ledger TON** (`ton-core/ton-ledger-ts` README, MIT):
  path `[44, 607, network, chain, account, 0]` (network 0 mainnet/1 testnet, chain 0 for wc 0 /
  255 for wc -1), and "Ledger Nanoapp works with Wallet v4 for now". Custom paths "could be
  incompatible with other apps".
- **Address depends on wallet version**: our addresses use Wallet **V5R1**, subwallet 0.

### Answers

1. **Our BIP-39 words into Keeper:** Keeper's BIP-39 path is `m/44'/607'/0'`, the same as our
   account 0, so the derived key matches. The address matches only if Keeper's active wallet
   version is **V5R1** with subwallet 0; with V4R2 the address differs (Keeper previews all
   versions, so funds should still be discoverable). Which version Keeper defaults to is
   UNVERIFIED.
2. **Our BIP-39 words into Ledger:** the default Ledger path is different
   (`m/44'/607'/0/0/<account>/0`) and Ledger uses Wallet V4, so the address does **not** match
   without a custom path and a V5-capable app.
3. **Our words into a wallet that only reads TON-native phrases:** usually rejected (they fail
   the TON seed check) rather than imported to a different address. Edge case: a phrase that
   happens to pass both checks is interpreted as TON-native by such wallets, giving a different
   key — our seal therefore stores the account type explicitly and the UI will state which kind
   of phrase is being shown.
4. My Wallet (MyTonWallet) was deliberately NOT inspected (license prohibits deriving from it).
   Its behaviour is UNVERIFIED.

### Options

1. **BIP-39 for all chains with documented import instructions (current).** One phrase, three
   chains; EVM/TRON import matches common wallets; TON account 0 matches Keeper's BIP-39 path
   and our V5R1 address. Importing into Ledger needs a custom path.
2. **TON-native phrase for TON + separate BIP-39 for TRON/EVM.** Matches native TON wallets but
   requires two backups and is easy to confuse.
3. **Support both at creation (implemented):** default BIP-39; offer "I have a TON wallet phrase"
   import that creates a `ton-native-only` account. No EVM/TRON claims for that account.

**Recommendation: option 3.** Default to BIP-39 multichain; offer TON-native import with an
explicit warning that it is TON-only. Document that Ledger users need a custom path and see V4
addresses. **Approved:** BIP-39 remains the default; TON-native import is offered for TON-only accounts.

### Consequences in code

- Seal v5 stores `accountType`; v1–v4 seals migrate to `bip39-multichain`.
- `deriveTonKey(seed, index, accountType)` yields the native Ed25519 key for `ton-native-only`
  (account index must be 0) and the SLIP-10 key otherwise.
- `getPublicInfo()` exposes TON only for native accounts; `signDigest` rejects other chains and
  non-zero indices for them.
- Tests: `account-type.test.ts` (official @ton/crypto vector), `vault.test.ts › B2: migration of
v4 seals`, `session.test.ts`, `vault-manager.test.ts`.

---

## Decision: Passcode policy temporarily relaxed to a 4-digit PIN

**Status:** Accepted (2026-11-22), temporary and explicitly time-boxed to pre-mainnet development.

**What changed**

- `evaluatePasscodeStrength` now accepts exactly `^\d{4}$` in both environments (with and without
  a device secret) and rejects everything else.
- Weak PINs are still rejected: all identical digits (`0000`–`9999`) and consecutive
  ascending/descending runs (`0123`, `1234`, `2345`, `4321`, …).
- Argon2id parameters, unlock backoff/lockout, device-secret wrapping and biometric wrapping are
  unchanged.

**Why**

Early Testnet/UX iteration: a 4-digit PIN is the expected Telegram Mini App pattern and keeps the
onboarding fast while there are no real funds.

**Security consequence (must be reversed before mainnet)**

- A 4-digit PIN has 10,000 combinations. On-device guessing is limited by the persisted backoff,
  but a 4-digit PIN **without** a device secret (Web/Desktop, where SecureStorage is unavailable)
  is brute-forceable offline if the IndexedDB envelope is copied: Argon2id slows each guess but
  cannot make 10,000 candidates infeasible.
- Before mainnet: either restore the stricter policy without a device secret (12+ character
  passphrase) or gate Web/Desktop wallets behind a passphrase, and re-run the Argon2id timing
  measurements. Tracked in `docs/UNVERIFIED.md` #21 and `docs/THREAT_MODEL.md` T11.

**Tests:** `packages/crypto-vault/src/policy.test.ts`; UI tests use `2580` and assert `1234`/`0000`
are rejected.

---

## Decision: Mandatory Create-time backup verification temporarily skipped

**Status:** Accepted (2026-11-22), temporary dev-UX concession.

**What changed**

- The Create Wallet flow is now two steps: Recovery Phrase (reveal + "I've stored the seed
  phrase" acknowledgement) → Set 4-digit PIN. The vault is sealed on the PIN step; the temporary
  mnemonic stays in the module-scoped holder until then and is wiped on back/background/completion.
- The 3-word `VerifyScreen` is no longer part of Create. It remains in use for **Settings → Test
  your backup**, which re-authenticates, reveals the phrase into the holder, asks for three random
  positions, and clears the holder afterward.

**Why**

Faster onboarding iteration while no real funds are at stake; the acknowledgement checkbox still
forces the user to reveal and confirm they stored the phrase.

**Risk / reversal**

- A user can acknowledge the phrase without actually writing it down; there is no proof of backup
  at creation.
- Before mainnet, reconsider restoring mandatory backup verification (or an equivalent proof such
  as re-entering random words) at creation. Tracked in `docs/UNVERIFIED.md` #22.

**Tests:** component and Playwright create flows assert the 2-step flow ("Step 1 of 2" / "Step 2
of 2"), and Settings → Test your backup is covered in both.

---

## Decision: TON provider API keys are server-side only

**Status:** Accepted (2026-11-22).

- `services/api/src/config.ts` reads `TON_DATA_PROVIDER` (`toncenter` | `tonapi`),
  `TON_NETWORK` (`testnet` default | `mainnet`), `TONCENTER_TESTNET_API_KEY` and
  `TONCENTER_API_KEY` (sent as `X-API-Key` for the matching network), and `TONAPI_API_KEY`
  (sent as `Authorization: Bearer …`). Empty/whitespace values count as "not configured" and the
  public endpoints are used with lower rate limits. Testnet uses
  `https://testnet.toncenter.com`; mainnet is gated behind an explicit `TON_NETWORK=mainnet` and
  the owner's approval.
- Errors are generic (`INVALID_SERVER_ENV`) and never echo a key; the key is only ever placed in
  the outbound provider header, never in a URL or log.
- Local values go in `services/api/.env.local` (gitignored); deployed values go in the Vercel
  project's Environment Variables for the API service.
- The Mini App must call our API, not a key-bearing provider endpoint. **No key may appear in
  `apps/miniapp`, in any `VITE_*` variable, in `docs/`, in tests or in chat.** Public provider
  endpoints without a key are acceptable for early development.

Variable names and local usage are documented in `services/api/README.md`; no `.env.example` is committed (`.gitignore` blocks `.env*`). Tests: `services/api/src/config.test.ts`.

**Not done yet:** the API service is not deployed as a serverless function and there is no proxy
route that consumes these keys; that lands with the P2 TON read path.

---

## Decision: one canonical testnet address per wallet (fix for the live address mismatch)

**Root cause (found in Telegram testing):** Home displayed `info.ton.addressTestnetNonBounceable`
(a V5R1 StateInit built with `networkGlobalId = -3`, address `0QC5Zf…`) but queried the API with
`info.ton.addressRaw`, which is the **mainnet** StateInit hash (`networkGlobalId = -239`). The two
addresses are different accounts (`0:b965…` vs `0:2200…`), so the portfolio belonged to a wallet
the UI never showed.

**Fix:** in testnet mode the Home screen now uses the **0Q user-friendly testnet address as the
single canonical value** for the hero pill, copy button, Receive sheet and QR code, and for
`/api/ton/portfolio` and `/api/ton/activity`. The API validates and normalizes it back to the same
testnet raw hash before calling providers. A component/E2E test asserts the queried address string
and decoded 256-bit hash equal the displayed address.

**V5R1 convention (must match P2b signing/deployment):**
`TON_NETWORK_GLOBAL_ID = { testnet: -3, mainnet: -239 }`, exported from `@onezerowallet/chain-ton`.
The wallet id (and therefore the StateInit hash/address) XORs this id, so a wallet's testnet and
mainnet addresses are different accounts even with the same public key. Signing/deploying must use
the same network id as the address that was derived and displayed.

**Bounced refunds:** messages with TON Center `bounced: true`, an outbound body opcode
`0xffffffff`, or TonAPI `bounced` are marked `isBounce` on `TonActivityItem` and shown with a
**Bounced** badge / "Bounced refund" status instead of looking like a user send. They remain in the
list (they are real chain events) but are clearly labelled.

**Hero formatting:** the hero secondary pill truncates to 4 decimals (`formatDecimalShort`), while
asset rows and the transaction detail keep full BigInt precision.

---

## Decision: self-hosted fonts and CSS-variable theming (P2c)

**Fonts.** Plus Jakarta Sans and JetBrains Mono ship as `@fontsource-variable/*` packages
(OFL-1.1) and are imported from `main.tsx`. Vite bundles the `.woff2` files into `dist/assets`.
`build.assetsInlineLimit` is `0` so no font is emitted as a `data:` URI: the production CSP keeps
`font-src 'self'` and the app makes zero requests to Google Fonts or any CDN. An E2E test asserts
all network requests share the app origin and that `woff2` responses are same-origin.

**Theme.** Every colour is a semantic custom property on `:root` (Mint Light, the default) and
`[data-theme='dark']` (Forest & Citron). `PreferencesProvider` sets `data-theme` on `<html>`,
persists the choice in `localStorage` under `ozw.theme`, and mirrors the palette into the Telegram
chrome (`setBackgroundColor` and, in light mode, `setHeaderColor`). No component hardcodes a hex
value. `tabular-nums` is applied to every monetary surface so live balances and masking never
jitter.

**Navigation.** Settings remains a bottom-nav tab, not a modal, but secret-touching sub-flows
(reveal phrase, test backup) stay in the App-level state machine so backgrounding can still wipe
the phrase holder and return to safety. The wallet shell owns only public chain data and routing.

**Shells.** Trade, Earn, Market, Assistant and the purchase rows on Deposit are labelled UI
shells: they render the designed layout with disabled or toast-only CTAs and never build, sign or
broadcast a payload. Live actions remain Deposit (address/QR), Send (P2b), Coin Detail and
Transaction Detail.

---

## Decision: inline branded coin icons with tree-shaken static imports (P2d)

**Library.** `react-web3-icons` (v5.1.0, MIT, `sideEffects: false`, no dependencies) provides the
branded TON/USDT/TRX/ETH marks. `ui/coin-icons.tsx` imports exactly four named components and
nothing else; with Vite/Rollup tree-shaking the production bundle grew by **+3.94 kB raw**
(+1.86 kB gzip), so the whole icon catalogue stays out of the app. The package is added as a
production dependency and recorded in `THIRD_PARTY_LICENSES.md`; MIT was already allow-listed.

**Rendering.** Icons are inline SVG inside a circular wrapper (40×40 across rows and selectors,
56×56 on Coin Detail). No `<img>`, no icon font and no remote CDN is involved, so the strict
production CSP is unchanged.

**Dynamic jettons.** Symbols outside the known map render a two-letter monogram on a
deterministic tinted background selected from semantic tokens (hash of the symbol). The app never
fetches a third-party jetton logo URL, which avoids a phishing/tracking surface and keeps
`connect-src`/`img-src` tight.

---

## Decision: Telegram fullscreen with a browser fallback and combined safe areas (P2e)

**Detection.** The control is shown only when `requestFullscreen` **and** `exitFullscreen` exist
and `isVersionAtLeast('8.0')` is not false. Outside Telegram it falls back to the standard
Fullscreen API, but only when `document.fullscreenEnabled` is true and both
`documentElement.requestFullscreen` and `document.exitFullscreen` exist. Otherwise the button is
not rendered at all (no dead control).

**State.** `isFullscreen` starts from `tg.isFullscreen` (or `document.fullscreenElement`) and
follows the `fullscreenChanged` event. Toggle calls are wrapped in `try/catch`, and rejected
promises are caught; `fullscreenFailed` and any thrown/rejected error surface the app-owned toast
`"Fullscreen isn't available on this device"`. Every listener is removed with `offEvent` on
unmount.

**Safe areas.** `safeAreaInset` and `contentSafeAreaInset` are read on mount and on
`safeAreaChanged` / `contentSafeAreaChanged`. Their top/bottom values are summed into
`--app-safe-top` = `max(env(safe-area-inset-top), safe + content)px` (and the bottom equivalent)
on `<html>`; `PhoneFrame` consumes `--app-safe-top`, so fullscreen shifts the Wallet top bar below
the device notch and Telegram's floating Close/menu controls. Vars are reset on unmount so they
cannot leak across sessions/screens.

**Layout.** The utility cluster is now privacy eye, fullscreen, theme, QR with `6px` gaps. The
left wallet pill is `flex-1 min-w-0` with a truncating label, keeping the bar single-line down to
360px.

---

## Decision: Parse the documented emulation response shapes, and render the review in user units (P2f)

**Emulation parsing.** The first real TON Testnet V5R1 send returned
`{ ok: false, estimatedFeeRaw: "0", warnings: ["Emulation returned no transactions"] }` while the
upstream call succeeded. The parser assumed `transactions` was an array of objects with string
fees and `account_state_before/after` balances. The actual TON Center
`/api/emulate/v1/emulateTrace` response (verified against `toncenter/ton-index-worker`
`ton-emulate-go/models/response.go` + `models.go`, 2026-11-25) is:

- `transactions`: `Record<base64 tx hash, Tx>` — the hash is the map key, not a field.
- `account_states`: `Record<base64 state hash, { balance: number, account_status }>`; a
  transaction's before/after balances are resolved via `account_state_hash_before/after`.
- `total_fees` is a **JSON number**, not a string.
- `description.aborted` / `description.destroyed` are top-level in `TransactionDescr`;
  `compute_ph.exit_code` and `action.result_code` live under `description`.
- `trace` is `{ tx_hash, in_msg_hash, children }` referencing the transaction map.

TonAPI `/v2/wallet/emulate` (checked against `testnet.tonapi.io/v2/openapi.json`) returns
`MessageConsequences` `{ trace: { transaction, children }, event, risk }` — not `{ result: … }`.
Its fee/exit fields are `total_fees`, `compute_phase.exit_code`, `action_phase.result_code`, and
it exposes only `end_balance`, so the wallet delta is derived as `in − out − total_fees`
(exact per account and also used as the TON Center fallback when state hashes are unresolved).

Both shapes are normalized into one transaction list; `transactions` as an array is still
accepted defensively. The wallet balance delta is scoped to the trace root's account (so a
destination's credit or a jetton wallet's balance never appears as the user's change); fees are
summed across the trace. A genuinely empty/unparseable 200 response still fails closed
(`ok: false`) and logs only the top-level response keys — never the BoC, addresses, hashes or
message bodies — so schema drift is visible in Vercel logs without leaking a transfer.

**Review formatting.** The review renders the decoded signed BoC, so it showed raw nano units
(`1949999999 TON (raw)`) and a raw `0:…` recipient. It now formats the amount with the asset's
decimals (`formatDecimal`, exact BigInt math), renders the recipient in testnet user-friendly
form (`Address.toString({ testOnly: true, bounceable })` via `toTestnetDisplayAddress`), and
shows the emulated fee as `~0.0042 TON`. Symbol/decimals are frozen into the review step so a
later asset change cannot alter what the confirmation screen displays.

---

## Decision: An `uninit` credit is not an abort (P2g)

A valid non-bounceable (`0Q…`) transfer to a never-initialized recipient credits the account,
skips the compute phase and marks that child transaction `aborted: true`. Treating any
`aborted` in the trace as fatal blocked every such send. The emulation mapping now classifies
per transaction:

- **Harmless** (child only): `aborted` with a skipped compute phase whose reason is `no_state`
  (TON Center) / `cskip_no_state` (TonAPI), no bounce phase, and zero/absent
  `compute_ph.exit_code` and `action.result_code`. Some providers omit `compute_ph` entirely for
  this credit; that is accepted only when the transaction's status is `uninit`/`nonexist` and
  there is no action phase.
- **Fatal** everywhere else: the root (sender) transaction aborted; any non-zero exit or action
  result code on any transaction; a bounce phase (`bounce.type === "ok"` / `bounce_phase`
  `TrPhaseBounceOk`, or its nofunds/negfunds variants); action result code 37 keeps predicting a
  bounce.

Bounce phases are now read from `description.bounce.type` (TON Center) and `bounce_phase`
(TonAPI) in addition to the existing result-code 37 heuristic, so a bounceable transfer to an
`uninit` account surfaces `willBounce` and fails closed instead of being silently credited.

---

## Decision: One address representation across review and history (P2h)

Pending items are built from the decoded signed BoC, so their counterparty is the raw `0:…`
address. The Transaction / Pending Detail screen now runs it through the same
`toTestnetDisplayAddress(raw, bounceable)` helper as Send Review, displaying `kQ…` (or the input
unchanged if it cannot be parsed). The first-6/last-6 emphasis and the copy button are preserved;
the button copies the displayed friendly form, so what is copied matches what is seen. The detail
content column gains `pt-3` below the sticky header so the timestamp line is not clipped on
mobile, normal or fullscreen.

---

## Decision: STON.fi swap architecture — server quotes, offline client payloads, config-gated testnet (P3a)

**Quote source.** STON.fi's official docs (fetched 2026-11-25) state that `api.ston.fi` serves
**mainnet data only**, that DEX v2 removed expected-output getters, and that testnet swaps are
built against configured contracts without a documented quote/simulation API. The proxy therefore
quotes on mainnet via `POST /v1/swap/simulate` (snake_case query parameters, verified live), and on
testnet only when `STON_TESTNET_API_BASE_URL` is configured by the operator; without it both swap
endpoints return `swap_unavailable` and the Trade UI disables the CTA. No testnet router address is
hardcoded or guessed — the documented testnet contracts (router `kQALh-…`, pTON `kQACS3…`) are only
used as well-formed address fixtures in tests.

**Fees.** `referralValue: 35` (basis points) is always encoded by the payload builder after
`assertReferralFeeBps`, which rejects anything outside `[0, 100]` and therefore any pips-style
value. `STON_REFERRAL_ADDRESS` is optional; when it is unset the router stores no referral address,
the simulate call omits both referral parameters, and the quote reports `feeBps: 0` — the UI never
claims a fee that is not collected. The referral address stays server-config only.

**Payload building.** The Mini App builds the internal message offline with
`@onezerowallet/swap-ton` (router `createSwapBody` + pTON `createTonTransferBody` / TEP-74
transfer) from addresses the quote resolved. All wallet addresses the provider returns are
normalised and validated; the builder fails closed on unsupported DEX versions, mismatched asset
direction, missing jetton wallets, and non-positive amounts. `packages/chain-ton` signs the
resulting internal message through the existing V5R1 closure (`buildSwapTransfer`), and the review
decodes the _actual_ body (`decodeSwapPayload`) rather than showing form state.

**Routers.** The quote must report DEX major version 2; an optional `STON_ALLOWED_ROUTERS`
allowlist (reviewed config) rejects any other router. Tokens are never fetched from remote logos:
swap assets carry metadata from the quote API and the UI renders the existing inline icon set.

---

## Decision: Tonstakers liquid staking — reviewed protocol constants, no SDK dependency, fail-closed testnet (P3b)

**Protocol and pools.** Tonstakers is the reviewed liquid-staking provider for v1. The pool
addresses (`EQCkWxfy…` mainnet, `kQANFsYy…` testnet) and the message opcodes come from the MIT
`tonstakers/tonstakers-sdk` constants file and `ton-blockchain/liquid-staking-contract`
(`contracts/op-codes.func`), and were re-checked against live TonAPI on 2026-11-26
(`GET /v2/staking/pool/<pool>` → implementation "Tonstakers", `verified: true`, tsTON master
`0:bdf3fa…`). `@onezerowallet/staking-ton` refuses any destination that is not one of those two
pools, so a provider or config error cannot redirect a deposit.

**Why not the Tonstakers SDK.** `tonstakers-sdk` is MIT and documented, but it drives a
TonConnect connector and pins `@ton/ton` 15; this wallet signs through its own V5R1 closure. The
package therefore re-implements only the documented cell layouts (clean-room): stake is
`op:32 0x47d54391, query_id:64 = 1, partner_code:64` sent to the pool with `amount + 1 TON`
attached (the pool derives the deposit from the message value and refunds unused gas); unstake is
the tsTON burn `op:32 0x595f07bc, query_id:64 = 0, amount, owner, maybe_ref{wait_till_round_end,
fill_or_kill}` sent to the user's own tsTON jetton wallet with `1.05 TON` attached. Modes map to
Standard `(false,false)`, Instant `(false,true)`, Best rate `(true,false)`. `partner_code` is 0
because the wallet has no Tonstakers partner agreement.

**Fees and reserves.** `StakingFeePolicy = none`; the review screen shows `Wallet fee 0%`. The
1 TON deposit gas and 1.05 TON unstake gas are protocol reserves, not fees, and are shown as
separate rows. The client enforces the 1 TON minimum in both the UI and the builder, and derives
Max from the 1.1 TON reserve on a stake; an unstake requires at least 1.05 TON in the wallet for
gas. Review decodes the exact body being signed, and for a stake recovers the amount as
`value − 1 TON`, rejecting anything below 1 TON.

**Metrics and network switch.** TonAPI is the only documented source used
(`/v2/staking/pool`, `/v2/jettons/<tsTON>`, `/v2/accounts/<pool>` for instant liquidity), always
through the same-origin proxy, never from the Mini App. No testnet metrics API is documented for
the pool, so `network=testnet` returns `staking_unavailable` without calling upstream rather than
inventing numbers; mainnet stays behind `TON_NETWORK=mainnet` (owner sign-off still required to
enable). The service fails closed on a non-Tonstakers implementation, an unverified pool, a jetton
whose address does not match the pool's `liquid_jetton_master`, zero supply, or an upstream error.
TonAPI serializes `total_amount` as a JSON number, which is imprecise above 2^53, so TVL and the
exchange rate are display-only and approximate; no message is ever built from them.

**Activity list polish.** Date-group pills are computed on local calendar days (`Today`,
`Yesterday`, then `November 23`), and the per-row `HH:MM` moved from the counterparty line to a
right-aligned line directly under the amount. Comments and Failed/Pending status moved to a
third left line, so a comment can no longer clip the time and the address keeps its width.

---

## Decision: Rebrand to InfraBitWallet, reset storage prefixes, and re-detect fullscreen (2026-11-26)

**Brand.** Every user-facing string (page title, `app.name`, monograms, docs, tests) now reads
**InfraBitWallet**, with the `IB` monogram replacing the old `10`/`OZ` mark. The `@onezerowallet/*`
workspace package names are intentionally unchanged: they are an internal namespace, not UI, and
renaming them would touch every import and lockfile entry without user-visible benefit.

**Storage prefixes.** While still on Testnet we renamed the device-local identifiers so Mainnet
starts clean:

- `localStorage`: `ozw.theme` / `ozw.privacy` / `ozw.autoLockMs` → `infrabit.theme` /
  `infrabit.privacy` / `infrabit.autoLockMs`. On first read the old value is copied to the new key
  and the old key removed, so preferences carry over.
- IndexedDB: `onezerowallet` → `infrabitwallet` (the sealed vault envelope). Existing Testnet vault
  databases are **not** auto-copied; those wallets must be re-imported from their recovery phrase.
  This is deliberate: it is Testnet-only data and the rename guarantees no legacy prefix survives
  into Mainnet.
- The HKDF domain separator `onezerowallet-vault-combined` is intentionally **unchanged**. It is
  not user-visible, and altering it would change the wrapping key and invalidate device-secret
  unlocks of existing vaults. New vaults use the same separator.

**Fullscreen toggle.** The control could disappear for two timing reasons: `TelegramProvider`
sampled `window.Telegram.WebApp` exactly once at mount (mobile clients sometimes inject it a few
frames later), and support required an advisory `isVersionAtLeast('8.0')` result in addition to
the methods. Now:

- `TelegramProvider` samples immediately and retries every 100 ms for up to 5 s, and again on
  `visibilitychange`/`focus`.
- `telegramFullscreenSupported` trusts object existence (`requestFullscreen` + `exitFullscreen`
  are only defined on Bot API 8.0+ clients); the version string is no longer a gate.
- `FullscreenProvider` polls for late-attached methods (200 ms, up to 5 s) and keeps the plain
  browser Fullscreen API fallback. The toggle remains hidden only when neither path exists.
- The top-bar button keeps `--app-safe-top` padding and surface/ink tokens in both themes, gains a
  `fullscreen-toggle` test id, and Settings → Preferences now exposes the same action as a row.

---

## Decision: multi-wallet as one wallet set of independent seals; tab-separated phrase copy (P4)

**Storage layout.** A wallet is one existing v5 envelope (`VaultSeal`) plus non-secret metadata
(`id`, `label`, `accountType`, `createdAt`). All of them live in a single `vault_wallets` record
`{ version, activeId, wallets[] }`, validated with zod before any crypto runs. IndexedDB still
holds **ciphertext only** — no plaintext phrase, seed, key or vault key. A pre-existing
single-wallet `vault_seal` is wrapped into slot 1 unchanged (same salt, same wrapped key) and the
legacy key is deleted, so existing vaults unlock with the same passcode and no re-encryption.

**Why not one master seal holding every phrase.** A bundled payload would either change the seal
format (v6) and its AAD, or hold several seeds under one vault key. Reusing one envelope per
wallet keeps the audited unseal path, per-wallet salts and the existing tamper/auth checks
untouched. The cost is one Argon2id derivation per wallet at unlock (default: one per wallet) —
accepted for ≤10 wallets, documented here, and switch-free afterwards because every wallet is
opened by the same passcode at unlock time. This is why switching does not prompt for a PIN.

**Passcode invariant.** Every wallet is sealed under the same passcode; changing it re-seals all
envelopes. Adding a wallet verifies the current PIN against the active envelope and seals the new
one with it. Removing a wallet requires retyping **that wallet's** recovery phrase; the comparison
happens inside the session closure (`walletMatchesPhrase`), never in React. The last wallet cannot
be removed (use Wipe).

**Biometrics.** One biometric token wraps every envelope (same HKDF token key, per-envelope IV),
so biometric unlock opens the whole set. Adding or removing a wallet drops all wraps because the
vault deliberately never stores the token; the UI turns biometrics off and asks the user to
re-enable them.

**Phrase copy exception.** DESIGN.md previously forbade copying the phrase. The owner asked for
an explicit button: it copies `words.join('\t')` only after the user reveals the phrase, shows
`Copied`, clears the clipboard after 60 seconds when the browser permits a programmatic write, and
falls back to `execCommand('copy')` in webviews without the async Clipboard API. The phrase stays
in the module holder (never React state) and no copy ever happens automatically.

---

## Decision: WebView bridge fallback for fullscreen on mobile Telegram (2026-11-27)

**Why the toggle was missing on mobile.** Fullscreen had two detection paths, and on iOS/Android
Telegram both failed: the high-level `requestFullscreen` / `exitFullscreen` methods only exist on
clients implementing Bot API 8.0, and mobile WebViews (WKWebView/Android WebView) do not implement
the standard Fullscreen API (`document.fullscreenEnabled === false`, no
`Element.requestFullscreen` on iPhone). Telegram Web on desktop reported support only because the
desktop browser provides the standard API, which is why the control looked "web-only".

**Fix.** Inside Telegram the mobile clients always expose `window.TelegramWebviewProxy.postEvent`,
the same bridge `telegram-web-app.js` uses. When the high-level methods are absent and the client
advertises Bot API 8.0+ (`isVersionAtLeast('8.0')`), the control now posts
`web_app_request_fullscreen` / `web_app_exit_fullscreen` through that bridge. The request is
optimistic: the button flips immediately, and if no `fullscreenChanged` event arrives within 1.5 s
the state reverts and the existing "Fullscreen isn't available on this device" toast explains it.
Clients older than 8.0 keep the control hidden because they ignore the event.

We still do **not** load `https://telegram.org/js/telegram-web-app.js`: it is a third-party script
and `script-src 'self'` forbids it (CLAUDE.md §4). Mobile clients inject their own SDK; Telegram
Web uses the browser API fallback. No CSP change was needed — `postEvent` is a JS bridge call, not
a network request, so `connect-src 'self'` still holds.

---

## Decision: iOS native fullscreen events and two-part safe-area clearance (2026-11-27)

**Why the optimistic timer still fired on device.** The WebView bridge answers through
`window.Telegram.WebView.receiveEvent(name, data)` with snake_case names
(`fullscreen_changed`, `fullscreen_failed`, `safe_area_changed`, `content_safe_area_changed`),
not only through `WebApp.onEvent` camelCase. On iOS the high-level methods are missing, so the
bridge path was used, but nothing consumed `receiveEvent`: the 1.5 s optimistic timer expired and
showed "Fullscreen isn't available on this device" even though the transition succeeded. The
provider now wraps `Telegram.WebView.receiveEvent` (preserving any existing handler, tolerating a
read-only `window.Telegram`) and treats `fullscreen_changed` as authoritative evidence.

**Two-part top clearance.** The status-bar notch (`safeAreaInset`) and Telegram's floating
fullscreen controls (`contentSafeAreaInset`, the `X InfraBitWallet` / `v` band) are separate
insets. Only the first was applied, so the header sat under the floating controls. The shell now
pads with `--tg-safe-area-inset-top + --tg-content-safe-area-inset-top`, sticky headers pin below
the same band, and the provider requests fresh values via `web_app_request_safe_area` /
`web_app_request_content_safe_area` on mount and on every fullscreen change. While fullscreen is on
and the client has not reported a content inset yet, a 48 px fallback keeps the header clear; in
normal sheet mode the content inset is reset to 0 so there is no extra gap.

Event data is untrusted: every value is number-coerced, unknown event names are ignored, and the
injected handler never throws into Telegram's engine.

---

## Decision: one early-boot native event dispatcher across all Telegram receive surfaces (2026-11-27)

**Why the iOS fix still failed on hardware.** Telegram for iOS delivers native method responses
through `window.TelegramGameProxy.receiveEvent(eventType, eventData)`, not
`window.Telegram.WebView.receiveEvent`. Last iteration hooked only the WebView surface, so on a
real iPhone (or macOS WKWebView) a successful `web_app_request_fullscreen` still ended with the
1.5 s optimistic timeout, a false "Fullscreen isn't available on this device", the icon flipping
back and the content inset resetting to 0.

**One dispatcher, installed before React.** `telegram/native-events.ts` is imported and executed
as the first statement of `main.tsx` (no inline `<script>`, so `script-src 'self'` holds). It wraps
every official surface with a single dispatcher:

1. `window.TelegramGameProxy.receiveEvent` (initialized when absent) — primary iOS/macOS receiver.
2. `window.TelegramGameProxy_receiveEvent` — legacy fallback.
3. `window.Telegram.WebView.receiveEvent` — Android/Desktop (never creates `window.Telegram`).
4. `window.addEventListener('message')` for `{ eventType, eventData }` iframe messages (Telegram Web).

Wrapping preserves any handler already present, marks its wrapper so a function shared between
surfaces is not wrapped twice, and tolerates frozen/read-only globals by skipping that surface.
Payloads are accepted as objects or JSON strings and parsed defensively; only the four documented
event names are dispatched.

**Before-subscribe buffer.** Native events can arrive before React mounts `FullscreenProvider`, so
unsubscribed events are queued (max 32) and flushed on subscribe. The flush runs in a microtask and
delivers to whoever is subscribed at that point — React StrictMode mounts/unmounts/remounts effects,
and keying on the original handler identity dropped the queue in dev.

**Consumption.** `FullscreenProvider` no longer installs its own receiver; it subscribes. A
`fullscreen_changed` event cancels the optimistic timer and immediately re-requests
`web_app_request_safe_area` / `web_app_request_content_safe_area` when entering fullscreen, so the
exact iOS insets replace the 48 px content fallback.

---

## Decision: lock vertical swipes and sync native chrome through both Telegram paths (2026-11-27)

**Swipe-to-close.** A downward flick could collapse the Mini App mid-flow. Telegram exposes
`WebApp.disableVerticalSwipes()` (Bot API 7.7+) on some clients only, so `lockVerticalSwipes()`
also posts the raw bridge event `web_app_setup_swipe_behavior` with
`{ allow_vertical_swipe: false }`. It runs once when the WebApp is ready (app-wide, before
onboarding) and is re-asserted on every `fullscreen_changed` — iOS re-enables the gesture around
fullscreen transitions. `html`, `body` and the phone frame also set `overscroll-behavior-y: none`
so WKWebView rubber-banding cannot be mistaken for Telegram's edge gesture.

**Native bar colours.** Header/background colours are applied through `WebApp.setHeaderColor` /
`setBackgroundColor` where present AND the bridge events `web_app_set_header_color` /
`web_app_set_background_color` (iOS only reacts to the events). Both use the DESIGN.md canvas
tokens verbatim: `#DFF2E6` (Mint Light) and `#0A0F0D` (Forest Dark). Dark previously passed
Telegram's `bg_color` alias for the header; the explicit hex is required so the native
`X InfraBitWallet` / `v` bar matches our own surface exactly.

**Why bridge helpers moved.** `telegramWebviewProxy()` now lives in `native-events.ts` (which has
no imports) so `bridge.ts` can use it without an import cycle
(`TelegramProvider → bridge → fullscreen → TelegramProvider`).

---

## Decision: server-driven network config and TON-only v1 surfaces (2026-11-27)

**One source of truth.** The static bundle cannot know whether a deployment is mainnet or testnet.
`GET /api/ton/config` now returns `{ network, swapEnabled, stakingEnabled, swapFeeBps,
referralConfigured }` from the same env the data handlers enforce, and the Mini App fetches it on
startup. The response contains no address, key or provider URL — only the boolean that revenue is
configured. Any failure (offline, 5xx, malformed body) falls back to **testnet with swaps and
staking disabled**, so a network hiccup can never make the app build a mainnet transaction from a
guess. Existing E2E suites mock this endpoint explicitly.

**Address forms follow the server.** Queries, receive/QR, Send source, Swap user and Staking owner
use `addressNonBounceable` (UQ) on mainnet and `addressTestnetNonBounceable` (0Q) on testnet;
explorer links use `tonviewer.com` vs `testnet.tonviewer.com`; Send validates against the active
network (testnet rejects UQ/EQ, mainnet rejects 0Q/kQ). The TESTNET pill and "TON Testnet" label
render only on testnet.

**Fee policy is explicit.** `swapFeeBps` is 35 only when `TON_NETWORK=mainnet` AND
`STON_REFERRAL_ADDRESS` parses as a TON address; a typo yields 0, and a one-time startup warning
states that revenue is disabled. `referralConfigured` exposes only the boolean.

**Non-TON chains are hidden, not mocked.** Deposit shows the TON address and QR only; the TRON/EVM
receive tabs and their QR codes were removed because an address for a chain the app cannot spend
from is a fund-loss trap. Static TRON/ETH rows were removed from Home and the pending-activity
placeholders no longer appear. v1 reads as a focused TON wallet; EVM/TRON land with their
adapters (and their own fee review).

---

## Decision: Option C API protection — env-gated initData HMAC plus per-caller rate limits (2026-11-27)

**Authentication.** `REQUIRE_TELEGRAM_AUTH` (default `false`) turns on Telegram `initData`
verification for every provider-backed route. With it set to `true`, config loading fails closed
unless `TELEGRAM_BOT_TOKEN` is present. Verification follows the official spec
(`secret = HMAC_SHA256("WebAppData", bot_token)`, sorted `data_check_string`, constant-time
compare, `auth_date` ≤ 24 h and ≤ 5 min future skew) in `services/api/src/telegram/auth.ts`; the
token is never logged, returned, or included in errors. `/api/ton/config` stays public so the
unauthenticated app can still render a clean state outside Telegram, and a `false` flag makes
testnet/preview/E2E bypass auth cleanly. The Mini App attaches `X-Telegram-Init-Data` whenever
`window.Telegram.WebApp.initData` is non-empty and CSP stays `connect-src 'self'`.

**Rate limiting.** Fixed-window limits live in a zero-dependency store behind a small interface:
reads (config, portfolio, activity, wallet-state, staking/info) 60/min; heavy routes (emulate,
broadcast, swap/quote) 20/min; keyed by verified `user.id` when authenticated, else the first
`x-forwarded-for` hop. Exceeding returns `429 { error: 'rate_limited' }` with `Retry-After`.
The default store is in-memory per serverless instance — a burst/cost guard, not a global quota;
swapping in Upstash Redis later only means implementing `RateLimitStore`.

## Decision: 6-digit PIN and mandatory 3-word backup verification (2026-11-27)

**PIN.** New vaults and passcode changes require exactly six digits (weak patterns rejected).
Unlocking never applies the policy, so any existing 4-digit dev vault still opens and can rotate
its PIN in Settings. Argon2id parameters and the persisted exponential backoff are unchanged; the
web/desktop offline-brute-force caveat shrinks from 10,000 to 1,000,000 candidates per envelope
but still relies on Argon2id + the device secret (T11 remains partially open).

**Backup.** The honor-system checkbox is gone. Create (onboarding and My Wallets → Create) now
ends with a mandatory quiz: three distinct random positions from the freshly generated phrase must
be typed exactly before the vault is sealed. The phrase stays in the module `secretHolder` (never
React state, never persisted); the creation flow keeps it only until the passcode step, while the
Settings "Test your backup" path clears it immediately on success.

## Decision: self-hosted Terms of Use and Privacy Policy (2026-11-27)

The app ships plain, self-hosted legal sheets linked from onboarding and Settings → About & legal.
No external URLs are used (CSP `'self'`), and the text states: non-custodial key handling,
permanent loss on a lost recovery phrase, third-party DeFi (STON.fi/Tonstakers) smart-contract
risk, the transparent 0.35% swap fee, and that zero ad/tracker SDKs are bundled. They are product
disclosure copy, not legal advice — counsel review remains in LEGAL_TODO.

## Decision: read initData from the launch URL hash (2026-11-29)

We do not load `telegram-web-app.js` (CSP `script-src 'self'`, no third-party scripts), so
`window.Telegram.WebApp.initData` is undefined in real clients (Web, iOS, Android, Desktop) and
every protected `/api/ton/*` call failed with `401`. Telegram still delivers the signed payload at
launch as `#tgWebAppData=...`; `URLSearchParams.get()` decodes that outer layer exactly once,
yielding the raw percent-encoded initData the server's HMAC check expects — a second
`decodeURIComponent()` would corrupt `%7B`/`%26` and fail verification.

The value is captured as the first statement of `main.tsx` and kept in memory plus
`sessionStorage`, so client-side navigation or a reload that clears the hash within the same
Telegram session still authenticates. Resolution order is injected WebApp value → captured value →
live URL read; the client never fabricates initData, and the server remains the sole verifier.

## Decision: verify initData with the raw secret-key digest (2026-11-29)

Production rejected valid Telegram Web payloads with `401 unauthorized`. The verifier derived
`secret_key = HMAC_SHA256(key="WebAppData", message=bot_token)` correctly but then used its HEX
TEXT as the key for the payload HMAC. Node encodes that string as 64 ASCII bytes, so the MAC was
computed over a different key than Telegram's. The tests signed with the same helper, which is
why CI stayed green while every real client failed.

The verifier now keys with the raw 32-byte digest, the tests use an independent implementation of
the published spec, and a regression test asserts the legacy hex-key derivation is rejected.
Rejections log exactly one line with the route path and a reason code (`missing_header`,
`missing_hash`, `bad_auth_date`, `expired`, `future_skew`, `hash_mismatch`); the initData header,
user payload and bot token are never logged. `TELEGRAM_BOT_TOKEN` is trimmed and one pair of
surrounding quotes is stripped with a value-free warning, since a quoted token silently changes
the HMAC key.

## Decision: curated swap assets and fast no-route answers (2026-11-29)

`GET /v1/assets` returned a ~3.9 MB list that the Mini App dumped into two native `<select>`
controls, freezing Trade. The service now queries `POST /v1/assets/query` with an essential-tag
condition and a hard limit of 50, filters community/blacklisted/deprecated listings server-side,
pins native TON and canonical mainnet USDT first (matched by address because STON.fi labels them
GRAM and USD₮), appends the user's own jettons, and caches the result for 5 minutes. The response
is capped at 50 compact records (< 30 kB, asserted in tests); if the query endpoint changes shape
the service falls back to filtering the full list.

Quote failures are now classified: a 400/404/422 from `POST /v1/swap/simulate` means no pool or
route and returns `404 { error: "no_route" }` immediately instead of waiting out the 8 s timeout
and reporting `503 swap_unavailable`. Each failure logs one line with `stage`, `status`, `ms` and
`code` — never addresses or initData. The UI defaults "You Buy" to canonical USDT by address
(never the sell side), debounces input 350 ms and aborts superseded quotes.

## Decision: pricing, trust and formatting sources (2026-11-29)

Live STON.fi `/v1/assets/query` nests symbol/name/decimals/image under `meta` and prices under
`dex_price_usd`; the parser reads `meta` first (flat fallback for `/v1/assets`) and orders the
list by `popularity_index`. Jetton USD values come from that cached list, with a cached
`GET /v1/assets/{address}` lookup for held jettons outside it — no extra API keys and no CSP
change. Any non-native jetton using the native symbol (GRAM/TON) is flagged `isScam`, so spoofed
tokens cannot impersonate Gram.

Home renders amounts with exactly three decimals and `<0.001` for non-zero dust; Coin Detail and
transaction detail keep the full on-chain precision.

`.ton` names resolve server-side through TonAPI (`/v2/dns/{name}/resolve`) with a TON Center
(`/api/v2/dnsResolve`) fallback, authenticated and uncached; only wallet records resolve.

**V4R2 import is deferred from this pass.** Supporting it correctly requires a wallet-version
field persisted in the sealed wallet record, threaded through the session/public-info API, the
import UI with address preview, and every transfer builder. Shipping it half-wired would let a
V4R2 user see a V5R1 address or sign with the wrong contract, so the chain-layer prototype was
reverted and the work is tracked as its own change.

## Decision: multichain foundation and navigation (PR 3, 2026-11-30)

**Status:** Accepted

- **Navigation (Option 1):** the floating 2-tab bottom bar (Wallet / Settings) is removed.
  Settings is a `36px` gear in the Home header (`aria-label="Settings"`); the Settings screen has
  a `< Back` pill. The middle action dock is unchanged, and Home/Activity use
  `calc(env(safe-area-inset-bottom) + 16px)` so the list owns the freed bottom viewport. Rationale:
  a two-item dock spends 64px of vertical space on a single destination; the header keeps Settings
  one tap away without the persistent chrome.
- **Chain contracts live in `packages/core`:** `ChainId`, `ChainFamily`, `ChainCapabilities`,
  `ChainMetadata`, `ChainAsset`, `ChainActivityItem`, `ChainAdapter`, `ChainRegistry`. Chain
  packages implement the adapter; UI/API look chains up through the registry. TON is the only
  enabled adapter (`ui/chains.ts`) until PR 4.
- **Signing stays delegated:** `ChainSigner.signDigest` is the only signing surface. The TON
  adapter wraps the existing builders and re-decodes the signed BoC for its local hash; it does not
  reimplement signing, swaps or staking.
- **Derivation paths:** TON `m/44'/607'/{account}'` (byte-identical), EVM `m/44'/60'/0'/0/{i}`,
  SOL `m/44'/501'/{account}'/0'` (Phantom/Solflare standard), BTC `m/84'/0'/0'/0/{i}`, XRP
  `m/44'/144'/0'/0/{i}`. `ton-native-only` accounts expose `supportedChains: ['ton']` and throw
  `UnsupportedChainForAccountError` for anything else. The sealed vault format is unchanged, so
  existing vaults unlock without migration.
- **Solana vector note:** Trust Wallet derives Solana at `m/44'/501'/0'`; the PR spec requires the
  Phantom-style `…/0/0'`. The published Trust Wallet vector pins the Ed25519 + base58 pipeline at
  Trust Wallet's path, and the spec path is cross-checked against an independent Node/OpenSSL
  derivation.

## Decision: EVM chain adapter + server proxy (PR 4, 2026-12-01)

**Status:** Accepted

- **One adapter, five networks.** `ChainId = 'evm'` stays the registry id; `EvmChainAdapter`
  carries the multi-network logic behind EVM-specific types (`EvmPortfolio`,
  `EvmNetworkPortfolio`, `EvmAssetBalance`, `EvmActivityItem`). All five networks derive the same
  `m/44'/60'/0'/0/0` key, so one EIP-55 address is shown for Ethereum, Base, Arbitrum, BNB Smart
  Chain and Polygon. The chain-agnostic `ChainAdapter` methods flatten the multi-network portfolio
  into `ChainAsset`s whose `assetId` is `network:asset`.
- **No client RPC.** viem is used only for encoding, typed-transaction serialization and EIP-55
  checksumming. RPC, prices and explorer traffic live in `services/api/src/evm` behind
  `/api/evm/*`; CSP `connect-src 'self'` is unchanged. No WalletConnect or dApp browser hook is
  added (Telegram Wallet guidelines).
- **Signing stays delegated.** The vault signs the keccak256 digest of the unsigned EIP-1559
  payload and returns r||s||yParity; the adapter re-serializes and re-checks the recovered sender
  in tests. Fee caps, gas limits and the transaction type are bounded before signing.
- **Token allowlist policy.** Only canonical, high-liquidity contracts are shown or spendable;
  symbols/decimals come from the reviewed config, never from provider responses (an arbitrary
  ERC-20 can spoof a symbol). Native coin identity is protocol-based (`assetId: 'native'`).
  Sources fetched 2026-12-01:
  - USDC (Ethereum, Base, Arbitrum, Polygon): <https://developers.circle.com/stablecoins/usdc-contract-addresses>
  - USDT (Ethereum): <https://tether.to/en/supported-protocols/>
  - WETH (Ethereum) + Ethereum token decimals: <https://tokens.uniswap.org/>
  - WETH (Base): <https://docs.base.org/base-contracts/>
  - WETH (Arbitrum One): <https://docs.arbitrum.io/build-decentralized-apps/reference/useful-addresses>
  - WBNB, USDT (BEP-20), USDC (Binance-Peg): <https://tokens.pancakeswap.finance/pancakeswap-extended.json>
- **Pricing:** DeFiLlama `coins.llama.fi/prices/current` (no key), cached 60 s server-side; a
  price outage yields `usdValue: null`, never 0. Keys: `coingecko:ethereum`,
  `coingecko:binancecoin`, `coingecko:polygon-ecosystem-token`, and `{chain}:{address}` for tokens.
- **Activity:** Etherscan V2 multichain API (`https://api.etherscan.io/v2/api`, `chainid` selects
  the chain; <https://docs.etherscan.io/etherscan-v2>), native `txlist` + allowlisted `tokentx`.
  Requires `EVM_EXPLORER_API_KEY`; without it the endpoint returns an empty list (fail closed).
  Unlisted token transfers are dropped so spam tokens cannot inject a spoofed symbol. Etherscan
  lists BSC and Base as paid-tier chains for API keys — UNVERIFIED until an operator key is tested.
- **RPC defaults:** public PublicNode endpoints per network, overridable with
  `EVM_RPC_ETHEREUM|BASE|ARBITRUM|BSC|POLYGON`. A network with no usable URL is reported in
  `failedNetworks`, not guessed; if every network fails the route returns `upstream_unavailable`.

## Decision: Solana adapter and single-function API (PR 5, 2026-12-02)

**Status:** Accepted

- **No third-party Solana SDK.** `packages/chain-sol` uses only `@noble/curves/ed25519`,
  `@noble/hashes` and `@scure/base` (all already audited and MIT/BSD). It implements the small,
  verifiable subset the wallet needs: Base58 validation, PDA/ATA derivation, three instructions,
  the legacy message compiler and the wire serializer. This avoids a large dependency surface and
  keeps `pnpm audit`/license scanning clean.
- **Derivation and signing.** Solana uses the existing `m/44'/501'/{accountIndex}'/0'` path in
  `crypto-vault`; the address is the Base58 Ed25519 public key. `session.signDigest('sol', …)`
  signs the compiled message bytes (variable length, bounded by 1232) and zero-fills the key in
  `finally`, exactly like the other chains.
- **Curated mints.** Only USDC (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`) and USDT
  (`Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB`) are displayed or spendable; symbols/decimals
  come from this reviewed file, never from an RPC account payload. Native identity is protocol-based
  (`assetId: 'native'`).
- **Fees.** Base fee is 5,000 lamports per signature. An SPL transfer to a recipient without an
  Associated Token Account prepends idempotent ATA creation and adds the 165-byte rent-exempt
  minimum (2,039,280 lamports); the review screen itemizes it.
- **Server-only providers.** `SOL_RPC_URL` (default public Mainnet) and the keyless DeFiLlama
  price endpoint live in `services/api/src/sol`. Prices are cached 60 s; a price outage yields
  `usdValue: null`. Activity requires no key but is bounded to 50 signatures.
- **Function budget.** All four Solana endpoints share `apps/miniapp/api/sol/[route].ts`, bringing
  the deployment to exactly 12 serverless functions — the Hobby maximum. Future chains must
  consolidate further or move to `.ts` routes that share a dispatcher.
- **Routing.** The SPA fallback already excludes `/api/` in both `vercel.json` files, so
  `/api/sol/*` reaches the dynamic function.

Sources (fetched 2026-12-02): Solana program ids and transaction format
<https://solana.com/docs/core/transactions>; ATA program
<https://github.com/solana-program/associated-token-account>; USDC Solana addresses
<https://developers.circle.com/stablecoins/usdc-contract-addresses>; Tether protocols
<https://tether.to/en/supported-protocols/>.

## Decision: unified chain router + Bitcoin/XRP primitives (PR 6, 2026-12-02)

**Status:** Accepted

- **One serverless function per chain family is too many.** Vercel Hobby allows 12 functions and
  the wallet was at 12/12. EVM and Solana handlers now share `api/chain/[chain]/[route].ts`
  (`chain` ∈ evm|sol|btc|xrp), and Bitcoin/XRP ride the same router. Total: 11/12. URLs changed
  from `/api/evm/*` and `/api/sol/*` to `/api/chain/evm/*` and `/api/chain/sol/*`; the SPA
  fallback already excludes `/api/`.
- **No heavyweight chain SDKs.** Bitcoin uses `@scure/base` bech32/bech32m plus noble hashes;
  BIP-143 sighash and witness serialization are implemented locally (BIP-143/BIP-84). XRP uses
  the XRPL Base58 alphabet from `@scure/base` (`base58xrp`) and a local canonical serializer
  (SHA-512Half, `STX\0`/`TXN\0` framing). `@scure/btc-signer` was evaluated but not needed,
  which keeps the dependency and audit surface minimal.
- **Signing stays in the vault.** `session.signDigest('btc'|'xrp', …)` derives the BIP-84/44 key,
  signs the 32-byte digest with low-S secp256k1, returns r||s||recovery, and zero-fills the key.
  Bitcoin DER-encodes the signature for the witness; XRP DER-encodes it into TxnSignature.
- **Bitcoin policy.** Largest-first deterministic UTXO selection; fee = feeRate × vbytes with the
  P2WPKH model (10.5 + 68/input + 31/output); change below the 546-sat dust limit is absorbed.
  Recipients may be P2WPKH or Taproot; testnet HRPs are rejected.
- **XRP policy.** Destination Tag is an optional unsigned 32-bit integer. Spending may not drop
  the sender below the 1 XRP base reserve; sending <1 XRP to an unactivated recipient warns at
  review. A missing account (`actNotFound`) is shown as 0 XRP, not an outage.
- **Providers.** `BTC_API_BASE` (default mempool.space) and `XRP_RPC_URL` (default xrplcluster)
  are server-only; DeFiLlama supplies BTC/XRP USD prices (cached 60 s, null on failure).
- **Avatars.** `TokenAvatar` renders a self-authored inline SVG token mark plus a 16px cutout
  chain badge (2px surface ring) for tokens and L2 native ETH; L1 natives (TON, ETH on Ethereum,
  SOL, BTC, XRP) omit it. No remote images: CSP `img-src` is unchanged.

Sources (fetched 2026-12-02): BIP-143/BIP-84, https://mempool.space/docs/api/rest,
https://xrpl.org/serialization.html, https://xrpl.org/addresses.html, Circle/Tether Solana data
as in PR 5.

## Decision: staking metrics fallback + cross-chain swap provider (2026-12-02)

**Status:** Accepted

- **Tonstakers 503 root cause.** The proxy relied on a single TonAPI `/v2/staking/pool/...`
  request carrying the configured key. A stale/rejected production key (401) mapped to
  `staking_unavailable` (503). The service now tries the configured base/key, then the same base
  keyless, then the public `https://tonapi.io` base, and returns a sanitized `reason`
  (`provider_unauthorized`, `provider_unavailable`) with a server-side warning. No provider body,
  address or key is surfaced. `TONSTAKERS_API_BASE` optionally overrides the public base.
- **Earn symbol.** The staking flow is TON-native (stake TON → receive tsTON; unstake tsTON →
  receive TON). The UI now labels the native side **TON** consistently.
- **Cross-chain swap adapter.** Provider-agnostic ChangeNOW v2/LetsExchange-shaped REST behind
  `SWAP_API_BASE` + optional `SWAP_API_KEY`. Quotes and orders are created server-side; the wallet
  never custodies funds. The reviewed asset table maps all nine chains (TON, Ethereum, Base,
  Arbitrum, BNB Chain, Polygon, Solana, Bitcoin, XRP) plus curated USDC/USDT variants to provider
  currency/network ids.
- **Routing.** Same-chain TON↔TON stays on the existing STON.fi DEX v2 path. Every other pair uses
  the cross-chain provider. `POST /api/chain/swap/{quote,create}` ride the existing dynamic
  function, so the deployment remains at 11/12 serverless functions.
- **Execution.** After order creation the client sends the source amount to `payinAddress` (plus
  `payinExtraId` as the TON comment / XRP Destination Tag) using the source chain's existing
  adapter and vault signing. Kill switch and signing-disabled rules apply to both the order and
  the broadcast.

## Decision: full-bleed opaque top bar owns the Telegram safe-area band (2026-12-03)

**Status:** Accepted

- **Problem.** The shell reserved the safe-area band as `PhoneFrame` padding, and `ScreenHeader`
  stuck at `top: <band>`. On iOS fullscreen the band above the sticky bar was unmasked, so the
  first card (e.g. "You sell") scrolled visibly behind Telegram's floating `X Close` / `v` pill.
  The glass header (`bg-glass` + blur) also let content show through the bar itself.
- **Layout.** `PhoneFrame` no longer applies top padding. Every top bar — `ScreenHeader`, the Home
  header, and the screens without one (`assistant`, `market`, `onboarding`, `wallet`, loading) via
  the exported `SAFE_AREA_TOP_PADDING` — starts flush at `top: 0` and carries the band as its own
  `padding-top`, with an opaque `bg-canvas` surface. A `pointer-events-none` fixed canvas mask of
  height `--app-safe-top` sits behind Telegram's native controls as a second guarantee.
- **Inset math.** `--tg-safe-area-inset-top` is `max(Telegram safeAreaInset.top, env(safe-area-inset-top))`
  so the Dynamic Island (~59px) is always cleared. In fullscreen the content band is
  `max(contentSafeAreaInset.top, 46)` (iOS fires `fullscreenChanged` before refreshing the content
  inset); in sheet mode it is `0`, so no whitespace is wasted.
- **Tests.** `ui-fullscreen` asserts the header geometry contract in jsdom; the Playwright
  Chromium/WebKit specs assert `header.top === 0`, an opaque background, controls below
  `safe + content` insets, and zero overlap with the first card in both fullscreen and sheet mode.

## Decision: Floating Glossy Design System (2026-12-03)

**Status:** Accepted

- **Single source of truth.** `infrabit_wallet_floating_glossy_design_system.md` was reconciled into
  `DESIGN.md` and deleted; the design doc now describes the shipped app (routes, 9 networks,
  TokenAvatar L1 rules, safe-area contract) rather than a parallel prototype.
- **Glass tokens, existing palette.** Light/dark `--glass-*` tokens, `--accent-primary: #E6F04A`
  (dark) / `#D9E62E` (light) and the `--glass-*` shadows were added alongside the existing canvas
  tokens. Canvas colours were deliberately **not** re-paletted: they are mirrored verbatim into
  Telegram's native header/background (`bridge.ts`, `preferences.tsx`) and asserted by tests.
- **Opaque chrome.** `.glass-header` keeps a fully opaque `--glass-header-chrome` background even
  though it also declares a blur — the Playwright fullscreen contract asserts an opaque bar, and no
  scrolled card may show through it.
- **Primitives, not one-off classes.** `.glass-panel`, `.glass-hero-card`, `.glass-sheet`,
  `.glass-pill`, `.glass-input`, `.glass-orb`, `.quick-orb`, `.btn-primary-gloss`,
  `.btn-secondary-glass`, `.animate-float-card` are consumed through `common.tsx` (`Card`, `Button`,
  `Sheet`, `Field`, `IconButton`, `ScreenHeader`) so every screen inherits the system.
- **Live-only APY.** The Home "Available Funds" APY pill is bound to `getStakingInfo`; it hides when
  the network publishes no Tonstakers metrics or staking is disabled. Its accessible name omits
  "Earn" so it never collides with the Quick-Action `Earn` button in role queries.
- **No demo affordances.** The onboarding carousel has no "Skip" bypass, and Market/Assistant stay
  honest "Coming soon" shells.

## Decision: 4-digit PIN standard + single-box recovery-phrase import (2026-12-04)

**Status:** Accepted

- **PIN length.** `PIN_LENGTH = 4` is exported from `@onezerowallet/crypto-vault` and enforced by
  `evaluatePasscodeStrength` for create, import, add-wallet and change-passcode. Weak 4-digit
  patterns (all-same, ascending/descending) stay rejected. Unlock never applies the creation
  policy, so vaults sealed earlier with a 6-digit PIN still unlock (the unlock field accepts up to
  6 digits; Change PIN keeps a 6-digit-aware old-PIN field). This trades some brute-force cost for
  the shorter-PIN product standard; Argon2id + exponential backoff remain the primary defence, and
  the risk is documented in `docs/THREAT_MODEL.md`'s offline-attack path.
- **Import UX.** The 12/24 numbered word grid was replaced by one MetaMask-style `<textarea>`:
  normalized whitespace/case before BIP-39 validation, a live `X / 12 or 24 words` counter, and a
  clipboard **Paste** button that surfaces a hint when the WebView denies `readText()`.
- **Tests.** Unit and Playwright specs now type 4-digit PINs (`2580`) and drive the textarea
  (`Enter your Secret Recovery Phrase`) instead of per-word boxes.

## Decision: structured cross-chain quote errors + mainnet config fallback (2026-12-04)

**Status:** Accepted

- **Classification.** `services/api/src/swap/crosschain.ts` now inspects an upstream 4xx body
  (only when `fetchJson` is called with `readErrorBody`, so provider bodies stay out of every other
  error path) and maps it to `amount_too_small` / `amount_too_large` / `pair_unavailable`. The route
  returns those as HTTP 400 with `{ error, reason, minAmount?, maxAmount?, message? }`; HTTP 503
  `swap_unavailable` is reserved for a missing key, timeouts and upstream 5xx.
- **Minimum lookup.** When a rejection names no `minAmount`, the adapter asks
  `/v2/exchange/min-amount` with a 3s timeout and falls back silently to the generic copy.
- **UI.** The Trade screen renders actionable copy, and a "Use min" chip fills the source amount
  (through `onUseMin` when the unified screen owns the input).
- **Config fallback.** `DEFAULT_TON_CONFIG` now defaults to **mainnet** with swaps/staking disabled:
  a config-endpoint hiccup must not move a real user onto testnet (wrong addresses, balances and
  explorer links). Unit-test helpers opt into testnet explicitly.
- **Threat model.** `docs/THREAT_MODEL.md` records the 4-digit PIN entropy reduction and its
  Argon2id / backoff / device-secret mitigations, with the residual offline risk flagged for the
  pre-mainnet audit.

## Decision: mainnet security hardening H1–H4 (2026-12-04)

**Status:** Accepted

- **H1 — caller identity.** `clientIp()` no longer trusts the first `x-forwarded-for` hop (a client
  can send its own header; the edge appends the real address). It prefers platform-set single-IP
  headers (`x-vercel-forwarded-for`, `x-real-ip`, `cf-connecting-ip`) and otherwise uses the
  **rightmost** `x-forwarded-for` hop. Tests pin the spoofed-leading-entry case.
- **H2 — mainnet requires Telegram auth.** `loadServerConfig` fails closed
  (`INVALID_SERVER_ENV`) when `TON_NETWORK=mainnet` and `REQUIRE_TELEGRAM_AUTH` is not `true`
  (still refusing auth-without-token). Testnet/preview stay ergonomic so local and E2E runs need
  no bot token.
- **H3 — STON router allowlist fails closed.** The router address, pTON wallet and gas params come
  from the STON REST response, so on mainnet an unset allowlist is now a hard `unsupported_dex`
  instead of "trust whatever the API returned". `DEFAULT_STON_MAINNET_ROUTERS` is intentionally
  **empty**: STON.fi does not publish router addresses in its docs, SDK README or REST reference
  (checked 2026-12-04), and CLAUDE.md §2 forbids hardcoding addresses from memory. Operators must
  set `STON_ALLOWED_ROUTERS` to the reviewed v1/v2 router addresses to enable mainnet swaps.
- **H4 — 4-digit PIN kept, defences tightened.** `PIN_LENGTH` stays 4. When a secure adapter is
  available a vault can never be sealed without the device-secret wrap (`device_secret_required`
  / `storage_error`, never a silent downgrade), and failed unlocks now carry an in-memory backoff
  floor (`MIN_BACKOFF_MS = 2 s`, per storage instance) that clearing the persisted counter cannot
  reset within the same page.

## Decision: Medium/Low UX & safety hardening from the audit (2026-12-04)

**Status:** Accepted

- **M3 — error boundary.** `ui/ErrorBoundary.tsx` wraps the app in `main.tsx`: a render crash shows a
  fixed recovery screen (never the raw error, never a blank page) with Reload; it never touches the
  session, so the vault stays sealed.
- **M4/M5 — address formats.** Payout and provider `payinAddress` are validated per chain family on
  the server (`services/api/src/swap/address.ts`, fail closed: `invalid_payout_address` /
  `invalid_payin_address`) and again in the client before sending. The provider deposit address is
  shown in full (monospace, copyable) on a dedicated **Send deposit** step, and the order amount
  must equal the reviewed quote or nothing is sent.
- **M6 — desktop lock.** Outside Telegram, a hidden tab locks the vault after
  `DESKTOP_BACKGROUND_LOCK_MS` (30 s); Telegram's lifecycle hook still locks immediately.
- **M8 — quote freshness.** STON swaps refuse to sign a quote older than `QUOTE_MAX_AGE_MS` (30 s)
  and send the user back to refresh it.
- **M9 — provider amounts.** `minAmount`/`maxAmount` are parsed with `parseProviderAmount` against
  the source asset's precision; the "Use min" chip only appears for a usable positive decimal.
- **L3/L4/L5 — activity polish.** Background polls use their own AbortController (a manual refresh
  is never cancelled), an expired "Failed" row can still be superseded by the on-chain match, and
  the activity/pending lists reset synchronously when the active wallet changes.

## Decision: cross-chain minimum lookup, TRON prep, coloured network pills, About & legal (2026-12-05)

**Status:** Accepted (TRON network itself: pending — see below)

- **min-amount resolution.** The provider minimum lookup now shares one `pairParams()` source with
  the quote request (so `fromCurrency/toCurrency/fromNetwork/toNetwork` can never diverge), uses a
  5 s timeout, falls back to `/v2/exchange/range`, and parses numeric, string and nested
  (`from.minAmount`) shapes. `ton:native → evm:ethereum:usdt` dust now resolves to
  `amount_too_small` with `minAmount` (and therefore the "Use min" chip) instead of
  `pair_unavailable` whenever the provider reports a minimum.
- **TRON (partial).** The cross-chain registry maps `trx`/`trx` (native) and `usdt`/`trx` (TRC-20),
  and `swap/address.ts` validates TRON Base58Check (`T…`, 0x41 prefix, checksum). Vault derivation
  already existed. **Not** delivered: TRON RPC endpoints, TRC-20 transfer building/broadcast, the
  Send/Receive/Deposit UI and the 10th enabled network — those need a reviewed TRON SDK dependency
  (CLAUDE.md §6 stop-and-ask) rather than hand-rolled protobuf signing.
- **Network pills.** Available Funds uses Title Case per-network pills with distinct `--net-*`
  tints (no uppercase transform); see DESIGN.md §6.2.
- **About & legal.** Settings exposes About / Terms of Use / Privacy Policy as three rows matching
  the Security card, with an About sheet (version, non-custodial summary, supported networks).

## Decision: TRON backend (vault signing + TronGrid API) — UI not yet enabled (2026-12-05)

**Status:** Accepted (partial delivery)

- **Dependency.** `tronweb@^6.5.2` (MIT) is installed in `packages/crypto-vault` and
  `services/api`, as explicitly approved. It is used only for TRON signing (vault) and
  transaction building/broadcast (API); no hand-rolled protobuf or key handling.
- **Vault.** `VaultSession.signTronTransaction(accountIndex, { txID, raw_data_hex })` signs with the
  existing `m/44'/195'/0'/0/0` key via `tronweb`'s own `signTransaction`, returns the 65-byte
  `r||s||v` signature (v = 27/28), validates the transaction shape, refuses on a locked vault or a
  ton-native-only wallet, and zero-fills the private key. Covered by tests that recover the
  signature to the derived public key for both TRX and TRC-20 payloads.
- **API.** `services/api/src/tron` adds `loadTronConfig` (`TRON_RPC_URL` default
  `https://api.trongrid.io`, https-only fail-closed, `TRONGRID_API_KEY` sent only as
  `TRON-PRO-API-KEY`) and `TronService` (portfolio, activity, assets, estimate, broadcast) plus
  `tronweb`-built unsigned transactions. The unified router serves `/api/chain/tron/{portfolio,
activity,assets,estimate,broadcast}` behind the same guard/rate-limit/kill switch, with strict
  server-side validation of address, txID, raw_data_hex and the 65-byte signature.
- **Not enabled in the Mini App yet.** The 10th network, Send/Receive/Deposit and Trade wiring for
  TRX/USDT require the client `TronApi`, shell portfolio plumbing, a TRON send screen and asset-view
  badge rules; that work is follow-up. The cross-chain registry and address validation for TRON are
  already in place, and the `--net-tron` pill tint is defined but unused until the network is live.

## Decision: TRON enabled as the 10th network in the Mini App (2026-12-05)

**Status:** Accepted

- `TronApi` (`apps/miniapp/src/tron/api.ts`) proxies `/api/chain/tron/*` same-origin; `ChainId`
  gains `'tron'` and `tronAssetView` maps `TRX` (native, no badge) and `USDT` (TRC-20, `TRON`
  cutout badge) into Available Funds and the unified Activity (pending rows poll only `tron`).
- Deposit/Receive shows the `T…` address and QR; Send (`send-tron.tsx`) mirrors the EVM flow:
  server-built unsigned transaction → review → `VaultSession.signTronTransaction` → broadcast.
- Cross-chain Trade offers `TRX` and `USDT · tron` as source and destination.
- Known gap: TRON activity `direction` is inferred from the owner field TronGrid returns (the
  endpoint lists transactions signed by the address), so inbound-only transfers are not shown yet.

## Decision: tonkeeper-benchmark fixes — bounce, pending ladder, TRON fees, viewport, EVM Max (2026-12-06)

**Status:** Accepted

- **H1 — raw TON addresses are bounceable only when active.** `addressRequiresBounce(address,
recipientActive?)` keeps the explicit UQ/EQ/kQ/0Q flags and treats a raw `0:…` address as
  non-bounceable unless the caller resolved the recipient as active; `isRawTonAddress` exposes the
  test. The Send flow now fetches the RECIPIENT's wallet state for raw addresses before building,
  so an uninitialised recipient never receives a bouncable transfer (which would return the
  payment and burn the fee).
- **H2/M1 — one pending model for all 10 chains.** EVM, Solana, Bitcoin and XRP sends now emit an
  optimistic pending row (hash + reviewed symbol/amount/recipient) exactly like TON and TRON, and
  every pending row polls only its own chain. The poll ladder is `[5s, 15s, 45s, 120s]` (four
  refreshes) with the 5-minute TTL as the failure backstop.
- **M2 — TRON fees are estimated.** TRX: free-bandwidth check then a ~300-byte × 1,000-sun burn;
  USDT: `triggerconstantcontract.energy_used` × the chain energy price plus the bandwidth burn.
  The review shows `~X TRX` with the 30 TRX `fee_limit` as the cap. Estimation is advisory and
  never blocks a transfer.
- **M3 — visual viewport height.** `installViewportHeight()` keeps `--app-height` on the visible
  viewport (visualViewport resize/scroll, window resize, orientation); `PhoneFrame` uses it so the
  iOS keyboard cannot cover the bottom CTA.
- **L3 — EVM Max reserves gas.** `Max` estimates the fee for the native asset and fills
  `balance - fee`, so the amount passes Review validation immediately.

## Decision: iOS fullscreen safe-area re-sync + biometric enable flow + provider cascade (2026-12-07)

**Status:** Accepted

- **Safe-area re-sync.** `resyncTelegramSafeArea()` re-reads `safeAreaInset` /
  `contentSafeAreaInset` from the live WebApp and re-applies the CSS vars immediately, then again at
  100ms and 400ms (iOS updates them after the transition). It runs on `visibilitychange`
  (`visible`), window `focus`, Telegram `activated`, `fullscreenChanged`, `safeAreaChanged`,
  `contentSafeAreaChanged`, and immediately after a vault unlock. When `WebApp.isFullscreen` is
  true it re-issues `requestFullscreen()` so the native pill bar re-anchors. The fullscreen content
  band now floors at **44px** (`max(contentSafeAreaInset.top, 44px)`), the height of Telegram's
  floating `X`/`v` chrome, so a zeroed inset can never slide the header behind it.
- **Biometric enable flow.** Settings awaits the async `BiometricManager.init()` before reading
  availability (with a short re-read window), explains unavailability instead of silently doing
  nothing, calls `requestAccess` → `openSettings` on denial, then `authenticate` to show Face ID
  immediately before persisting the vault-generated token with `updateBiometricToken`.
- **Provider cascade + 2-leg routing.** `services/api/src/swap/{changenow,simpleswap,changelly}.ts`
  implement one interface; `crosschain.ts` tries them in order (ChangeNOW → SimpleSwap →
  Changelly), rolling over on `pair_unavailable`. If every direct provider pauses `A → B` and
  neither side is USDT, it returns a unified `routeType: 'two_leg'` quote via USDT and creates both
  provider orders (leg 1 pays USDT to the user's own bridge-chain address; leg 2 spends it). The
  intermediate funds stay with the user — no custody. Changelly v2 signing uses **RSA-SHA256**
  (`crypto.sign('sha256', body, PEM)` → Base64 `X-Api-Signature`) with escaped-newline PEM
  normalization for Vercel env vars; it is covered by a generated-keypair unit test but untested
  against a live key.
  **Open item:** the SimpleSwap/Changelly token tickers are derived from the reviewed ChangeNOW
  network table (native coins use their bare ticker). They must be verified against each live
  provider catalogue before those keys are enabled; an unset key skips the provider entirely.

## Decision: USD₮ symbol normalization, TON-USDT swaps, grouped Trade picker (2026-12-08)

**Status:** Accepted

- **`normalizeTokenSymbol` lives in `packages/chain-ton`.** The `USD₮` (U+20AE) label is a
  TON-provider convention (STON.fi and TonAPI), and `chain-ton` is the only shared package that is
  both built to `dist` and imported at **runtime** by the API service and the Mini App. The helper
  trims, uppercases and maps `₮` → `T`; it is used for _comparisons only_ (display keeps the
  provider's symbol). Because `USD₮` now normalizes to `USDT`, `buildSwapAssets` marks TON USDT
  `crossChain: true` with the `ton:usdt` registry id, so the unified Trade screen routes
  `USD₮ · ton → X` through the cross-chain engine instead of showing "TON swaps only".
- **Canonical TON USDT is always offered**, even at a zero balance, so it can be bought and
  bridged. Identity is the reviewed master address, never the mutable symbol.
- **TEP-74 deposits.** Selling a TON jetton builds a `0xf8a7ea5` transfer from the user's own jetton
  wallet (read from the portfolio) to the provider's deposit address. A plain TON transfer would
  deposit zero tokens and strand the order.
- **No redundant USDT → USDT leg.** When the sell asset already is USDT, the 2-leg bridge skips the
  identity hop; a USDT _destination_ still refuses a USDT bridge.
- **Structured quote errors.** STON.fi reports some liquidity/minimum rejections with a 5xx. The
  simulate error body is now read for any failure status and classified: a 4xx (or a body naming
  liquidity/minimum) is `no_route` → **HTTP 400** with a short `reason`; only a genuine outage is
  `503 swap_unavailable`, and the router allowlist failure carries `ROUTER_NOT_ALLOWLISTED`. The
  Trade UI renders that message next to a 0.0 output. Mainnet swaps still **fail closed** until
  `STON_ALLOWED_ROUTERS` is pinned — unchanged.
- **Picker grouping/order.** Coins are grouped with `normalizeTokenSymbol` and ordered by
  market-volume rank with the TON ecosystem first (`TON, USDT, BTC, USDC, ETH, SOL, XRP, BNB, TRX,
POL`); unranked coins are appended alphabetically, never dropped. Chains inside a group follow
  depth order (ton, tron, ethereum, bsc, solana, base, arbitrum, polygon, bitcoin, xrp).
- **Icons.** `@web3icons/react` (MIT, `sideEffects: false`) named subpath imports render the
  `branded` variant as inline SVG, tree-shaken per brand; `react-web3-icons` is removed. Network
  cards for L2/token badges use the same set.

## Decision: swap stabilization — router allowlist, minimums, USDT hubs (2026-12-08)

**Status:** Accepted

- **Router identity is always raw.** `STON_ALLOWED_ROUTERS` entries and the `router_address` from
  `/v1/swap/simulate` both go through `@ton/core` `Address.parse(...).toRawString()`, so an
  operator can pin either the user-friendly `EQ…`/`UQ…` form or the raw `0:<hex>` form; malformed
  entries are ignored. When the allowlist rejects a router (or mainnet has no allowlist at all),
  the API error carries the rejected contract's canonical **`EQ…`** address under `router`, so the
  exact value to pin is visible in the response.
- **A missing minimum is resolved, not guessed.** When every direct provider yields no route —
  including a 200 with an empty amount (`no_quote`) — the orchestrator asks the configured
  providers for this pair's minimum (ChangeNOW `/v2/exchange/min-amount`, then `/range`;
  SimpleSwap's per-currency limits endpoint) before answering. If the requested amount is below
  the resolved minimum the API returns `amount_too_small` + the exact `minAmount` (the UI shows
  "Minimum swap amount is ~X" with a `Use min` chip); otherwise the pair is reported as paused.
  Genuine outages (`provider_unavailable`, timeouts) are never converted into amount errors.
- **Universal USDT hub.** A `Source -> Destination` pair with no direct route automatically tries
  a 2-leg route through **`USDT · tron`** and then **`USDT · bsc`** (deepest liquidity, lowest
  minimums) before giving up. A TON source keeps its own `TON → USDT` hop first. The BEP-20 hub id
  is `evm:bsc:<address>` — the earlier bare `evm:<address>` spelling silently never matched.
- **No dead ends.** Without an exact bound, the Trade UI now says "Amount is too small for this
  network's fees, or the pair is temporarily paused. Try a larger amount." instead of a generic
  outage line. The STON router configuration warning renders once, above Slippage tolerance; the
  embedded STON view no longer repeats it.

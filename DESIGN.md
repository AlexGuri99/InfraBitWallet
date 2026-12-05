# DESIGN.md — InfraBitWallet (Floating Glossy Design System)

## 1. Visual Direction & Core Principles

**InfraBitWallet** merges a **Deep Obsidian & Frosted-Glass** interface with luminous **Citron-Volt (`#E6F04A`)** focal accents and high-density, multi-chain mobile wallet ergonomics.

- **Four-Layer Glass Stack**: Every elevated card, hero surface, swap panel, bottom sheet and modal is built from four layers:
  1. **Backdrop blur** — `backdrop-filter: blur(20px) saturate(160%)` (plus `-webkit-` prefix).
  2. **Translucent tint + solid fallback** — `--glass-surface` / `--glass-surface-elevated`, with `--surface-solid` for clients that cannot composite blur.
  3. **1px specular rim** — `--glass-border` / `--glass-border-strong` separating floating surfaces from the ambient canvas.
  4. **Top-edge inner highlight + ambient elevation** — `box-shadow: inset 0 1px 0 var(--glass-highlight), var(--glass-shadow);` so panels read as physical beveled glass.
- **Zero-Overlap Fullscreen Chrome**: Top headers sit flush at `top: 0` with an **opaque** top chrome spanning `calc(var(--tg-safe-area-inset-top) + var(--tg-content-safe-area-inset-top))`, so scrolling glass cards never collide with native status bars or Telegram Mini App controls (`X Close` / `v`). This is a hard contract covered by `ui-fullscreen.test.tsx` and the Playwright top-bar overlap checks (see §7).
- **Strict Numeric Discipline**: All monetary balances, token quantities, swap quotes and chart prices enforce `font-variant-numeric: tabular-nums` so digits never jitter during live price scrubbing, currency switching or privacy masking.
- **Privacy & Capability First**: Every feature visible in the shipped app is live or honestly disabled ("Coming soon"). No demo bypass links, no fabricated balances, no fake AI answers.

---

## 2. Color System & Design Tokens

All colours are semantic CSS custom properties (`apps/miniapp/src/index.css`). Components never hardcode a one-off hex value. The canvas colours are mirrored verbatim into the Telegram chrome (`ui/preferences.tsx`, `telegram/bridge.ts`) and must stay opaque.

### 2.1 Safe-Area & Viewport Clearance

```css
:root {
  /* Written at runtime from Telegram.WebApp safeAreaInset / contentSafeAreaInset. */
  --tg-safe-area-inset-top: env(safe-area-inset-top, 0px);
  --tg-safe-area-inset-bottom: env(safe-area-inset-bottom, 0px);
  --tg-content-safe-area-inset-top: 0px;
  --tg-content-safe-area-inset-bottom: 0px;
  /* Sum, consumed by every top bar as padding-top. */
  --app-safe-top: calc(var(--tg-safe-area-inset-top) + var(--tg-content-safe-area-inset-top));
}
```

- `--tg-safe-area-inset-top` is `max(Telegram safeAreaInset.top, env(safe-area-inset-top))` so the iPhone Dynamic Island (~59px) is always cleared.
- In fullscreen, `--tg-content-safe-area-inset-top` is `max(contentSafeAreaInset.top, 46)` (Telegram's floating pill bar); in sheet mode it is `0`.
- `PhoneFrame` applies no top padding — the first child (a header, or the screen's own top padding via `SAFE_AREA_TOP_PADDING`) owns the band, and a fixed `pointer-events-none` canvas mask of height `--app-safe-top` backs the native controls.

### 2.2 Frosted Citron Light (`[data-theme="light"]`, default)

| Token                              | Value                                   | Usage                             |
| :--------------------------------- | :-------------------------------------- | :-------------------------------- |
| `--bg-canvas`                      | `#DFF2E6`                               | Viewport + Telegram header chrome |
| `--bg-surface` / `--surface-solid` | `#FFFFFF`                               | Solid fallback surfaces           |
| `--bg-surface-secondary`           | `#F3F9F5`                               | Nested rows, segmented tracks     |
| `--bg-surface-elevated`            | `#EBF6EF`                               | Date pills, secondary buttons     |
| `--glass-surface`                  | `rgba(255, 255, 255, 0.72)`             | `.glass-panel` tint               |
| `--glass-surface-elevated`         | `rgba(255, 255, 255, 0.88)`             | Sheets, orbs                      |
| `--glass-surface-interactive`      | `rgba(15, 23, 20, 0.04)`                | Secondary buttons, inputs         |
| `--glass-header-chrome`            | `#DFF2E6` (opaque)                      | Sticky top chrome                 |
| `--glass-border` / `-strong`       | `rgba(15,23,20,0.09)` / `0.16`          | Specular rims                     |
| `--glass-border-accent`            | `rgba(132, 145, 12, 0.45)`              | Citron rim                        |
| `--glass-highlight`                | `rgba(255, 255, 255, 0.9)`              | Inner top highlight               |
| `--glass-shadow`                   | `0 18px 38px -14px rgba(15,23,20,0.12)` | Ambient elevation                 |
| `--accent-primary`                 | `#D9E62E`                               | Primary CTA, active pills         |
| `--accent-primary-ink`             | `#0B0F0D`                               | Text on primary CTA               |
| `--accent-primary-glow`            | `0 8px 22px -4px rgba(180,195,14,0.35)` | CTA glow                          |
| `--hero-bg` → `--hero-bg-end`      | `#E6F04A` → `#C4D626`                   | Citron hero card                  |
| `--hero-ink`                       | `#0B0F0D`                               | Text inside hero                  |
| `--bg-ambient-glow`                | radial Citron/emerald wash              | Onboarding ambience               |

### 2.3 Obsidian Glass Dark (`[data-theme="dark"]`)

| Token                                  | Value                                   | Usage                             |
| :------------------------------------- | :-------------------------------------- | :-------------------------------- |
| `--bg-canvas`                          | `#0A0F0D`                               | Viewport + Telegram header chrome |
| `--bg-surface` / `--surface-solid`     | `#141D19` / `#0F1412`                   | Solid fallback surfaces           |
| `--bg-surface-secondary` / `-elevated` | `#1B2722` / `#22312A`                   | Nested rows, pills                |
| `--glass-surface`                      | `rgba(18, 24, 21, 0.68)`                | `.glass-panel` tint               |
| `--glass-surface-elevated`             | `rgba(24, 32, 28, 0.78)`                | Sheets, orbs                      |
| `--glass-surface-interactive`          | `rgba(255, 255, 255, 0.05)`             | Secondary buttons, inputs         |
| `--glass-header-chrome`                | `#0A0F0D` (opaque)                      | Sticky top chrome                 |
| `--glass-border` / `-strong`           | `rgba(255,255,255,0.11)` / `0.18`       | Specular rims                     |
| `--glass-border-accent`                | `rgba(230, 240, 74, 0.42)`              | Citron rim                        |
| `--glass-highlight`                    | `rgba(255, 255, 255, 0.14)`             | Inner top highlight               |
| `--glass-shadow`                       | `0 20px 44px -16px rgba(0,0,0,0.65)`    | Ambient elevation                 |
| `--accent-primary`                     | `#E6F04A`                               | Primary CTA, active pills         |
| `--accent-primary-ink`                 | `#090D0B`                               | Text on primary CTA               |
| `--accent-primary-glow`                | `0 8px 24px -4px rgba(230,240,74,0.35)` | CTA glow                          |
| `--hero-bg` → `--hero-bg-end`          | `#E6F04A` → `#CFE030`                   | Citron hero card                  |
| `--hero-ink`                           | `#0A0F0D`                               | Text inside hero                  |

### 2.4 Text, Status & Chain Accents (both themes)

| Token               | Light                 | Dark                     | Usage                             |
| :------------------ | :-------------------- | :----------------------- | :-------------------------------- |
| `--text-primary`    | `#111814`             | `#F2F7F4`                | Headings, balances                |
| `--text-secondary`  | `#52665B`             | `#94A89E`                | Subtitles, addresses              |
| `--text-muted`      | `#83998D`             | `#5E7368`                | Placeholders, dimmed hash middles |
| `--status-positive` | `#15803D`             | `#34D399`                | Received, APY badges              |
| `--status-negative` | `#DC2626`             | `#F87171`                | Negative deltas                   |
| `--status-swap`     | `#0284C7`             | `#38BDF8`                | Swapped badge, flip orb           |
| `--border-subtle`   | `rgba(17,24,20,0.07)` | `rgba(242,247,244,0.08)` | Hairlines, dividers               |
| `--accent-link`     | `#0F766E`             | `#5EEAD4`                | Inline links (`Max`, `Details >`) |

### 2.5 Spacing, Radii & Motion

```css
:root {
  --radius-card: 24px;
  --radius-card-inner: 18px;
  --radius-input: 16px;
  --radius-pill: 9999px;
  --blur-panel: blur(20px) saturate(160%);
  --blur-sheet: blur(28px) saturate(180%);
  --ease-spring: cubic-bezier(0.22, 1, 0.36, 1);
  --duration-fast: 150ms;
  --duration-normal: 240ms;
}
```

---

## 3. Typography & Brand Identity

- **Font Stack**: self-hosted `@fontsource-variable/plus-jakarta-sans` plus `@fontsource-variable/jetbrains-mono` (bundled locally via Vite; strict CSP `font-src 'self'`, zero CDN fonts).
  - **Sans**: `'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif`
  - **Mono**: `'JetBrains Mono Variable', 'JetBrains Mono', monospace` — addresses and 64-char hashes.
- **Numeric discipline**: `font-variant-numeric: tabular-nums` on every amount, percentage and price.

| Role                      | Size        | Weight | Tracking   | Example                       |
| :------------------------ | :---------- | :----- | :--------- | :---------------------------- |
| **Hero Unified Balance**  | `38px`      | `800`  | `-0.03em`  | `$26,887.09`                  |
| **Tx / Coin Detail Hero** | `34–36px`   | `800`  | `-0.025em` | `−235.91 USDT`                |
| **Onboarding Headline**   | `27px`      | `800`  | `-0.03em`  | `InfraBitWallet`              |
| **Screen Header Title**   | `17px`      | `700`  | `-0.01em`  | `Trade`, `Fund`, `Toncoin`    |
| **Card Section Title**    | `14px`      | `700`  | `0.01em`   | `Available Funds`, `Activity` |
| **Asset Row Primary**     | `15px`      | `600`  | `-0.01em`  | `Toncoin`, `62 TRX`           |
| **Asset Row Secondary**   | `12.5px`    | `500`  | `0`        | `$5.42 · ↑ 3.18%`             |
| **Pill / Micro Label**    | `11–11.5px` | `600`  | `0.02em`   | `⚡ 13.62% APY`, `December 3` |

- **Brand mark**: the self-hosted `InfraBitLogo` PNG (22% corner radius). Onboarding shows it inside the floating glossy wallet illustration; Settings uses it as the profile emblem.

---

## 4. Core Surface Primitives

Defined in `apps/miniapp/src/index.css` and applied through the shared primitives in `ui/common.tsx`.

| Primitive                 | CSS recipe (summary)                                                                                                                                                                                                                        | Usage                                                                                             |
| :------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------ |
| **`.glass-panel`**        | `background: var(--glass-surface); backdrop-filter: var(--blur-panel); border: 1px solid var(--glass-border); border-radius: 24px; box-shadow: inset 0 1px 0 var(--glass-highlight), var(--glass-shadow);`                                  | Available Funds, Activity, swap panels, staking overview, detail blocks, market/assistant cards   |
| **`.glass-hero-card`**    | Citron gradient (`--hero-bg` → `--hero-bg-end`), `blur(16px)`, `1px rgba(255,255,255,0.45)` rim, `radius 28px`, specular inset + citron glow, `color: var(--hero-ink)`                                                                      | Home unified balance card                                                                         |
| **`.glass-header`**       | `position: sticky; top: 0; z-index: 40; background: var(--glass-header-chrome)` (**opaque**); `backdrop-filter: blur(24px) saturate(180%)`; hairline bottom border. `padding-top` is supplied by the component from `SAFE_AREA_TOP_PADDING` | Every top bar: Home, Trade, Send, Fund/Deposit, Earn, Market, Assistant, Settings, detail screens |
| **`.glass-sheet`**        | `background: var(--glass-surface-elevated); backdrop-filter: var(--blur-sheet); border-top: 1px solid var(--glass-border-strong); border-radius: 28px 28px 0 0;`                                                                            | Import drawer, QR/receive sheet, all modal sheets                                                 |
| **`.glass-pill`**         | `background: var(--glass-surface-interactive); border: 1px solid var(--glass-border); color: var(--text-secondary)`                                                                                                                         | Network / status / filter pills                                                                   |
| **`.glass-input`**        | interactive glass tint + `--glass-border` + `radius 16px`                                                                                                                                                                                   | `Field`, `PhraseInput`, amount wells                                                              |
| **`.glass-orb`**          | 36–40px interactive glass circle with specular rim                                                                                                                                                                                          | Header utility cluster, Back pill, segmented tracks                                               |
| **`.quick-orb`**          | `52px` circular elevated glass orb with highlight + ambient shadow                                                                                                                                                                          | Home 4-orb Quick-Action Dock                                                                      |
| **`.glow-ambient`**       | `--bg-ambient-glow` radial Citron/emerald wash                                                                                                                                                                                              | Onboarding backdrop                                                                               |
| **`.animate-float-card`** | `@keyframes floatSlow` — 4.5s levitation with slight rotation; disabled under `prefers-reduced-motion`                                                                                                                                      | Onboarding wallet illustration                                                                    |

---

## 5. Buttons, Controls & Navigation

### 5.1 Action Buttons

| Class                      | Visual spec                                                                                                                                                              | States                                                                                                               | Where used                                                                              |
| :------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| **`.btn-primary-gloss`**   | Full-width `min-height: 52px`, `border-radius: 18px`, `background: var(--accent-primary)`, `color: var(--accent-primary-ink)`, specular top rim, `--accent-primary-glow` | hover `--accent-primary-hover` + `translateY(-1px)`; active `scale(0.985)`; disabled `opacity-40 cursor-not-allowed` | `Create a wallet`, `Review swap`, `Confirm & Send`, `Confirm & Stake`, `Next`, `Verify` |
| **`.btn-secondary-glass`** | Full-width `min-height: 52px`, `border-radius: 18px`, interactive glass tint, `--glass-border-strong`, inner highlight                                                   | hover `--glass-surface-hover`; active `scale(0.985)`                                                                 | `Import a wallet`, `Hide phrase`, `Copy phrase`, `Retry`, `Copy address`                |
| **`danger` variant**       | `bg-negative text-white`                                                                                                                                                 | same press feedback                                                                                                  | Wipe / destructive actions                                                              |

### 5.2 Home Quick-Action Dock

- Four equal columns directly below `.glass-hero-card`: **Deposit**, **Send**, **Trade**, **Earn** (labels from i18n).
- Each is a `.quick-orb` (52px glass circle) over a `12px` `font-medium` `--text-secondary` label.
- `Trade` / `Earn` are honestly disabled (opacity 60 + toast) when the server disables swaps/staking for the network.

### 5.3 Header & Utility Controls

| Control                  | Visual spec                                                                        | Behaviour                                                       |
| :----------------------- | :--------------------------------------------------------------------------------- | :-------------------------------------------------------------- |
| **`‹ Back` pill**        | `h-9` `.glass-orb` pill, `13px` semibold                                           | Pops the navigation stack                                       |
| **Header utility orbs**  | `36px` `.glass-orb` circles, `6px` apart                                           | Privacy eye, fullscreen toggle, theme switch, QR, Settings gear |
| **Wallet selector pill** | glass pill with chevron, accessible name `My Wallets — <label>`                    | Opens **My Wallets**                                            |
| **Hero pills**           | `--hero-pill-bg` with `--hero-ink` text                                            | Currency cycle (`USD`/`GRAM`), 24h PnL, copy address            |
| **Swap flip orb**        | `44px` accent-primary circle, `4px` canvas ring, accent glow, `-my-3.5` overlap    | Flips sell/buy and re-quotes                                    |
| **Max / Paste chips**    | `--accent-link` text on interactive glass                                          | Fill max balance / paste address                                |
| **Segmented control**    | `.glass-orb` pill track; active segment `--glass-surface-elevated` + `shadow-card` | Send/Sell, Stake/Unstake, timeframes, categories                |

### 5.4 Navigation & Routes

- **Routes**: Wallet (Home), Market, Assistant, Settings, plus the Home Quick-Action Dock (`Send`, `Deposit`, `Trade`, `Earn`) and drilled-in Coin Detail / Transaction Detail / My Wallets.
- There is **no floating bottom tab dock**; **Settings** is the top-right gear (`aria-label="Settings"`), Market and Assistant are feature-flagged shells (`ui/features.ts`).
- **Onboarding has no "Skip" / demo bypass link** — the only exits are `Create a wallet` and `Import a wallet`.

---

## 6. Asset Rows, Badges & Inputs

### 6.1 `<TokenAvatar />` & Network Badges

- **Primary coin orb**: `42px` circular avatar, `ring-1 ring-white/10` / hairline ring.
- **Cutout chain badge (`16px`, `-bottom-0.5 -right-0.5`)**: rendered **only** for non-L1 tokens and L2 native assets (e.g. `USDT` on TON, `USDC` on Base), with a `2px` solid cutout ring (`--surface-solid`).
- **L1 native coins have no corner cutout badge**: `TON`, `ETH` on Ethereum, `SOL`, `BTC`, `XRP`.
- **Network pill**: `.glass-pill` (`11px`, `font-semibold`, `0.02em`) naming the exact network (`TON`, `Ethereum`, `Base`, `Arbitrum`, `BNB`, `Polygon`, `Solana`, `Bitcoin`, `XRP`) inline beside the token name.
- Ten networks stay enabled in chain order: `TON → Ethereum → Base → Arbitrum → BNB → Polygon → Solana → Bitcoin → XRP → Tron`.
- **TRON** ships `TRX` (native, 6 decimals) and `USDT` TRC-20 (`TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t`, 6 decimals): `TRX` is an L1 native row with **no** cutout badge, `USDT` keeps the 16px `TRON` cutout badge. Deposit shows the `T…` Base58Check address + QR; Send builds an unsigned transfer server-side, signs its `txID` inside the vault and broadcasts; Trade offers `TRX` and `USDT · tron` as both source and destination.

### 6.2 Network pills (Available Funds)

Each asset row shows a **Title Case** network pill (`Ton`, `Ethereum`, `Base`, `Arbitrum`, `Bnb`,
`Polygon`, `Solana`, `Bitcoin`, `Xrp`, `Tron`) — never the uppercase ticker, and no `uppercase`
transform. Every network has its own high-contrast brand tint defined as semantic tokens
(`--net-<key>-bg` / `--net-<key>-ink`, light and dark) and applied through the shared `.net-pill`
class:

| Network  | Light tint / ink                   | Dark tint / ink   |
| :------- | :--------------------------------- | :---------------- |
| Ton      | `rgba(0,152,234,.14)` / `#0466a0`  | `.22` / `#7cc7ff` |
| Ethereum | `rgba(98,126,234,.16)` / `#3b4fb8` | `.24` / `#aab8ff` |
| Base     | `rgba(0,82,255,.13)` / `#0a3fbe`   | `.24` / `#8db3ff` |
| Arbitrum | `rgba(40,160,240,.16)` / `#0f6a9e` | `.24` / `#8fd4ff` |
| Bnb      | `rgba(243,186,47,.20)` / `#8a5d00` | `.22` / `#ffd77a` |
| Polygon  | `rgba(130,71,229,.14)` / `#5b2ca8` | `.26` / `#c9a6ff` |
| Solana   | `rgba(20,241,149,.20)` / `#067a52` | `.20` / `#6bffc0` |
| Bitcoin  | `rgba(247,147,26,.18)` / `#9a5600` | `.24` / `#ffbe73` |
| Xrp      | `rgba(35,41,47,.12)` / `#2b3238`   | `.12` / `#d5dde3` |
| Tron     | `rgba(255,6,10,.12)` / `#a30d10`   | `.20` / `#ff9a9c` |

### 6.3 Inputs

- `input, textarea, select { -webkit-user-select: text; user-select: text; }` so iOS WKWebView always allows typing inside `select-none` shells.
- Native `<select>` options are pinned to `--bg-surface` / `--text-primary` so dark mode never renders white-on-white.
- Amount inputs are `inputMode="decimal"`, uncontrolled where a secret is involved (PIN / phrase), and never auto-copied.

---

## 7. Screen-by-Screen Architecture

### 7.1 Wallet Home

1. **Sticky `.glass-header`** (`data-testid="home-header"`): wallet selector pill (+ testnet badge) on the left; privacy eye, fullscreen toggle, theme switch, QR and Settings gear on the right.
2. **`.glass-hero-card`**: currency pill and copyable address pill on top, `38px` tabular unified balance from `/api/ton/portfolio` (+ EVM/Solana/Bitcoin/XRP when ready), then the secondary native balance and the 24h PnL pill.
3. **4-orb Quick-Action Dock** (`.glass-panel` + `.quick-orb`): `Deposit`, `Send`, `Trade`, `Earn`.
4. **Available Funds `.glass-panel`**: section header with a **live Tonstakers APY shortcut pill** (`data-testid="funds-apy"`, `⚡ 13.62% APY`, opens Earn) — bound to `getStakingInfo`, **hidden when metrics are unavailable or staking is disabled**, never hardcoded — plus a refresh orb. Rows are TON + jettons and every enabled chain, ordered by the chain registry.
5. **Activity `.glass-panel`**: date-pill groups, directional status badges (`↗` Sent, `↙` Received, `⇄` Swapped, `Bounced`, `Pending`), counterparty + time, signed token and fiat amounts. Rows open the Transaction Detail receipt.

### 7.2 Onboarding, Create & Import

- **Welcome**: theme switcher orb top-right; `256×220` floating glossy illustration (ambient Citron glow, levitating frosted wallet card with the InfraBit mark, floating BTC and SOL coins, `animate-float-card`); `InfraBitWallet` h1 with `More about InfraBitWallet ›`; a **3-slide swipeable carousel** (`Your keys, your coins` / `Self-custody first` / `Instant exchanges`) with expanding pill indicators (`w-7` active / `w-2` idle); Telegram local-data warning panel (`.glass-panel`); "we will never ask" reminder and legal links; pinned `.btn-primary-gloss` `Create a wallet` and `.btn-secondary-glass` `Import a wallet`.
- **Import sheet** (`.glass-sheet`): **Secret Words** (12/24-word restore) and **View Any Address** (read-only, "Coming soon").
- **Create Wallet (2 steps)**: recovery phrase grid with tap-to-reveal, auto-hide on blur/visibility change, explicit **Copy phrase** (TAB-separated, 60s clipboard clear), acknowledgement checkbox → **4-digit PIN** sealing the vault.
- **Import Wallet (2 steps)** — MetaMask-style single box:
  1. **Recovery phrase**: the method sheet opens one frosted-glass `<textarea>` (`rows={4}`, `autoComplete/autoCorrect/autoCapitalize` off, `spellCheck` off, text selectable on iOS) labelled **Enter your Secret Recovery Phrase**, with the hint that a phrase is 12 or 24 words, the placeholder _"Add a space between each word and make sure no one is watching."_, a right-aligned **Paste** action (`navigator.clipboard.readText()` with an explicit hint when the WebView blocks it) and a live **`X / 12 or 24 words`** counter. Input is normalized (`trim().toLowerCase().split(/\s+/).join(' ')`) before BIP-39 validation, then `bip39-multichain` / `ton-native-only` auto-detection.
  2. **4-digit PIN** sealing the vault.
- **PIN standard**: exactly **4 digits** (`PIN_LENGTH = 4` in `@onezerowallet/crypto-vault`) for every newly created, imported, added or re-keyed wallet; weak patterns (all-same, ascending/descending runs) are rejected. Unlock accepts the length the vault was sealed with, so wallets created under the earlier 6-digit policy still open; Change PIN keeps a 6-digit-aware "old PIN" field but requires 4 digits for the new one.

### 7.3 Trade / Exchange

- Two `.glass-panel` cards — **You Sell** (Max chip, `30px` decimal input, token pill, balance caption) and **You Buy** (route badge `STON.fi DEX v2` or `Cross-Chain`, quoted output, token pill).
- Overlapping Citron **flip orb** between them.
- Routing/telemetry panel: rate, slippage segmented pills (`0.5%` / `1.0%` / `3.0%`), price impact, LP fee.
- Full-width `.btn-primary-gloss` `Review swap`; fee line items are shown before signing and the client enforces the 1% cap.

### 7.4 Send, Deposit / Fund, Earn

- **Send**: segmented Send/Sell, address validation, `Max` helper, comment field, pre-sign emulation review (`First send — deploys Wallet V5R1`) → `.btn-primary-gloss` confirm.
- **Deposit / Fund**: network pills (TON + enabled chains) with live address and inline QR, grouped "Buy with card / Buy with crypto / Create deposit link" actions (honestly disabled).
- **Earn**: staking overview panel with live APY, tsTON balance, exchange rate, TVL, stakers, instant liquidity, `Wallet fee 0%`; Stake/Unstake segmented control with reserve-aware Max; anti-drainer review decoding the signed BoC, then confirm/broadcast. When the network publishes no Tonstakers metrics the screen shows an unavailable notice and a disabled CTA.

### 7.5 Coin Detail, Transaction Detail

- **Coin Detail**: `< Back` header, `56px` avatar, large balance, fiat + 24h change, 4-button action grid (Buy/Sell shells, Fund, Send), SVG price chart preview with timeframe pills, tokenomics card, filtered activity.
- **Transaction Detail**: status title, hero amount pill (emerald tint for received), recipient/sender and transaction-hash cards with copy + explorer link, `Repeat` / `Share receipt` action.

### 7.6 Market, Assistant, Settings

- **Market (UI shell)**: glass search pill, category chips (`All`, `Top Gainers`, `Layer 1`, `DeFi`), preview coin rows clearly tagged `"Preview — live market data coming soon"`.
- **Assistant (UI shell)**: glass chat surface, quick-prompt chips, "Coming soon" badge and disabled composer. It never claims access to keys or balances.
- **Settings**: profile `.glass-panel` with logo, wallet label and live balance; My Wallets; Appearance (light/dark); Security (change PIN, biometrics, auto-lock, reveal phrase, test backup, wipe); and **About & legal** as three `SettingsRow`s (leading icon + `>` chevron): **About** (version, non-custodial security summary, supported networks), **Terms of Use** and **Privacy Policy** (self-hosted sheets). Honest "Coming soon" shells remain for the rest.

---

## 8. Motion & Micro-Interactions

- **Screen transitions**: horizontal slide/fade (`220ms cubic-bezier(0.22, 1, 0.36, 1)`).
- **Press feedback**: interactive cards, rows and buttons use `scale(0.98)` on `:active` (`120ms ease-out`); gloss buttons use `scale(0.985)`.
- **Levitation**: `.animate-float-card` runs the 4.5s `floatSlow` loop on the onboarding illustration only; all animation is disabled under `prefers-reduced-motion`.
- **Toasts**: floating pill, `2.2s` auto-dismiss, `aria-live` polite.

---

## 9. Implementation Invariants

- **No hardcoded colours in components** — semantic tokens only (`text-ink`, `bg-canvas`, `.glass-*`, `--glass-*`).
- **Top chrome is opaque and flush at `top: 0`** — `SAFE_AREA_TOP_PADDING`, the `--app-safe-top` mask, `data-testid="home-header"` and `ScreenHeader` must keep passing `ui-fullscreen.test.tsx` and the Playwright top-bar overlap checks.
- **Self-hosted assets only** — fonts and the InfraBit logo ship from the bundle; no third-party scripts; strict CSP.
- **No new bypass or fake paths** — no "Skip" link, no simulated AI replies, no fabricated balances; unavailable features are disabled and labelled.

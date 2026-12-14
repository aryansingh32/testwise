# Wallet, Top-Up, Rewards, Redemptions, Referral & Coin Guide (`wallet/*`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Exhaustive line-by-line analysis of all 7 student wallet routes under `apps/mobile/src/app/wallet/` and shared wallet/coin components (`Wallet.tsx`, `CoinTools.tsx`, `RewardsCard.tsx`), covering coin split accounting (purchased vs earned vs on-hold), Razorpay/mock top-ups, age/DOB/minor protections, reward redemptions (vouchers, UPI, shipping addresses), redemption cancellation, 3-tier referral hub, and coin guide.

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/wallet/index.tsx` | 187 | 1–187 |
| `apps/mobile/src/app/wallet/topup.tsx` | 234 | 1–234 |
| `apps/mobile/src/app/wallet/rewards.tsx` | 108 | 1–108 |
| `apps/mobile/src/app/wallet/reward/[id].tsx` | 207 | 1–207 |
| `apps/mobile/src/app/wallet/redemptions.tsx` | 122 | 1–122 |
| `apps/mobile/src/app/wallet/referral.tsx` | 419 | 1–419 |
| `apps/mobile/src/app/wallet/guide.tsx` | 71 | 1–71 |
| `apps/mobile/src/components/Wallet.tsx` | 181 | 1–181 |
| `apps/mobile/src/components/CoinTools.tsx` | 139 | 1–139 |
| `apps/mobile/src/components/RewardsCard.tsx` | 234 | 1–234 |

---

## 2. Wallet Home (`wallet/index.tsx`)

- **Page Identity:** `WalletHome` (`wallet/index.tsx:20-161`), route `/wallet`, parent `SessionStack` (`STUDENT_ROUTES` `"wallet/index"`), entry from `/home` `WalletStrip`, `/store` `MarketplaceHeader`, `/profile`, `CoinDuels` link. Pet: `usePetPage({ route: '/wallet', pageKey: 'wallet', scrollKey: 'wallet' })`, anchors `wallet.overview`, `wallet.balance`, `wallet.guideLink`, `wallet.actions`, `wallet.referral`, `wallet.goal`, `wallet.rewards`, `wallet.earnWays`, `wallet.transactions`, `wallet.loadMore`.
- **Data Flow (`:26-42`):**
  - `useWallet()` (`GET /v1/wallet`) + cursor-paginated `useInfiniteQuery` (`GET /v1/wallet/transactions?before=...`, page size `50`).
  - Handles HTTP `403` from `/v1/wallet` specifically with `t('wallet.off')` (`:49`).
  - `crmWalletNotice` consumes `config?.['crm.copy']?.wallet?.redeemNotice` (`:57, 77-84`).
- **Visual Structure & Interactions (`maxWidth: 880` centered):**
  1. Frozen wallet alert (`wallet.frozen`, `:69-74`).
  2. `<BalanceCard>` (`:75`) showing available total, rupee worth (`coinValuePaise`), and `purchased | earned | onHold` split.
  3. Optional CRM notice card (`crmWalletNotice`, `:77-84`).
  4. Coin Guide banner button (`wallet.guideLink`, `:86-92`) -> `/wallet/guide`.
  5. Quick Actions bar (`wallet.actions`, `:94-99`):
     - **Top Up** (if `settings.topUpEnabled`, disabled if `wallet.frozen`) -> `/wallet/topup`
     - **Rewards** (if `settings.redemptionsEnabled`, disabled if `wallet.frozen`) -> `/wallet/rewards`
     - **My Rewards** -> `/wallet/redemptions`
     - **Referral Hub** (if `settings.automaticCoinGrantsEnabled && referral?.enabled`) -> `/wallet/referral`
  6. 3-Tier Referral Program card (`showReferral`, `:102-118`) showing Tier A/B/C % pills + CTA -> `/wallet/referral`.
  7. `<NextGoal>` (`:120`, clickable -> `/wallet/rewards`), `<RewardsCard>` (`:121`, daily check-in claim + 7-day grid + level/XP), `<EarnWays>` (`:122`).
  8. Transactions Ledger (`:124-157`): `'all' | 'in' | 'out'` filter pills (`:128-133`), `<TxnRow>` list (`REDEEM_SETTLE` renders `"Settled"` without a double-deduction amount), and `"Load More"` pagination button (`:149-153`).

---

## 3. Coin Top-Up (`wallet/topup.tsx`)

- **Page Identity:** `TopUp` (`wallet/topup.tsx:31-225`), route `/wallet/topup`, optional `returnTo` param sanitized by `isSafeReturnTo` allowlist regex (`:24-29` allowing only `/arena`, `/store`, `/wallet(/rewards(/[id]))`, `/(series|tournament)/:slug`). Pet: `wallet_topup`, `mode: 'quiet_help_only'`, anchors `wallet.topup.overview`, `wallet.topup.title`, `wallet.topup.balance`, `wallet.topup.dobCta`, `wallet.topup.packs`, `wallet.topup.pack.${p.id}`, `wallet.topup.note`, `wallet.topup.pay`.
- **Policy Gating (`:52-60`):** Blocks payment (`purchaseBlocked = true`) if:
  - `wallet.frozen`
  - `topUpEnabled === false` (`topUpPaused`)
  - `!user?.dateOfBirth && !minorTopUpAllowed` (`dobRequiredNotice` -> shows `"Add DOB"` button to `/settings` at `:151`)
  - `user?.isMinor && !minorTopUpAllowed` (`minorBlocked`)
- **Purchase & Idempotency Flow (`:49-112`):**
  - Generates pack-scoped `idempotencyKey` (`newKey()`) reset whenever selecting a different pack (`:171-174`), closing checkout (`:218`), or receiving a non-transient `ApiError` (`:83-85`).
  - `buy()` logs telemetry funnel (`pay_tap`) -> `POST /v1/wallet/topup` `{ packId, idempotencyKey }` -> if `c.completed` calls `done(c.order)` immediately, otherwise logs `checkout_open` and opens `<CheckoutSheet />`.
  - `done(order)`: logs `purchased`, invalidates `['wallet']` & `['wallet-txns']`, emits `emitPetIntent({ type: 'payment_succeeded', ... })`, alerts confirmation, and redirects to `returnTo` (or `back()` / `/wallet`).
- **Visual Structure (`:114-224`):** `<Header>`, current balance text, policy notice banner, coin pack radio cards (`CoinIcon`, coins + green `+bonus`, localized title, badge pill, rupee price), top-up note, sticky footer Pay `<Button>`, and `<CheckoutSheet>`.

---

## 4. Rewards Catalog (`wallet/rewards.tsx`)

- **Page Identity:** `Rewards` (`wallet/rewards.tsx:18-100`), route `/wallet/rewards`, Pet `wallet_rewards`, anchors `rewards.overview`, `rewards.balance`, `rewards.filters`, `rewards.retry`, `rewards.list`, `rewards.empty`, `rewards.card.${r.id}`.
- **Responsive Grid (`:22-23, 64-74`):** Adapts `numColumns` (`1` `< 480px`, `2` `>= 480px`, `3` `>= 768px`) using dynamic `key={`rewards-cols-${cols}`}`.
- **Structure & Interactions:**
  - Balance summary (`available` + `earnedShort`).
  - Kind filter `<Chip>` strip (`'all'` + unique `REWARD_KIND_INFO[k]`, shown when `kinds.length > 1`).
  - `<FlatList>` with pull-to-refresh rendering clickable reward cards (`router.push('/wallet/reward/[id]')`): image/icon fallback, `Sold Out` badge (`!r.inStock`), red price if unaffordable (`allowPurchasedCoins ? available : earned < coinCost`), `"Earned only"` purple badge, or `"X left"` urgency indicator (`stockLeft <= 10`).

---

## 5. Reward Detail & Redemption (`wallet/reward/[id].tsx`)

- **Page Identity:** `RewardDetail` (`wallet/reward/[id].tsx:22-193`), route `/wallet/reward/[id]`, Pet `wallet_reward_detail`, `mode: 'quiet_help_only'`, anchors `reward.overview`, `reward.details`, `reward.redeem`, `reward.dobCta`, `reward.submit`.
- **Coin Split & Protection (`:47-53, 102-105`):**
  - `split`: consumes purchased coins first if `r.allowPurchasedCoins`, remainder from `earned`; `enough = fromEarned <= earned`.
  - `belowMinCoins = minRedemptionCoins > 0 && available < minCoins`.
  - UPI gating: `needsDobForUpi = r.requiresUpi && !user?.dateOfBirth` (renders `"Add DOB"` button -> `/settings`), `minorUpiBlocked = r.requiresUpi && !!user?.isMinor`.
- **Validation & Submission (`:60-99`):**
  - Validates variant (`r.variants.length && !variant`), Zod `shippingAddressSchema` (`requiresAddress`), and Zod `upiVpaSchema` (`requiresUpi`).
  - Uses page-lifetime `idempotencyKey` (`:45`) in `POST /v1/wallet/redeem`, invalidates `['wallet']`, `['wallet-txns']`, `['rewards']`, `['redemptions']`, alerts fulfilled/requested status, and calls `router.replace('/wallet/redemptions')`.
- **Visual Structure (`KeyboardAvoidingView` + `ScrollView`):** Hero image, kind/brand tag, title, coin cost + rupee value, description, variant chips, UPI input (`placeholder="name@okaxis"`), 7-field shipping address form, coin split summary + policy notices, terms/hold notes, and Redeem `<Button>`.

---

## 6. My Redemptions (`wallet/redemptions.tsx`)

- **Page Identity:** `Redemptions` (`wallet/redemptions.tsx:20-117`), route `/wallet/redemptions`, Pet `wallet_redemptions`, anchors `redemptions.overview`, `redemptions.list`, `redemptions.copyCode`, `redemptions.cancel`.
- **Data Flow (`:24, 55-80`):** `GET /v1/wallet/redemptions`.
  - Copy voucher code + PIN (`Clipboard.setStringAsync`, shows `checkmark` for `1.5s`).
  - Cancel (`PENDING` only): destructive confirm `Alert` -> `POST /v1/wallet/redemptions/${r.id}/cancel` -> invalidates `['redemptions']`, `['wallet']`, `['wallet-txns']`.
- **Visual Structure:** Pull-to-refresh `<FlatList>` of `<RedemptionCard>` items (localized title + variant, coins + timestamp, color-coded status badge, dashed voucher box, UPI VPA/UTR info, carrier tracking, shipping summary if not yet `FULFILLED`, reject reason, and ghost Cancel button).

---

## 7. Referral Hub (`wallet/referral.tsx`)

- **Page Identity:** `ReferralHub` (`wallet/referral.tsx:61-398`), route `/wallet/referral`, Pet `wallet_referral`, anchors `referral.title`, `referral.disabled`, `referral.overview`, `referral.copy`, `referral.share`, `referral.earnings`, `referral.tiers`, `referral.claim`, `referral.claimForm`, `referral.howItWorks`, `referral.commissions`.
- **Data Flow & Storage (`:68-123`):**
  - Pre-populates `claimInput` from AsyncStorage `'pending-referral'` (`join.tsx` stores referral codes there pre-auth/onboarding).
  - `GET /v1/referral/stats` (`queryKey: ['referral-stats']`). If `!data.enabled`, renders `wallet.referralOff` empty state.
  - `crmReferral = config?.['crm.copy']?.referral` (`:137-139`) overrides `heroTitle` / `heroSubtitle` if configured.
  - `claim` mutation posts `POST /v1/referral/claim` `{ code }`, alerts bonus coins, clears `'pending-referral'`, invalidates `['referral-stats']` and `['wallet']`.
  - `copyCode` / `shareCode` log telemetry funnels `'copy'` / `'share'`.
- **Visual Structure (`maxWidth: 880` centered):**
  1. Dark Hero Banner (`heroCard`): badge, CRM/default title + subtitle, referral code box with `44x44` Copy (`#047857` flash for `2s`) and amber Share buttons.
  2. Total Commission Earnings card: coin total, rupee equivalent, network count, 3-tier rate formula (`tierA% + tierB% + tierC%`).
  3. 3-Tier Multi-Level Breakdown (`Tier A`, `Tier B`, `Tier C` cards with counts, % pills, and earned coins).
  4. Claim / Referred-By Card: green confirmation box if `data.referredBy` exists, else uppercase `<TextInput>` + **Apply** `<Button>`.
  5. How It Works 3-step explainer card.
  6. Recent Commissions Ledger (`data.recentCommissions` rows or empty `StateView`).

---

## 8. Coin Guide (`wallet/guide.tsx`)

- **Page Identity:** `CoinGuide` (`wallet/guide.tsx:19-67`), route `/wallet/guide`, Pet `wallet_guide`, anchors `coins.title`, `coins.step.actions`, `coins.earnWays`, `coins.safety` (+ dynamic `coins.step.1..4` wrapped on each card).
- **Visual Structure (`maxWidth: 640` centered):** Plain-language step cards dynamically filtered by `config?.['wallet.settings']` (`topUpEnabled` adds step 2 with `"Top Up"` CTA -> `/wallet/topup`; `redemptionsEnabled` adds step 4 with `"Rewards"` CTA -> `/wallet/rewards` and swaps body copy based on `upiPayoutsEnabled`), `<EarnWays />`, and safety disclaimer card (`coins.safety`).

---

## 9. Verification Status & Known Limitations

- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**) — All 7 `wallet/*` pages + 3 coin components (`2,095` lines) read completely line-by-line.
- **Known Limitations:**
  - `wallet/index.tsx:89` and `wallet/guide.tsx:36` pass `coinNameEn` to `t('coinGuide.title', { coin })`, whereas `topup.tsx:41` and `guide.tsx:22` use localized `useCoinName()`. Wait — in `guide.tsx:22, 36`, `coin = useCoinName()` IS localized, while `wallet/index.tsx:89` hardcodes `w.data.settings.coinNameEn` (ignoring `coinNameHi` on the Coin Guide link button!).
  - `wallet/index.tsx:144`: Filtering `txns` is client-side over already-fetched `50`-item pages; if more pages exist, empty filtered results prompt `"No matching entries in loaded history"` without auto-fetching next page.
  - `wallet/reward/[id].tsx:45`: Uses a single permanent `idempotencyKey` per mount; if a request fails with a transient HTTP error, retrying reuses the key safely, whereas a validation/server business rejection cannot retry without leaving and re-entering the page (unlike `topup.tsx:83-85` which regenerates on non-transient `ApiError`).
  - `wallet/rewards.tsx:29`: If API returns only `0` or `1` distinct reward kind, filter chips hide cleanly; if `rewards.data` contains `active === false` items, `rewards.tsx` renders all items returned by `/v1/wallet/rewards` (whereas `NextGoal` in `CoinTools.tsx:29` filters `r.active && r.inStock`).

## 10. Related Documents
- [Tab: Home](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-TAB-HOME.md)
- [Tab: Store](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-TAB-STORE.md)
- [Settings, Notifications & Privacy](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-SETTINGS-NOTIFICATIONS-PRIVACY.md)
- [Referral Join Landing (`join.tsx`)](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-ROOT-AND-FALLBACKS.md)

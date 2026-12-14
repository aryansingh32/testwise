# Referral User Journeys (Deep Links, Signup, Onboarding & 3-Tier Hub)

- **Title:** Student Referral Discovery, Deep-Link Capture, Attribution & Commission Hub Journeys
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document traces the entire referral journey across all four client entry points (`/join`, `AuthForm`, `onboarding.tsx`, and `/wallet/referral`) and documents code capture, `pending-referral` persistence, claim conflict states, sharing, and commission visibility.

### Source Files Inspected

- `apps/api/src/public.controller.ts` (29–55)
- `apps/api/src/referral/referral.controller.ts` (1–37)
- `apps/api/src/referral/referral.service.ts` (1–292)
- `apps/api/src/auth/auth.service.ts` (71–114, 255–305)
- `apps/mobile/src/app/join.tsx` (1–45)
- `apps/mobile/src/components/AuthForm.tsx` (23–65, 120–132)
- `apps/mobile/src/app/onboarding.tsx` (130–181, 224–238, 470–494)
- `apps/mobile/src/app/wallet/referral.tsx` (1–419)

---

## 2. Complete Deep-Link & Multi-Path Attribution Flow

```mermaid
flowchart TD
    L["Shared Link: https://testwise.duckdns.org/join?ref=TWXXXXXX"] --> P["PublicController GET /join (Web Landing) OR Deep Link /join"]
    P --> J["Mobile /join.tsx: Persist pending-referral in storage"]
    J --> U{"Authenticated & Onboarded?"}
    U -->|Not Logged In| R["/register (AuthForm pre-fills referralCode)"]
    R -->|"Submit Email Register"| B1["AuthService.register(): sets referredById + ref-welcome / ref-friend"]
    U -->|Logged In, Not Onboarded| O["/onboarding (Pre-fills referralCode + opens invite section)"]
    O -->|"Finish Onboarding"| B2["AuthService.onboard(): lockReferralGraph + ref-onboard-*"]
    U -->|Logged In & Onboarded| H["/wallet/referral (Pre-fills claimInput)"]
    H -->|"Tap Apply"| B3["POST /v1/referral/claim -> ref-signup-* + referrer push notif"]
```

---

## 3. Screen-by-Screen Student Experience

### 3.1 Web Fallback Landing (`PublicController.joinPage`, `public.controller.ts:29-55`)
- Visiting `https://testwise.duckdns.org/join?ref=TW...` outside the installed app serves a bilingual HTML invitation page displaying the referral code and Play Store / app deep-link CTA.

### 3.2 In-App Deep-Link Handler (`apps/mobile/src/app/join.tsx:11-44`)
- Sanitizes `ref` param against `/^[A-Z0-9]{2,20}$/i`.
- On **Continue**, saves `pending-referral` into async device storage (`L22`) and branches (`L23`):
  - Unauthenticated -> `/register`
  - Authenticated & `!user.onboarded` -> `/onboarding`
  - Authenticated & `user.onboarded` -> `/wallet/referral`

### 3.3 Signup (`AuthForm.tsx:31-65`) & Onboarding (`onboarding.tsx:176-238`)
- Both pre-hydrate `referralCode` from `storage.get('pending-referral')` and clear `pending-referral` upon successful API submission.
- **Google / Phone OTP Limitation (`AuthForm.tsx:73-85`):** Firebase Google/Phone sign-in (`loginWithFirebase`) does **not** pass `referralCode` during login creation; instead, those users inherit `pending-referral` automatically when arriving on `/onboarding` (Step 3 `Details` -> `Add an invite code`, which auto-expands `showReferral = true` at `onboarding.tsx:178` if `pending-referral` exists!).

### 3.4 Referral Hub (`/wallet/referral`, `wallet/referral.tsx:61-419`)
1. **Program Off State (`L126-135`):** If `!referral.settings.enabled || !wallet.settings.enabled`, shows empty state `"Referral off"`.
2. **Hero & Code Sharing (`L191-235`):**
   - Renders user's `TWXXXXXX` referral code (auto-generated on first `GET /v1/referral/stats` if missing, `referral.service.ts:35-45`).
   - **Copy** button (`Clipboard.setStringAsync`) & **Share** button (`Share.share` with `shareUrl = https://testwise.duckdns.org/join?ref=CODE`), tracked via `referral:copy` & `referral:share` funnel telemetry.
3. **3-Tier Network & Commission Cards (`L141-178, 238-309`):**
   - Displays `totalCoinsEarned`, INR equivalent (`totalPaiseEarned`), `totalFriends`, combined rate string (`3% + 2% + 1%`), and individual Tier A, Tier B, Tier C cards with friend counts and earned coins per tier.
4. **Manual Claim Section (`L312-346`):**
   - If already referred (`data.referredBy != null`): renders read-only badge `"Referred by <Name>"`.
   - If `referredBy == null`: renders `claimInput` (pre-filled from `pending-referral`) + **Apply** button (`POST /v1/referral/claim`, rate-limited `5 req / 60s`).
5. **Recent Commissions Ledger (`L371-394`):** Lists up to 20 recent `ReferralCommission` events (`Tier`, `percent`, `timestamp`, `+coinsAwarded`). *(Note: Signup referral bonuses appear in Wallet Transactions as `GAME_REWARD`, whereas `recentCommissions` only lists withdrawal commissions).*

---

## 4. Failure & Conflict Cases

- **Self-referral / Cyclic Graph:** Rejected cleanly (`BadRequestException` / `ConflictException` via `assertNoReferralCycle` on `onboard` & `claim`).
- **Already Claimed:** If user tries `/v1/referral/claim` after supplying a code at `/register` or `/onboarding`, API returns `409 ConflictException('You have already joined with a referral code')`.
- **Silent Suppression on Auto-Grants Off:** If `wallet.settings.automaticCoinGrantsEnabled === false`, `referredById` is still linked (`claim` returns `{ ok: true, bonusCoins: 0 }`) so tree structure succeeds even while bonus minting is paused.

---

## 5. Related Documents

- [REFERRAL-COMMISSIONS.md](../business/REFERRAL-COMMISSIONS.md)
- [REWARD-ECONOMICS.md](../business/REWARD-ECONOMICS.md)
- [MODULES-PAYMENTS-STORE-WALLET-REFERRAL.md](../backend/modules/MODULES-PAYMENTS-STORE-WALLET-REFERRAL.md)

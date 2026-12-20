# Frontend Route Audit — Wallet, Top-Up, Rewards & Referrals (7 of 50)

**Files Covered:** `wallet/index.tsx`, `wallet/guide.tsx`, `wallet/topup.tsx`, `wallet/rewards.tsx`, `wallet/reward/[id].tsx`, `wallet/redemptions.tsx`, `wallet/referral.tsx`

| Route File | Lines | Live Checks | Error/Loading | i18n | Findings |
|---|---|---|---|---|---|
| `apps/mobile/src/app/wallet/index.tsx` | 188 | `/wallet` at `320/390/768/1024/1440/1920` (`ready=true`, `h1=1`, `sub44=1`, `fcp=340–1020ms`) | `ErrorState` + `Loading` + `403` state | `useTranslation` | `FE-009` (**wrong** `referralSubtitle` copy `en.ts:1168`!), `FE-019`/`UX-008` (`pet-spotlight` border on balance card), `UX-001` (Twi hides `"Tier C: 1%"`), `UX-002` (`"My redemp..."` truncation), `UX-003` (flat brown `balanceGlow` in `Wallet.tsx:177`), `A11Y-002` (`TxnRow` green `2.54:1`, action icon `2.86:1`), `A11Y-006` (`sub44=1`) |
| `apps/mobile/src/app/wallet/guide.tsx` | 72 | `/wallet/guide` (`ready=true`, `h1=1`, `fcp=536ms`) | Static | `useTranslation` | Pass (clean read view, 0 a11y flags) |
| `apps/mobile/src/app/wallet/topup.tsx` | 242 | `/wallet/topup` (`ready=true`, `h1=1`, `fcp=392ms`) | `ErrorState` + `Loading` | `useTranslation` | `UX-001` (Twi overlaps sticky `"Choose a pack"` button in `student-wallet_topup-390.png`), `A11Y-002` (weak disabled button `3.17:1`) |
| `apps/mobile/src/app/wallet/rewards.tsx` | 109 | `/wallet/rewards` (`ready=true`, `h1=1`, `fcp=524ms`) | `ErrorState` + `Loading` | `useTranslation` | Pass (0 a11y/overflow/sub44 flags) |
| `apps/mobile/src/app/wallet/reward/[id].tsx` | 208 | `/wallet/reward/cmxvhv2jr009lmzbi3ysid3h9` (`ready=true`, `h1=1`, `sub44=2`, `fcp=376ms`) | `ErrorState` + `Loading` | `useTranslation` | `A11Y-006` (`sub44Targets: 2` — size selector pills likely `<44px`) |
| `apps/mobile/src/app/wallet/redemptions.tsx` | 123 | `/wallet/redemptions` (`ready=true`, `h1=1`, `fcp=432ms`) | `ErrorState` + `Loading` | `useTranslation` | Pass (clean empty state) |
| `apps/mobile/src/app/wallet/referral.tsx` | 411 | `/wallet/referral` (`ready=true`, `h1=1`, `fcp=340ms`) | `ErrorState` + `Loading` | `useTranslation` | Pass on layout/a11y; verify commission %, active tier copy matches `referral.settings` |

## Key Notes
- **`wallet/index.tsx`:** Fastest, most heavily tested wallet flow (all 6 viewports clean on overflow!), yet `student-wallet-390.png` revealed **6 distinct polish/copy/a11y bugs** simultaneously: flat brown `balanceGlow` disc (`Wallet.tsx:177`), `pet-spotlight` border clashes (`PetProvider.tsx:4339`), `"My redemp..."` truncation, Twi covering `"Tier C: 1%"`, copy-pasted onboarding referral subtitle (`en.ts:1168`), and `TxnRow`/action-icon contrast failures (`2.54:1` / `2.86:1`).
- **`wallet/topup.tsx`:** Clean pack cards (`student-wallet_topup-390.png`); fix floating Twi overlapping sticky bottom button and ensure Razorpay/MOCK checkout error copy is fully localized (`Checkout.tsx`).

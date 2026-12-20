# Frontend Route Audit — Orders, Settings, Privacy, Notifications & Support (9 of 50)

**Files Covered:** `orders/index.tsx`, `orders/[id].tsx`, `settings.tsx`, `privacy.tsx`, `notifications.tsx`, `notification-settings.tsx`, `support/index.tsx`, `support/new.tsx`, `support/[id].tsx`

| Route File | Lines | Live Check (`390px`) | Error/Loading | i18n | Findings |
|---|---|---|---|---|---|
| `apps/mobile/src/app/orders/index.tsx` | 62 | `/orders` (`ready=true`, `h1=1`, `fcp=2720ms`) | `ErrorState` + `Loading` | `useTranslation` | `FE-007` (FCP `2.72s`); clean empty state |
| `apps/mobile/src/app/orders/[id].tsx` | 220 | Not live-visited (no orders in seed) | `DetailState` | `useTranslation` | Verify receipt layout & refund status badge with seeded paid order |
| `apps/mobile/src/app/settings.tsx` | 350 | `/settings` (`ready=true`, `h1=1`, `fcp=352ms`) | `ErrorState` + `Loading` | `useTranslation` | Pass (0 a11y/overflow/sub44 flags); verify DOB lock & language toggle updates `<html lang>` (`A11Y-009`) |
| `apps/mobile/src/app/privacy.tsx` | 88 | `/privacy` (`ready=true`, `h1=1`, `fcp=1496ms`) | Local action state | `useTranslation` | Pass on UI/a11y; note backend `/v1/me/export` is unbounded (`API-002`) |
| `apps/mobile/src/app/notifications.tsx` | 101 | `/notifications` (`ready=true`, `h1=1`, `fcp=1400ms`) | `ErrorState` + `Loading` | `useTranslation` | Pass (0 a11y/overflow/sub44 flags) |
| `apps/mobile/src/app/notification-settings.tsx` | 81 | `/notification-settings` (`ready=true`, `h1=1`, `fcp=348ms`) | `ErrorState` + `Loading` | `useTranslation` | Pass (clean web-push explanation note) |
| `apps/mobile/src/app/support/index.tsx` | 102 | `/support` (`ready=true`, `h1=1`, `fcp=340ms`) | `ErrorState` + `Loading` | `useTranslation` | Pass (0 a11y/overflow/sub44 flags) |
| `apps/mobile/src/app/support/new.tsx` | 76 | `/support/new` (`ready=true`, `h1=1`, `fcp=568ms`) | Submit state | `useTranslation` | Pass (clean topic selector + labeled inputs) |
| `apps/mobile/src/app/support/[id].tsx` | 83 | Not live-visited (no tickets in seed) | `DetailState` | `useTranslation` | Verify reply thread & closed-ticket state with seeded ticket |

## Key Notes
- This group is the **cleanest area of the Student App**: 7 of 9 routes passed live `390×844` checks with **0 overflow, 0 console errors, 0 unlabeled inputs, 0 tiny/sub-44 targets, and `h1Count: 1`**.
- Only minor note: `/orders` FCP was `2.72s` (`FE-007`), and `settings.tsx` language toggle should update `<html lang>` dynamically (`A11Y-009`).
- Cross-check `orders/[id].tsx` and `support/[id].tsx` end-to-end once test fixtures include a paid order and an open support ticket.

---

## Student Route Coverage Accounting Check
- `app-shell-and-system.md`: **5** files
- `auth-and-onboarding.md`: **6** files
- `tabs-home-store-profile.md`: **4** files
- `tabs-arena-tests.md`: **2** files
- `duels-and-stake.md`: **6** files
- `exams-practice-mistakes.md`: **6** files
- `results-tournaments-series.md`: **5** files
- `wallet-and-rewards.md`: **7** files
- `orders-settings-support.md`: **9** files
- **Total: 50 / 50 `.tsx` route files under `apps/mobile/src/app/`** (100% explicitly accounted for).

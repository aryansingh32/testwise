# Frontend Route Audit — Auth & Onboarding Routes (6 of 50)

**Files Covered:** `(auth)/_layout.tsx`, `(auth)/intro.tsx`, `(auth)/login.tsx`, `(auth)/phone.tsx`, `(auth)/register.tsx`, `onboarding.tsx`

| Route File | Lines | Live Check (`390px`) | Error/Loading | i18n | Findings |
|---|---|---|---|---|---|
| `apps/mobile/src/app/(auth)/_layout.tsx` | 9 | Indirect | N/A | N/A | Pass (stack wrapper) |
| `apps/mobile/src/app/(auth)/intro.tsx` | 174 | `/intro` (`ready: true`, `h1=4`, `fcp=696ms`) | N/A | `useTranslation` | `A11Y-001` (`2.54–2.78:1` CTA), `A11Y-004` (`4` `<h1>`s), `FE-008` (fake names + scale claim), `UX-009` |
| `apps/mobile/src/app/(auth)/login.tsx` | 6 | `/login` (`ready: true`, `h1=1`, `tiny=1`, `sub44=1`, `fcp=336ms`) | Via `AuthForm` | Via `AuthForm` | `A11Y-005` (`AuthForm.tsx:159,179`), `A11Y-006` (`40×40` back btn) |
| `apps/mobile/src/app/(auth)/phone.tsx` | 93 | Not live-visited (code inspected) | Code review | `useTranslation` | Needs live OTP flow test; ensure `AuthForm` target sizes fixed |
| `apps/mobile/src/app/(auth)/register.tsx` | 6 | `/register` (`ready: true`, `h1=1`, `tiny=1`, `sub44=1`, `fcp=2092ms`) | Via `AuthForm` | Via `AuthForm` | `A11Y-005`, `A11Y-006`, `FE-007` (FCP 2.09s) |
| `apps/mobile/src/app/onboarding.tsx` | 592 | Not live-visited (user pre-onboarded) | `ErrorState` + `Loading` | `useTranslation` | Uses `Glow` (`onboarding.tsx:262-263`, verify native radial render — `UX-003`) |

## Key Notes
- **`(auth)/intro.tsx`:** Screenshot `student-intro-390.png` confirms severe contrast fail on line 152 (`variant="ghost"` missing `theme={arena}`, `#92400E` on `#050A1A`–`#0B1530` = `2.54–2.78:1`). Hardcodes `"Charmie K"`, `"Rohan D"`, `"Iram S"` (`intro.tsx:35-37`) and displays unverified `"thousands of students"` (`en.ts:35`). Wordmark + 3 slide headers emit `h1Count: 4`.
- **`(auth)/login.tsx` & `register.tsx`:** Both wrap `AuthForm.tsx` cleanly (`0` console errors, `0` unlabeled inputs, good visual spacing in `student-login-390.png`). Fix `AuthForm.tsx:159` (`hitSlop` inline link lacking `minHeight`) and `AuthForm.tsx:179` (`40×40` back button).
- **`onboarding.tsx`:** Has `ErrorState`, `Loading`, `usePetPage`, and `useTranslation`. Verify `Glow` orbs at lines 262–263 render softly on native iOS/Android as well as web.

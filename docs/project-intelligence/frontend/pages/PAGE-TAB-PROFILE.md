# Profile Tab Page (`(tabs)/profile.tsx`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Documents `apps/mobile/src/app/(tabs)/profile.tsx` (178 lines), its queries, navigation rows, feature flags, language switcher, and unused i18n keys (`FE-005`).

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/(tabs)/profile.tsx` | 178 | 1–178 |
| `apps/mobile/src/lib/session.tsx` | 196 | 154–184 |
| `apps/mobile/src/components/ui.tsx` | 378 | 259–276 |

---

## 2. Page Identity

- **Name:** `Profile`
- **Route:** `/profile`
- **Source File:** `apps/mobile/src/app/(tabs)/profile.tsx:1-178`
- **Parent Layout:** `TabsLayout` (`(tabs)/_layout.tsx:55`, always visible tab `t('tabs.profile')`)
- **Theme / Pet:** `light` theme; `usePetPage({ route: '/profile', pageKey: 'profile', scrollKey: 'profile' })` (`profile.tsx:44`); `usePetScrollContainer('profile', 0)` (`profile.tsx:45`).

---

## 3. Complete Visual Structure (Rendering Order)

1. **Dark Navy Hero Card (`profile.tsx:54-70`, `#0B1530`, `<PetAnchor id="profile.hero">`):**
   - `Avatar` (`name={user.displayName}`, `size={64}`, `ring={0}`) — **note:** always renders initials (`ui.tsx:259` ignores `uri`, `FE-006`).
   - Display name (`size={20}`, white, `accessibilityRole="header"`), audience summary (`Class N student` or `Exam aspirant`), and email (`rgba(255,255,255,0.7)`).
   - Right (only when `petAvailable`): `<PetAnchor id="profile.overview"><PetHelpButton dark /></PetAnchor>`.
2. **3-Card Metrics Strip (`profile.tsx:72-84`):**
   - Day streak (`user.streakDays`, `flame` icon)
   - XP (`user.xp`, `flash` icon)
   - Tests taken (`analytics.data?.testsTaken ?? '—'`, fetched from `GET /v1/me/analytics`, `document-text` icon)
   - *(Note: `en.ts:232-233` contains unused keys `profile.rating` and `profile.wins` that are not rendered here — `FE-005`.)*
3. **Target Exams Pill Group (`profile.tsx:86-97`, `<PetAnchor id="profile.exams">`):**
   - Conditionally rendered when `exams.data` (`GET /v1/catalog/exams`) matching `user.examIds` is non-empty (`mine.length > 0`).
4. **Progress Section (`profile.sectionProgress`, `profile.tsx:99-116`):**
   - **Performance (`/analysis`)** (`analytics-outline`, always shown)
   - **Wallet (`/wallet`)** (`wallet-outline`, shown only if `config?.['wallet.settings']?.enabled`)
   - **Refer & Earn (`/wallet/referral`)** (`people-outline`, shown only if `wallet.settings.enabled && wallet.settings.automaticCoinGrantsEnabled && referral.settings.enabled`)
   - **Payments & receipts (`/orders`)** (`receipt-outline`, always shown)
5. **Settings Section (`profile.sectionSettings`, `profile.tsx:118-148`):**
   - **App language inline toggle** (`language` icon + right `EN` / `हि` pill switch)
   - **Notification settings (`/notification-settings`)** (`notifications-outline`)
   - **Settings (`/settings`)** (`settings-outline`)
   - **Privacy & data (`/privacy`)** (`shield-checkmark-outline`)
6. **Help Section (`profile.sectionHelp`, `profile.tsx:150-154`):**
   - **Help & support (`/support`)** (`help-circle-outline`)
7. **Sign Out Card (`profile.tsx:156-160`, red `danger` style):**
   - **Sign out** (`log-out-outline`, omits chevron `<View />`)
8. **App Version Footer (`profile.tsx:161`):** `t('profile.version', { v: Constants.expoConfig?.version })` (`"0.1.0"` from `app.json:6`).

---

## 4. Interaction Tracing

| Control | Line | Condition | Handler & Effect |
| :--- | :--- | :--- | :--- |
| `PetHelpButton` | `66` | `petAvailable === true` | Opens Pet companion menu |
| Performance Row | `101` | Always shown | `router.push('/analysis')` |
| Wallet Row | `105` | `config?.['wallet.settings']?.enabled` | `router.push('/wallet')` |
| Referral Row | `110` | `wallet.enabled && automaticCoinGrantsEnabled && referral.enabled` | `router.push('/wallet/referral')` |
| Orders Row | `114` | Always shown | `router.push('/orders')` |
| App Language Row | `124-127` | Always shown | Toggles `EN <-> HI` via `setLanguage(next)` (`PATCH /v1/me/preferences` with optimistic UI + rollback + `Alert.alert` on error) |
| Notification Settings Row | `140` | Always shown | `router.push('/notification-settings')` |
| Settings Row | `143` | Always shown | `router.push('/settings')` |
| Privacy & Data Row | `146` | Always shown | `router.push('/privacy')` |
| Help & Support Row | `152` | Always shown | `router.push('/support')` |
| Sign out Row | `158` | Always shown | Calls `logout()` (`session.tsx:154-161`: best-effort `unregisterPush()` + `firebaseSignOut()`, `clearSession()` -> best-effort `/v1/auth/logout`, clears React Query cache & redirects to `/intro`) |

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)

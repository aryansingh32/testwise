# Notifications, Settings & Privacy Pages

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Exhaustive line-by-line inspection of `/notifications`, `/notification-settings`, `/settings`, and `/privacy`, covering push permission prompting, category filtering, DOB minor-protection gating, Companion/Pet privacy switches, GDPR data export (`Blob` download on web / `Share` on native), and account deletion ticket creation.

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/notifications.tsx` | 100 | 1–100 |
| `apps/mobile/src/app/notification-settings.tsx` | 80 | 1–80 |
| `apps/mobile/src/app/settings.tsx` | 349 | 1–349 |
| `apps/mobile/src/app/privacy.tsx` | 87 | 1–87 |

---

## 2. Notifications Inbox (`notifications.tsx`)

- **Page Identity:** `Notifications` (`notifications.tsx:19-100`), route `/notifications`, parent `SessionStack` (`STUDENT_ROUTES`), entry from `/home` top-right bell button (`home.tsx:753`). Pet: `usePetPage({ route: '/notifications', pageKey: 'notifications', scrollKey: 'notifications' })`, anchors `notifications.overview`, `notifications.settingsBtn`, `notifications.filters`, `notifications.list` (`:25, 42, 46, 60, 68`).
- **Data Flow & Side Effects (`:27-36`):**
  - `GET /v1/me/notifications` (`queryKey: ['notifications']`).
  - Side effect (`:32-36`): whenever `all` contains any item with `!n.read`, immediately fires `POST /v1/me/notifications/read` and invalidates `['home']` so the home badge clears on arrival.
- **Visual Structure & Interactions (`maxWidth: 760` centered):**
  1. `<Header>` (`:40-58`) with `<PetHelpButton />` + `44x44` Settings gear icon (`notifications.settingsBtn`) pushing `/notification-settings`.
  2. Category filter strip (`:59-66`, shown only when `> 1` distinct categories exist): `"All"` (`t('store.all')`) + chips from `CATEGORY_INFO[c].labelEn/Hi`.
  3. `<FlatList>` (`:69-90`) with pull-to-refresh: each item (`Pressable`, `:78`) calls `openLink(n.link)` (internal or external URL handler in `lib/links.ts`), highlights unread items with `#FFFBEB` background and amber dot. Empty state renders `<StateView icon="notifications-outline" title={t('notifications.empty')} />`.

---

## 3. Notification Preferences (`notification-settings.tsx`)

- **Page Identity:** `NotificationSettings` (`notification-settings.tsx:18-80`), route `/notification-settings`, entry from `/notifications` gear icon (`notifications.tsx:48`) or `/profile` (`profile.tsx:140`). Pet: `notification_settings`, scrollKey `'notification-settings'`, anchors `notification-settings.overview`, `notification-settings.systemPermission`, `notification-settings.toggles`.
- **Data Flow (`:25-34`):**
  - Fetches `GET /v1/me/notification-settings` and reads OS permission via `permissionStatus()`.
  - `toggle(p, value)` optimistically updates `['notification-settings']` cache and persists `PUT /v1/me/notification-settings` `{ categories: { [p.category]: value } }`, rolling back via `refetch()` on error.
- **Visual Structure & Interactions (`maxWidth: 560` centered):**
  1. Web notice card (`!pushSupported`, `:41`): `t('push.webNote')`.
  2. OS permission warning card (`pushSupported && system !== 'granted' && system !== 'unsupported'`, `:42-56`): either `"Enable"` (`registerForPush(true)` when `system === 'undetermined'`) or `"Open Settings"` (`Linking.openSettings()`).
  3. Category `<Switch>` card (`:57-70`): renders each preference's localized label/description, optional `"Always On"` note (`!p.mutable`), and `<Switch disabled={!p.mutable} />`.

---

## 4. Settings (`settings.tsx`)

### 4.1 Page Identity
- **Name:** `Settings` (`settings.tsx:32-349`)
- **Route:** `/settings`
- **Entry Points:** `/profile` (`profile.tsx:143`); DOB setup CTAs from `/wallet/topup` (`topup.tsx:151`) and `/wallet/reward/[id]` (`reward/[id].tsx:170`).
- **Pet Integration (`settings.tsx:38, 185, 187, 276, 280, 294`):** `usePetPage({ route: '/settings', pageKey: 'settings', scrollKey: 'settings' })`; anchors `settings.overview`, `settings.preferences`, `settings.saveButton`, `settings.language`, `settings.companionPrivacy`.

### 4.2 Data Flow & Form Logic
- **Account Profile & Age Policy (`:54-99`):**
  - Reads `user`, `config['policy.age']` (`adultAge ?? 18`, `minorRequiresGuardianConsent ?? true`).
  - `parseDobInfo(trimmed, adultAge)` (`:17-30`): validates strict `YYYY-MM-DD`, non-future calendar match (`d.toISOString().slice(0, 10) === trimmed`), and age in `[5, 100]`, computing `isMinor = age < adultAge`.
  - If `!user?.dateOfBirth` and `isEnteredMinor && minorRequiresConsent`, reveals guardian consent checkbox and blocks Save until checked (`:68-72, 245-271`).
  - `save()` (`:74-99`): `PATCH /v1/me/preferences` `{ displayName, dailyGoalQuestions, ...(dateOfBirth, guardianConsent) }`, calls `refreshUser()`, invalidates `['home']` and `['wallet']`, clears transient DOB inputs, displays `t('settings.saved')`.
- **Language Switcher (`:101-108, 280-291`):** Immediately invokes `setLanguage('EN' | 'HI')` (which updates session, i18next, and persists to backend).
- **Companion & Privacy Controls (`:46-52, 110-181, 294-332`):**
  - Queries `GET /v1/pet/me` (`queryKey: ['pet-me']`).
  - 6 optimistic toggles (`PUT /v1/pet/preferences` with single field `{ [key]: nextValue }`, reverting on failure):
    1. `Show Companion` -> stores `!v` in `hidden` (`:140-145`)
    2. `Quiet Mode` -> stores `v` in `paused` (`:147-152`)
    3. `Reduce Companion Motion` -> stores `v` in `reducedMotion` (`:154-159`)
    4. `Optional Promo Suggestions` -> stores `!v` in `promotionsDisabled` (`:161-166`)
    5. `Personalization Consent` -> `personalizationConsent` (`:168-173`)
    6. `Telemetry & Analytics Consent` -> `telemetryConsent` (`:175-180`)
  - *Note (`:141-180, 296-304`):* All Companion & Privacy strings use inline `L('...', '...')` bilingual literals rather than `i18next` keys in `en.ts`/`hi.ts`.

### 4.3 Visual Structure & Interactions (`maxWidth: 560` centered)
1. **Preferences Card (`:187-279`):** Name `<Input>`, daily target radio chips (`10`, `25`, `50`), read-only verified DOB card (`user.dateOfBirth` present) OR editable `YYYY-MM-DD` DOB `<Input>` + conditional minor guardian checkbox, inline status message, Save `<Button>` (`disabled` if `trimmedName.length < 2 || !hasChanges || dobBlocking`).
2. **Language Card (`:280-291`):** `English` and `हिन्दी` radio buttons.
3. **Companion & Privacy Card (`:294-332`):** Error retry row if `petMe.isError` + 6 `<Switch>` rows + inline `petError`.

---

## 5. Privacy (`privacy.tsx`)

- **Page Identity:** `Privacy` (`privacy.tsx:15-87`), route `/privacy`, entry from `/profile` (`profile.tsx:146`). Pet: `usePetPage({ route: '/privacy', pageKey: 'privacy', scrollKey: 'privacy' })`, anchors `privacy.overview`, `privacy.controls`.
- **Visual Structure & Interactions (`maxWidth: 560` centered):**
  1. **Export Data Card (`:73-77`):** `exportData()` (`:21-44`) calls `GET /v1/me/export`; on `Platform.OS === 'web'` creates a JSON `Blob` (`testwise-my-data.json`) and triggers `<a download>` click + `URL.revokeObjectURL` after `1000ms`; on native calls `Share.share({ message: json, title: 'testwise-my-data.json' })`.
  2. **Delete Account Card (`:78-82`):** `requestDelete()` (`:46-66`) shows destructive `Alert` confirm -> `POST /v1/me/delete-request {}` -> shows confirmation alert -> navigates `router.push('/support/[id]')` with returned `r.ticketId`.

---

## 6. Verification Status & Known Limitations

- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**) — All 4 files inspected completely line-by-line (`616` lines total).
- **Known Limitations:**
  - `settings.tsx:141-180, 296-304`: 15 Companion & Privacy labels/descriptions/errors bypass `i18next` (`en.ts`/`hi.ts`) via inline `L(...)` strings.
  - `notifications.tsx:32-36`: Marks ALL notifications read automatically on fetch whenever any unread notification exists (`all?.some((n) => !n.read)`), rendering the `notifications.markAll` key in `en.ts:563` unused.
  - `settings.tsx:39-41`: `goal` and `name` initial states capture `user` at mount without syncing if `refreshUser()` updates externally while unmounted/backgrounded (low impact since `save()` updates same fields).

## 7. Related Documents
- [Tab: Profile](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-TAB-PROFILE.md)
- [Wallet, Top-Up, Rewards & Referral Pages](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-WALLET-AND-REWARDS.md)
- [Orders & Support Pages](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-ORDERS-AND-SUPPORT.md)
- [Localization Analysis](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/LOCALIZATION.md)

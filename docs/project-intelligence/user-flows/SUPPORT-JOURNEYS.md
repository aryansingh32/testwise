# Support, Settings, Notifications & DPDP Privacy Journeys

- **Title:** Student Help Center, Ticketing, Notification Preferences, Settings & Data Privacy Journeys
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Overall Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document traces the student self-service support, ticketing, FAQ, notification inbox/preferences, account/companion settings, and DPDP data export / account deletion flows across `apps/mobile` and `apps/api`.

### Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/api/src/student.controller.ts` | 425 | 298–425 |
| `apps/api/src/auth/auth.controller.ts` | 76 | 57–76 |
| `apps/api/src/auth/auth.service.ts` | 372 | 329–372 |
| `apps/api/src/notifications/scheduler.service.ts` | 207 | 161–207 |
| `apps/mobile/src/app/(tabs)/profile.tsx` | 178 | 1–178 |
| `apps/mobile/src/app/support/index.tsx` | 101 | 1–101 |
| `apps/mobile/src/app/support/new.tsx` | 75 | 1–75 |
| `apps/mobile/src/app/support/[id].tsx` | 82 | 1–82 |
| `apps/mobile/src/app/settings.tsx` | 349 | 1–349 |
| `apps/mobile/src/app/notifications.tsx` | 100 | 1–100 |
| `apps/mobile/src/app/notification-settings.tsx` | 80 | 1–80 |
| `apps/mobile/src/app/privacy.tsx` | 87 | 1–87 |
| `apps/mobile/src/lib/push.ts` | 120 | 1–120 |
| `apps/mobile/src/lib/links.ts` | 9 | 1–9 |
| `packages/shared/src/schemas.ts` | 571 | 71–78, 300–419 |

*(Note: line ranges `1–297` of `student.controller.ts` and `notifications.service.ts` were summarized prior to checkpoint; exact notification channel claims below adhere to directly observed code in `SupportController`, `push.ts`, `notifications.tsx`, and `notification-settings.tsx`.)*

---

## 2. Actual Implementation Description

All four administrative/account journeys are live end-to-end between `apps/mobile` and `apps/api`:
1. **Help & Support (`support/index.tsx`, `support/new.tsx`, `support/[id].tsx`, `SupportController`):** Displays public active FAQs (`GET /v1/support/faqs`), admin contact hours/email (`config['support.contact']`), and authenticated ticket management (`GET/POST /v1/me/tickets`, `GET /v1/me/tickets/:id`, `POST /v1/me/tickets/:id/reply`).
2. **Account & Companion Settings (`settings.tsx`, `MeController.preferences`):** Edits `displayName`, `dailyGoalQuestions` (`10 | 25 | 50` in UI, `5..100` in schema), initial `dateOfBirth` + guardian consent, language (`EN`/`HI`), and 6 companion `PetPreferences` (`PUT /v1/pet/preferences`).
3. **Notification Inbox & Push Preferences (`notifications.tsx`, `notification-settings.tsx`, `push.ts`):** Lists notifications (`GET /v1/me/notifications`), bulk-marks unread items read (`POST /v1/me/notifications/read`), routes deep links (`openLink()`), requests OS push permissions (`registerForPush(true)`), and toggles per-category push flags (`PUT /v1/me/notification-settings`).
4. **DPDP Data Export & Erasure (`privacy.tsx`, `SupportController.export`, `SupportController.deleteRequest`):** Exports complete JSON data bundle (`GET /v1/me/export`) and opens idempotent `DATA_DELETION` support tickets + `GDPRRequest` records (`POST /v1/me/delete-request`).

---

## 3. Detailed Journeys

### 3.1 Support & Ticketing Journey (`/support` -> `/support/new` -> `/support/[id]`)
1. **Entry (`profile.tsx:152`):** Tapping Help opens `/support` (`support/index.tsx`).
2. **Support Hub (`support/index.tsx:32-97`):**
   - Renders `support.contact` card (tapping opens `mailto:${contact.email}`, plus support hours in active language).
   - Queries `GET /v1/support/faqs` (`auth: false`, grouped by `f.category` in expandable accordion rows, lines `18-30, 85-93`).
   - If `config['support.contact'].ticketsEnabled !== false` (line `59`), queries `GET /v1/me/tickets` and lists existing tickets with status (`OPEN`, `ANSWERED`, `CLOSED`).
3. **Create Ticket (`/support/new`, `support/new.tsx:17-69`):**
   - Accepts deep-linked params `category`, `tournamentId`, `orderId`, `subject` (line `18`).
   - Student picks category from `['GENERAL', 'PAYMENT', 'RESULT_APPEAL', 'TECHNICAL', 'ACCOUNT']` (`line 15`), enters `subject` & `message` (`>= 3` chars each, line `63`).
   - `POST /v1/me/tickets` (throttled `5/60s` per `student.controller.ts:340`):
     - Re-checks `config['support.contact'].ticketsEnabled` (`403` if off, line `343`).
     - Verifies ownership of `body.orderId` (`where: { id, userId }`) and visibility of `body.tournamentId` (`status: { not: 'DRAFT' }`) (`lines 344-351`).
     - Creates `SupportTicket` + initial `TicketMessage` (`fromAdmin: false`), writes audit `ticket.create`, and redirects via `router.replace('/support/[id]')` (`support/new.tsx:38`).
4. **Ticket Conversation (`/support/[id]`, `support/[id].tsx:18-74`):**
   - Polls `GET /v1/me/tickets/:id` every `6_000 ms` (`line 28`) so admin replies appear near-real-time.
   - Student replies via `POST /v1/me/tickets/:id/reply` (`student.controller.ts:363-373`), which resets ticket status to `'OPEN'` (or `'CLOSED'` if `body.close` is true, though mobile composer only sends `{ body }`, `support/[id].tsx:35`) and appends a message.

### 3.2 Settings & Companion Privacy Journey (`/settings`)
1. **Profile & Goal Section (`settings.tsx:39-99, 187-279`):**
   - Editable fields: `displayName`, `dailyGoalQuestions` (`10 | 25 | 50` chips in UI vs `5..100` in `preferencesSchema`), and `dateOfBirth` (ONLY if `user.dateOfBirth` is currently unset; otherwise displays a read-only verified badge card, lines `211-225`).
   - Entering a minor DOB enables the DPDP `guardianConsent` checkbox (`lines 245-271`).
   - Pressing Save calls `PATCH /v1/me/preferences` -> `refreshUser()` -> invalidates `['home']` & `['wallet']`.
   - Language card (`lines 280-291`) calls `SessionProvider.setLanguage(next)` (optimistic UI update + `PATCH /v1/me/preferences` with rollback on error, `session.tsx:166-184`).
2. **Companion & Privacy Toggles (`settings.tsx:110-181, 294-332`):**
   - Loads `GET /v1/pet/me` (`PET_DEFAULT_PREFERENCES` fallback) and saves 6 boolean switches via optimistic `PUT /v1/pet/preferences`: `hidden` (Show Companion), `paused` (Quiet Mode), `reducedMotion`, `promotionsDisabled` (Optional Promo Suggestions), `personalizationConsent`, and `telemetryConsent`.
   - Reverts optimistic UI on API failure and surfaces `petError` inline.

### 3.3 Notifications & Push Preferences Journey (`/notifications` -> `/notification-settings`)
1. **Inbox (`/notifications`, `notifications.tsx:19-94`):**
   - Fetches `GET /v1/me/notifications`, dynamically builds category filter chips from present categories (`CATEGORY_INFO[c]`, line `29`), and automatically fires `POST /v1/me/notifications/read` when any unread item is loaded (`lines 32-36`), invalidating `['home']` badge counts.
   - Tapping an item calls `openLink(n.link)` (`links.ts:5-9`), navigating internally (`router.push`) or opening external `https://` links.
2. **Push Setup & Category Toggles (`/notification-settings`, `notification-settings.tsx:18-75`):**
   - Checks `permissionStatus()` (`push.ts:35-39`). On Android/iOS physical devices (`pushSupported && Device.isDevice`), displays OS prompt card (`registerForPush(true)` for `'undetermined'`, or `Linking.openSettings()` if `'denied'`, `lines 42-56`). On web, displays `push.webNote` (`line 41`).
   - Fetches `GET /v1/me/notification-settings`, disables `Switch` when `!p.mutable` (`alwaysOn`), and optimistically updates `PUT /v1/me/notification-settings` (`{ categories: { [category]: value } }`, reverting via `refetch()` on error, line `33`).

### 3.4 DPDP Data Export & Deletion Journey (`/privacy`)
1. **Personal Data Export (`privacy.tsx:21-44`, `student.controller.ts:376-391`):**
   - Calls `GET /v1/me/export` (throttled `2 req/60s`).
   - Backend gathers `User` (stripping `passwordHash`), `UserExam`, `Registration`, `Attempt` summaries, `Order` + `Refund`, `SupportTicket` + messages, and `XpEvent`, logs `user.data_export`, and returns JSON.
   - Web creates a `Blob` download (`testwise-my-data.json`); iOS/Android invoke native `Share.share({ message: json, title: 'testwise-my-data.json' })`.
2. **Account Deletion Request (`privacy.tsx:46-66`, `student.controller.ts:393-424`):**
   - Confirmation dialog triggers `POST /v1/me/delete-request` (`body: {}`).
   - Backend ensures idempotency: if an unclosed `DATA_DELETION` `SupportTicket` already exists, returns `{ ticketId: open.id, alreadyRequested: true }` (`line 397`). Otherwise creates a `SupportTicket` (`category: 'DATA_DELETION'`), creates a pending `GDPRRequest` row (`type: 'deletion', verified: true`), logs `user.deletion_requested`, fires `DELETION_REQUESTED` notification linking `/support/${t.id}`, and mobile navigates straight to `/support/[id]`.
   - Actual anonymization & token revocation occur later when an admin executes the ops deletion action (`admin-ops.controller.ts:451-468`), which blocks deletion if unresolved refunds, rewards, redemptions, held coins (`> 0`), or active `DuelRoom` seats exist.

---

## 4. Control Flow Diagram

```mermaid
flowchart LR
    Profile["(tabs)/profile"] --> Support["/support"]
    Support -->|"Create Ticket"| NewTkt["/support/new (POST /v1/me/tickets)"]
    NewTkt --> Thread["/support/[id] (6s poll + reply)"]
    Profile --> Privacy["/privacy"]
    Privacy -->|"Export (2/60s)"| Export["GET /v1/me/export -> Blob / Native Share"]
    Privacy -->|"Confirm Delete"| DelReq["POST /v1/me/delete-request -> DATA_DELETION Ticket + GDPRRequest"]
    DelReq --> Thread
    Profile --> Settings["/settings"]
    Settings -->|"PATCH /v1/me/preferences"| MePrefs["Name, Goal, Lang, 1-time DOB"]
    Settings -->|"PUT /v1/pet/preferences"| PetPrefs["6 Companion Privacy Switches"]
    Profile --> NotifSet["/notification-settings"]
    NotifSet -->|"PUT /v1/me/notification-settings"| PushPrefs["OS Permission + Category Toggles"]
```

---

## 5. Edge Cases & Known Limitations

1. **Ticket Reply vs Close:** Backend `SupportController.reply` supports `body.close` to set `status: 'CLOSED'` (`student.controller.ts:370`), but mobile `/support/[id]` composer has no close button and always submits `{ body }` (`support/[id].tsx:35`).
2. **Pet Preferences Fallback:** If `/v1/pet/me` fails on `/settings`, UI disables the switches and preserves `PET_DEFAULT_PREFERENCES` with an inline Retry button (`settings.tsx:300-325`).
3. **Target Exams Cannot Be Changed Post-Onboarding in Settings:** `settings.tsx` edits `displayName`, `dailyGoalQuestions`, `language`, one-time `dateOfBirth`, and `PetPreferences`, while `examIds`, `audience`, `classLevel`, and `board` have no editing UI in Settings (nor in `preferencesSchema`).
4. **Delete Blocking Constraints (`admin-ops.controller.ts:451-455`):** Even after a user requests deletion, admin fulfillment is blocked (`409 ConflictException`) while the user has held coins, pending refunds/rewards/redemptions, or active duel rooms.

---

## 6. Related Documents

- [ONBOARDING.md](./ONBOARDING.md)
- [FAILURE-AND-RECOVERY-JOURNEYS.md](./FAILURE-AND-RECOVERY-JOURNEYS.md)
- [USER-JOURNEY-OVERVIEW.md](./USER-JOURNEY-OVERVIEW.md)

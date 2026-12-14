# Admin Page: Notifications Console (`NotificationsPage`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present; investigation strictly read-only on application code)

---

## 1. Scope & Investigation Methodology

Line-by-line inspection of [`Notifications.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Notifications.tsx) (`/notifications` and legacy alias `/announcements`), [`AdminNotificationsController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notifications/notifications.controller.ts#L60-L192), [`CampaignsService`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notifications/campaigns.service.ts), [`NotificationsService`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notifications/notifications.service.ts), [`NotificationScheduler`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notifications/scheduler.service.ts), and [`PushWorker`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/notifications/push.worker.ts).

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Line Ranges | Symbols Covered |
| :--- | :---: | :--- | :--- |
| `apps/admin/src/pages/Notifications.tsx` | 355 | `1-355` (full) | `NotificationsPage`, `Compose`, `Campaigns`, `Templates`, `Deliveries`, `Setup` |
| `apps/api/src/notifications/notifications.controller.ts` | 192 | `1-192` (full) | `MeNotificationsController`, `AdminNotificationsController` |
| `apps/api/src/notifications/campaigns.service.ts` | 160 | `1-160` (full) | `CampaignsService` (`resolveUsers`, `preview`, `create`, `dispatch`, `cancel`, `list`) |
| `apps/api/src/notifications/notifications.service.ts` | 244 | `1-244` (full) | `NotificationsService` (`template`, `event`, `eventToUsers`, `eventToTournament`, `writeForUsers`, `writeBroadcast`, `deliverAt`) |
| `apps/api/src/notifications/scheduler.service.ts` | 207 | `1-207` (full) | `NotificationScheduler` (`tick`, `campaignsDue`, reminders, `ReminderLog`) |
| `apps/api/src/notifications/push.worker.ts` | 160 | `1-160` (full) | `PushWorker` (`tick`, `process` via FCM/APNs, preferences, daily caps) |

---

## 3. Routes & Multi-Permission Model

- **Routes:** `/notifications` (sidebar `App & Growth -> Notifications`) and `/announcements` (`LEGACY` route alias in `main.tsx:127`, renders identical `NotificationsPage`).
- **Permissions (`Layout.tsx:109, 158`, `Notifications.tsx:17-21, 45-47`):**
  - **View (`status`, `templates`, `campaigns`, `deliveries`):** `support.read` (`SUPER_ADMIN`, `OPERATIONS`, `FRAUD`, `FINANCE`, `SUPPORT`).
  - **Mutations (`preview`, `campaigns`, `cancel`, `templates PUT/DELETE`, `test push`):** `notify.send` (`SUPER_ADMIN`, `OPERATIONS`). When `notify.send` is absent, a read-only amber banner renders at top (`Notifications.tsx:17-21`).
  - **Optional Compose Selectors:** Fetching Exam list (`EXAM` audience) gates cleanly on `can('content.read')` (`Notifications.tsx:46, 115`), and Tournament list (`TOURNAMENT` audience) gates on `can('tournament.read')` (`Notifications.tsx:47`).

---

## 4. Five Workspace Tabs (`Notifications.tsx:26-39`)

| Tab | Controls & Actions | Backend APIs & Runtime Execution | Status / Confidence |
| :--- | :--- | :--- | :--- |
| **`compose`** (`:43-191`) | Audience (`USERS` w/ CSV upload, `TOURNAMENT`, `EXAM`, `SEGMENT` [School/Exam, classes 6-12, inactiveDays], `ALL`), `category` (`CATEGORY_INFO`), EN/HI title & body, optional deep link (`link`), `push`/`inbox` toggles, immediate or scheduled `sendAt`, EN+HI phone preview, `Check audience`, `Send now` / `Schedule`. | `POST /v1/admin/notifications/campaigns/preview` & `POST .../campaigns`. Immediately dispatches if `sendAt <= now`, otherwise picked up by `NotificationScheduler` every 30s (`scheduler.service.ts:45, 70, 85-88`). | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`campaigns`** (`:198-223`) | Polls every **5s** for `NotificationCampaign` rows (`take: 100`) showing status (`SENT \| SENDING \| SCHEDULED \| CANCELLED \| FAILED`), `targetCount`, `pushSent / pushFailed / pushSkipped / pushPending`, `opened`, and `Cancel` on `SCHEDULED`. | `GET /v1/admin/notifications/campaigns`, `POST .../campaigns/:id/cancel` (`ConflictException` if no longer `SCHEDULED`). | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`templates`** (`:227-281`) | Filters automatic event templates (`NOTIFICATION_EVENTS`) by category; toggle `enabled` inline, edit bilingual `titleEn/Hi`, `bodyEn/Hi`, `push`, `inbox` with `{{var}}` documentation, or `Reset to default` (`customised` overrides). | `GET/PUT/DELETE /v1/admin/notifications/templates(/:key)`. Calls `notifications.invalidateTemplates()` immediately (30s local TTL otherwise, `notifications.service.ts:48-55`). | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`deliveries`** (`:283-315`) | Polls every **5s**; filters `PushDelivery` log (`take: 200`) by `status` (`SENT \| FAILED \| INVALID_TOKEN \| SKIPPED`) and student email/ID (`userRef`). | `GET /v1/admin/notifications/deliveries`. Reflects `PushWorker` execution including invalid-token deactivation (`push.worker.ts:142`). | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |
| **`setup`** (`:317-355`) | Polls every **10s** for `FCM` & `APNS` readiness (`configHint`), registered device counts, queue backlog (`pending`, `failedJobs`), 24h counters, and `Send a test push` (`userRef`). | `GET /v1/admin/notifications/status`, `POST /v1/admin/notifications/test`. (`GET /v1/admin/notifications/jobs` exists at `notifications.controller.ts:183-191` for raw `PushOutbox` inspection, unused in UI). | `IMPLEMENTED_SOURCE_VERIFIED` (`HIGH`) |

---

## 5. Runtime Delivery Pipeline

```mermaid
flowchart LR
    Adm["Compose / Auto Event"] --> Cmp["CampaignsService / NotificationsService"]
    Cmp --> Inbox["Notification row (inbox: true -> visible via /v1/me inbox)"]
    Cmp -->|push: true| Outbox["PushOutbox (deliverAt respects PROMOTIONS IST quiet hours)"]
    Sched["NotificationScheduler (30s Redis-locked tick)"] -->|"Reads notifications.schedule AppConfig"| Cmp
    Worker["PushWorker (2s Redis-locked tick)"] --> Outbox
    Worker -->|"Checks NotificationSetting opt-outs + maxPromotionsPerDay"| Send["FCM / APNs (or SKIPPED if unconfigured)"]
    Send --> Delivery["PushDelivery audit rows + auto-disable INVALID_TOKEN PushDevices"]
```

---

## 6. Edge Cases & Known Gaps

- **`/announcements` Alias (`LEGACY`, Confidence: `HIGH`):** Route `/announcements` (`main.tsx:127`) renders `<NotificationsPage />` without a sidebar item, leaving navigation unhighlighted when opened directly.
- **`SUPPORT` Role Read-Only Constraints:** `SUPPORT` can open `/notifications` (`support.read`), inspect delivery logs, and view status, while Exam dropdown options in `Compose` remain disabled without `content.read` (`Notifications.tsx:115`), and all write controls are hidden without `notify.send`.
- **Single-Node Template Cache on Other Replicas (`notifications.service.ts:48-59`):** Calling `invalidateTemplates()` clears `this.cache` on the handling API container (`api1` or `api2`), whereas the peer container retains its template cache for up to `30s`.

---

## 7. Related Documents

- [USER-MANAGEMENT.md](../USER-MANAGEMENT.md)
- [FEATURE-FLAGS-AND-CONFIGURATION.md](../FEATURE-FLAGS-AND-CONFIGURATION.md)
- [COMPLETE-ADMIN-ROUTES.md](../COMPLETE-ADMIN-ROUTES.md)
- [ADMIN-PERMISSIONS.md](../ADMIN-PERMISSIONS.md)

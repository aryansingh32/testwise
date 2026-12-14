# Admin Page: Support Tickets & FAQs (`SupportPage`, `TicketPage`)

- **Investigation Date:** 2026-12-11
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty working tree (uncommitted local modifications present; investigation strictly read-only on application code)

---

## 1. Scope & Investigation Methodology

Line-by-line inspection of all 219 lines of [`Support.tsx`](file:///home/unknown/Desktop/projects/testwise/apps/admin/src/pages/Support.tsx) (`SupportPage` at `/support` and `TicketPage` at `/support/tickets/:id`) and [`AdminSupportController`](file:///home/unknown/Desktop/projects/testwise/apps/api/src/admin/admin-ops.controller.ts#L398-L500).

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Line Ranges | Symbols Covered |
| :--- | :---: | :--- | :--- |
| `apps/admin/src/pages/Support.tsx` | 219 | `1-219` (full) | `SupportPage`, `Tickets`, `TicketPage`, `Faqs`, `FaqForm` |
| `apps/api/src/admin/admin-ops.controller.ts` | 500 | `398-500` | `AdminSupportController` (`tickets`, `ticket`, `reply`, `deleteUser`, `faqs`, `createFaq`, `updateFaq`, `deleteFaq`) |

---

## 3. Permissions & Navigation

- **Routes:** `/support` (`SupportPage`), `/support/tickets/:id` (`TicketPage`).
- **RBAC:**
  - Read (`support.read` — `SUPER_ADMIN`, `OPERATIONS`, `FRAUD`, `FINANCE`, `SUPPORT`): views ticket queue, ticket messages, and FAQ list.
  - Reply & FAQ CRUD (`support.write` — `SUPER_ADMIN`, `OPERATIONS`, `SUPPORT`): gates `Reply` / `Reply & close` and FAQ create/edit/delete (`Support.tsx:112, 165, 180`).
  - Account Anonymization (`users.write` — `SUPER_ADMIN`, `FRAUD`): `TicketPage` shows the `Account deletion` card **only** when `t.category === 'DATA_DELETION' && can('users.write')` (`Support.tsx:131`, backed by `@RequirePermission(Permission.USERS_WRITE)` on `POST /v1/admin/support/users/:userId/delete`, `admin-ops.controller.ts:441-442`). Notice `SUPPORT` and `OPERATIONS` have `support.write` without `users.write`, so they cannot execute GDPR deletion directly from the ticket view.

---

## 4. Detailed Functionality

### 4.1 `SupportPage` (`/support`)
- **`Tickets` Tab (`Support.tsx:29-68`):**
  - Filter by `status` (defaults to `OPEN`; `OPEN | ANSWERED | CLOSED | ""`) and `category` (`GENERAL | PAYMENT | RESULT_APPEAL | TECHNICAL | ACCOUNT | DATA_DELETION`).
  - Calls `GET /v1/admin/support/tickets` (`take: 30` via `page(p, '30')`, ordered by `updatedAt desc`).
  - Clicking ticket subject navigates to `/support/tickets/:id`.
- **`FAQs` Tab (`Support.tsx:158-219`):**
  - Calls `GET /v1/admin/support/faqs`; supports creating/editing bilingual EN/HI FAQs (`category`, `sortOrder`, `questionEn` min 3 chars, `questionHi`, `answerEn` min 3 chars, `answerHi`, `active`) via `POST/PUT/DELETE /v1/admin/support/faqs(/:id)`.
  - Consumed immediately by student public/support FAQ endpoints (`SupportController`).

### 4.2 `TicketPage` (`/support/tickets/:id`, `Support.tsx:70-154`)
- Fetches `GET /v1/admin/support/tickets/:id` (`user`, chronological `messages`, optional `orderId` and `tournamentId`).
- **Reply / Close (`:112-121`):** `POST /v1/admin/support/tickets/:id/reply` (`{ body, close }`):
  - Appends admin message, sets ticket status to `CLOSED` or `ANSWERED`, sends `SUPPORT_REPLY` notification (`admin-ops.controller.ts:434-436`), and logs `ticket.reply` in `AuditEvent`.
- **Cross-Entity Links (`:124-130`):** Quick links to `/users?q=...` (Student profile), `/finance/orders/:orderId` (if attached), and `/tournaments/:tournamentId/results` (if attached).
- **GDPR / Account Deletion Card (`:131-149`):**
  - Renders when `t.category === 'DATA_DELETION' && can('users.write')` (requires reason >= 3 chars + `window.confirm`).
  - Calls `POST /v1/admin/support/users/:userId/delete`: checks 5 active-obligation blockers (`pendingRefunds`, `pendingRewards`, `pendingRedemptions`, `wallet.held > 0`, `activeDuelRooms`), throwing `409 ConflictException` if any exist (`admin-ops.controller.ts:446-455`).
  - Otherwise anonymizes `User` (`email/passwordHash/phone/firebaseUid/avatarUrl/dateOfBirth = null`, `displayName = 'Deleted user'`, `status = 'SUSPENDED'`, `deletedAt = now`), revokes all refresh tokens, closes `DATA_DELETION` tickets, stamps `VisitorSession.endedAt`, writes Redis revocation (`revoked:user:{userId}` + `user:invalidated`), and logs `user.deleted` while preserving financial/result ledger rows.

---

## 5. Verification Status & Related Documents

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence:** `HIGH`).
- **Related Documents:** [USERS.md](./USERS.md), [DATA-EXPORT.md](./DATA-EXPORT.md), [USER-MANAGEMENT.md](../USER-MANAGEMENT.md)

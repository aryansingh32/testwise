# Page Doc: Paid Duels Panel (`PaidDuels.tsx`)

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Full line-by-line audit of `apps/admin/src/pages/PaidDuels.tsx`, its embedding inside `Duels.tsx`, and `AdminPaidDuelsController` in `apps/api/src/duels/duels.controller.ts`.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/pages/PaidDuels.tsx` | 158 | 1-158 |
| `apps/admin/src/pages/Duels.tsx` | 231 | 8, 90 |
| `apps/admin/src/main.tsx` | 164 | 1-164 (route check) |
| `apps/api/src/duels/duels.controller.ts` | 163 | 133-163 |

---

## 3. Actual Implementation & Controls

**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`

- **Mount Location (Important Route Note)**: Despite residing in `apps/admin/src/pages/PaidDuels.tsx`, `PaidDuelsPanel` is **NOT** lazy-loaded or given its own `<Route>` in `main.tsx`. It is embedded directly inside `DuelsPage` (`Duels.tsx:8,90`) under the default `'coin'` tab at `/duels`.
- **Permissions**: Reads `/v1/admin/paid-duels` (`TOURNAMENT_READ`, polled every 10s); mutations (`POST /v1/admin/paid-duels`, `PATCH /:id`, `POST /rooms/:id/cancel`) require `TOURNAMENT_WRITE` (`SUPER_ADMIN`, `OPERATIONS`).
- **UI Controls (`PaidDuels.tsx:28-158`)**:
  1. **Escrow & Activity Summary (`:31-35`)**: Computes aggregate `Coins in escrow`, `Platform fees kept`, `Duels in play`, `Players waiting` across fetched offers.
  2. **Offer Batch List & Lifecycle Controls (`:45-68`)**:
     - `Go live` (`status: 'LIVE'`), `Pause` (`status: 'PAUSED'`), `+10 rooms` (`{ addRooms: 10 }`), `Close` (`status: 'CLOSED'` after browser `confirm()`), and `Rooms` drawer toggle.
  3. **Per-Room Inspection & Refund Cancellation (`:69-82`)**: Expands `o.rooms[]` cards showing `Room seq`, status badge (`OPEN | WAITING | MATCHED | ACTIVE | FINISHED | CANCELLED`), players, winner, and `"Cancel & refund"` (`POST /v1/admin/paid-duels/rooms/:id/cancel`, enabled for non-OPEN active rooms).
  4. **Create Coin Duels Modal (`:99-158`)**: Configures `titleEn/Hi`, `entryCoins` (`>= 1`), `prizeCoins` (`0 .. 2*entryCoins`, with quick `75% of pool` and `100% (no fee)` presets), `rooms` (`1..200`), `questionCount` (`3..15`), `secondsPerQuestion` (`5..90`), optional `examId`, `AudiencePicker` eligibility, and initial `LIVE | DRAFT` toggle.

---

## 4. Edge Cases

- Global activation depends on **both** `duels.paid.enabled === true` AND `wallet.settings.enabled === true` (`paid-duels.service.ts:86` + Settings UI hint at `PaidDuels.tsx:41`).
- Room-level cancellation requires `confirm()` and only shows when `r.status !== 'OPEN'` (`:76`).

---

## 5. Related Documents

- [DUELS.md](./DUELS.md)
- [COMPLETE-ADMIN-ROUTES.md](../COMPLETE-ADMIN-ROUTES.md)
- [COMPETITION-MANAGEMENT.md](../COMPETITION-MANAGEMENT.md)

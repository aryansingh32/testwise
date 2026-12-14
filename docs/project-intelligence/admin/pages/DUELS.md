# Page Doc: Duels & Bots (`Duels.tsx` & `PaidBotControls.tsx`)

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Full line-by-line review of `apps/admin/src/pages/Duels.tsx`, `apps/admin/src/components/PaidBotControls.tsx`, `apps/api/src/duels/duels.controller.ts`, `duels.service.ts`, and `duels.gateway.ts`.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/pages/Duels.tsx` | 231 | 1-231 |
| `apps/admin/src/components/PaidBotControls.tsx` | 655 | 1-655 |
| `apps/api/src/duels/duels.controller.ts` | 163 | 64-163 |
| `apps/api/src/duels/duels.service.ts` | 405 | 375-405 *(plus full 1-405 prior inspection)* |
| `apps/api/src/duels/duels.gateway.ts` | 892 | 575-660 *(plus full 1-892 prior inspection)* |

---

## 3. Actual Implementation & Controls

**Status**: `PARTIALLY_IMPLEMENTED` · **Confidence**: `HIGH`

- **Route & Multi-Permission Model**: `/duels` (UI route & sidebar require `tournament.read`; embedded `PaidBotControls` renders only if `can('config.read')`, `:85`; bot mutations & `duels.bots` / `duels.paid` saves require `config.write`; paid offer mutations inside `PaidDuelsPanel` require `tournament.write`).
- **Header Deep Links (`Duels.tsx:66-72`)**: Quick links to `/settings#duels.paid`, `/settings#duels.settings`, `/settings#duels.bots` (if `can('config.read')`).
- **Always-Visible `PaidBotControls` (`PaidBotControls.tsx:43-655`)**: Rendered above the tab switcher regardless of whether `'coin'` or `'free'` tab is active (`Duels.tsx:85-89`). Manages two `AppConfig` keys with independent `expectedVersion` conflict detection:
  1. **`duels.bots` via `GET/PATCH /v1/admin/duels/bot-config`**: Master `paidEnabled` toggle, `paidFrequencyPercent` (slider + quick buttons `0/25/50/75/100%`), `paidWaitSecondsBeforeBot` (`5/10/15/30s` or custom `3-120s`), `paidWinLossMode` (`AUTO_TARGET`, `FORCE_HUMAN_WIN`, `FORCE_BOT_WIN`, `SKILL_ONLY`), `paidTargetWinRate` (`10-90%`), `paidMaxConsecutiveWins` (`1-10`), plus expandable `paidAccuracyEasy/Medium/Hard`, `paidSkipProbability`, `paidMin/MaxAnswerSeconds`, `defaultPaidBalance`, and `paidAdaptiveToPlayerRating`.
  2. **`duels.paid` via `PUT /v1/admin/config/duels.paid`**: Inside the expandable panel (`PaidBotControls.tsx:522-650`), edits `enabled`, `minorsAllowed`, `entrySource` (`ANY | EARNED_FIRST | EARNED_ONLY`), `readySeconds`, `waitMinutes`, `maxActiveRoomsPerUser`, `maxEntriesPerDay`, `maxEntryCoinsPerDay`.
- **Tabs (`Duels.tsx:75-92`)**:
  - **`coin` (default)**: Embeds `<PaidDuelsPanel />` (see [PAID-DUELS.md](./PAID-DUELS.md)).
  - **`free`**: Polls `/v1/admin/duels/stats` and `/v1/admin/duels` every 10 seconds; displays 11 KPI cards (free + paid bot metrics & total bot balance), recent duels table, and **Bot personas** CRUD panel (`GET/POST /bots`, `PUT/DELETE /bots/:id`, `+500` via `/bots/:id/topup`, `+1,000 All Bots` via `/bots/topup-all`).
- **Persona Modal (`Duels.tsx:198-231`)**: Edits `name`, `city`, `ratingMin/Max` (`100-3000`), `coinBalance`, avatar ring `color`, `paidDormant`, and `active`.

---

## 4. Runtime Defects & Edge Cases

1. **`duels.bots.knowsAnswers` Ignored for Paid Duels (`PARTIALLY_IMPLEMENTED`, `duels.gateway.ts:605-615`, Confidence: `HIGH`)**: Even if `knowsAnswers` is disabled in `/settings#duels.bots`, `DuelsGateway.ask()` hardcodes `knowsAnswers: true` for all `mode === 'PAID'` duels and additionally steers `HUMAN_WIN`/`BOT_WIN` targets (`:624-635`).
2. **Version Tracking Edge Case (`PaidBotControls.tsx:87-95`)**: `save` reads `botConfigRow?.version` from `configQuery` (`GET /v1/admin/config`), while `GET /v1/admin/duels/bot-config` itself returns only the `duels.bots` value (without `version`). Saving `PaidBotControls` passes `expectedVersion` only if `configQuery` has loaded, and `updateBotConfig` (`duels.service.ts:399-403`) merges over the current stored config rather than rejecting missing keys.

---

## 5. Related Documents

- [PAID-DUELS.md](./PAID-DUELS.md)
- [COMPETITION-MANAGEMENT.md](../COMPETITION-MANAGEMENT.md)
- [SETTINGS.md](./SETTINGS.md)

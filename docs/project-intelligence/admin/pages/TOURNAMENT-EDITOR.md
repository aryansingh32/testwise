# Page Doc: Tournament Editor (`TournamentEditor.tsx`)

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Full line-by-line review of `apps/admin/src/pages/TournamentEditor.tsx`, `ProctorOptions.tsx`, `AudiencePicker.tsx`, and `AdminTournamentsController` (`tournaments.controller.ts`).

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/pages/TournamentEditor.tsx` | 442 | 1-442 |
| `apps/admin/src/components/ProctorOptions.tsx` | 41 | 1-41 |
| `apps/admin/src/components/AudiencePicker.tsx` | 84 | 1-84 |
| `apps/api/src/tournaments/tournaments.controller.ts` | 76 | 10-76 |

---

## 3. Actual Implementation & Controls

**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`

- **Routes & Guards**: `/tournaments/new` (`tournament.write`) and `/tournaments/:id` (`tournament.read` view, `tournament.write` mutate; `<fieldset disabled={locked || !writable}>` disables editing cleanly once status leaves `['DRAFT', 'SCHEDULED', 'REG_OPEN', 'REG_CLOSED']`, `:165,214`).
- **Form Sections (`:215-350`)**:
  1. **Basics**: Bilingual titles/descriptions, auto-generated `slug` on create (locked once `publishedAt` is set), `format` (`MASS | KNOCKOUT | LEAGUE | DUEL`), `examId`, `subjectId`, published `testId` selector (fetched via `/v1/admin/tests?status=PUBLISHED` when `can('content.read')`, auto-filling `durationMinutes` and `questionCount` upon selection `:238-241`).
  2. **Schedule & Capacity**: `registrationOpensAt`, `registrationClosesAt`, `startsAt`, `endsAt`, `durationMinutes`, `questionCount`, `maxParticipants`, `minParticipants`.
  3. **Entry & Rewards**: `entryMode` (`FREE | PAID`), `entryFeeRupees` (converted to paise), `platformFeePercent`, `rewardType` (`NONE | SCHOLARSHIP | VOUCHER | MERCHANDISE | CASH | MIXED`), `fundingSource` (`PLATFORM | SPONSOR | ENTRY_FEES`), `sponsorName`, and dynamic `PrizeTier[]` table (`fromRank`, `toRank`, `amountPaise`, `rewardEn/Hi`).
  4. **Who can join (`AudiencePicker`)**: Audience (`EVERYONE | SCHOOL | EXAM`), classes `6..12` or `examIds`, `minAge`, `maxAge`, plus `requiresVerifiedEmail` toggle *(note: verify whether `TournamentEditor` shows a `requiresVerifiedEmail` checkbox — line 310 passes `f.eligibility` to `AudiencePicker`, and `AudiencePicker.tsx` has no `requiresVerifiedEmail` control! See edge cases below!)*.
  5. **Transparency Rules**: Bilingual `rules`, `scoring`, `refundPolicy`.
  6. **Proctoring**: `proctorMode` (`OFF | BASIC | AI | LIVE`) + `ProctorOptionsEditor` (stores only per-tournament deviations from mode presets, disabling `faceCheck`, `objectDetection`, `speech` automatically when `liveStream` is enabled).
  7. **Appearance**: `bannerColor` picker and `featured` Home toggle.
- **Lifecycle Sidebar & Modals (`:353-430`)**:
  - Header shortcuts to `/tournaments/:id/results` and `Duplicate` (`POST /v1/admin/tournaments/:id/duplicate`).
  - Live pool summary (`Entry`, `Winners`, `Cash prize pool`, `Collected if full`, `Funding`).
  - State transitions rendered from shared `TOURNAMENT_TRANSITIONS[t.status]` (`POST /v1/admin/tournaments/:id/transition`); `CANCELLED` opens mandatory reason modal; `DRAFT` exposes delete button.
  - **Public Rule-Change Disclosure (`:139-141,402-414`)**: When updating a published tournament, backend returns `changedFields` in 4xx/409 body; `TournamentEditorPage` prompts for EN/HI disclosure summary and resubmits `{ tournament, change: { summaryEn, summaryHi } }`.

---

## 4. Edge Cases & Findings

1. **`requiresVerifiedEmail` UI Control Missing (`PARTIALLY_IMPLEMENTED`, Confidence: `HIGH`)**: `TournamentEditor.tsx:34,52,69,87` tracks `eligibility.requiresVerifiedEmail` in state and sends it in `toPayload`, **but neither `TournamentEditor.tsx` nor `AudiencePicker.tsx:1-84` renders a checkbox/toggle for `requiresVerifiedEmail`**, leaving it permanently equal to whatever the API loaded (`false` on create).
2. **Cross-Permission Lookup (`:104-105`)**: `OPERATIONS` has `content.read` + `tournament.write` so taxonomy and published tests load; a hypothetical `tournament.write`-only role without `content.read` would see empty exam and test dropdowns.

---

## 5. Related Documents

- [TOURNAMENTS.md](./TOURNAMENTS.md)
- [RESULTS.md](./RESULTS.md)
- [COMPETITION-MANAGEMENT.md](../COMPETITION-MANAGEMENT.md)

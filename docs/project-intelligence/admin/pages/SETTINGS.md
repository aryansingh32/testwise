# Page Doc: Settings (`Settings.tsx`)

- **Investigation date**: 2026-12-11
- **Repository branch**: `main`
- **Commit hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status**: dirty working tree

---

## 1. Scope & Investigation Methodology

Line-by-line audit of `apps/admin/src/pages/Settings.tsx`, `packages/shared/src/config.ts`, and `apps/api/src/app-config/*`.

---

## 2. Source Files Inspected

| File | Total Lines | Inspected Ranges |
|---|---:|---|
| `apps/admin/src/pages/Settings.tsx` | 754 | 1-754 |
| `apps/api/src/app-config/app-config.controller.ts` | 52 | 1-52 |
| `apps/api/src/app-config/app-config.service.ts` | 311 | 1-311 |
| `packages/shared/src/config.ts` | 691 | 1-691 |

---

## 3. Actual Implementation & Controls

**Status**: `IMPLEMENTED_SOURCE_VERIFIED` · **Confidence**: `HIGH`

- **Route & Guard**: `/settings` (`#key` hash anchor auto-scrolls and expands target card, `Settings.tsx:342-349,413,420`). UI gated by `config.read` (`SUPER_ADMIN`, `OPERATIONS`); mutations gated by `config.write` (`SUPER_ADMIN` only — `OPERATIONS` sees a read-only banner at `:354-358`).
- **Dynamic Card Generation (`Settings.tsx:362-369`)**: Renders one card per entry from `GET /v1/admin/config` (all **25** `CONFIG_REGISTRY` keys):
  - **`PetManagedCard` (`:374-408`)**: For `pet.published` and `pet.draft`, replaces inline fields with a link to `/pet-studio` plus version history modal.
  - **`ConfigCard` (`:410-646`)**: First non-Pet card expands by default; others collapse until clicked or linked via URL `#hash`.
- **Specialized Field Renderers (`:495-616`)**:
  - `dailyRewards` / `*Reminders` / numeric arrays → `NumberCsvInput` (`allowZero` for `dailyRewards`, `maxItems=7`, `:289-338,501-506,538-545`)
  - `strictFlags` & `instantDisqualifyFlags` → Multi-column checkbox grid over `PROCTOR_FLAG_TYPES` excluding `'ADMIN_NOTE'` (`:508-527`)
  - `attestationCertDigests` → `CsvInput` (`:528-534`)
  - Array-of-objects (`missions`, `tiers`, `rules`, `autoSubmitRules`, `blockedApps`, `accessibilityAllowlist`, `answerPatterns`, `streakMilestones`) → `ArrayEditor` table with row add/remove (`:535-549,702-753`)
  - Nested objects (e.g., `crm.copy`) → Grouped sub-card rendering string/boolean/number subkeys (`:550-574`)
  - `percent: true` fields (`accuracy*`, `skipProbability`, `paidFrequencyPercent`, `paidTargetWinRate`) → Scaled `x 100` in UI (`value = Math.round(v * 1000) / 10`), divided back `/ 100` on commit (`:594-600`)
  - `SECRET_FIELDS` (`razorpayKeySecret`, `razorpayWebhookSecret`) → `SecretInput` showing server-returned `'••••••••'` mask with reveal toggle and `"Rotate"` clear button (`:226-287`)
- **Action Buttons per Card (`:632-639`)**:
  - `Validate & preview` → `POST /v1/admin/config/:key/preview` (executes Zod + `registerValidator`, displays validated JSON without saving)
  - `Save` → `PUT /v1/admin/config/:key` with `{ value, expectedVersion: entry.version }` (invalidates `['config']`, `['pet-config']`, `['bot-config']`)
  - `Discard` → Reverts local draft to `entry.value`
  - `Reset to defaults` → Populates local draft with `entry.default` (requires clicking `Save` to commit)
  - **Conflict Resolution (`:437-457,622-626`)**: On `409 Conflict`, offers `"Reload current version"` fetching fresh server config (`staleTime: 0`).
- **History & Restore Modal (`:648-696`)**: Fetches up to 50 `ConfigChange` entries via `GET /v1/admin/config/:key/history` and restores via `POST /v1/admin/config/:key/restore` (`expectedVersion` + target `version`), creating a new forward version rather than mutating history.

---

## 4. Edge Cases & Known Limitations

- **Dynamic Object Field Limitation for `ArrayEditor` on Empty Arrays**: `ArrayEditor` (`:703`) derives columns from `Object.keys(template.id ? template : rows[0] ?? template)`. For `streakMilestones` (`:535-537`), a hardcoded `{ days: 7, coins: 1 }` template ensures columns appear even when `default` is `[]`, whereas other fields rely on `entry.default[field][0]`.
- **`proctoring.policy.attestationCloudProjectNumber` & `autoSubmitRules`**: Rendered via `ConfigCard` generic object/array editor; notice `blockedApps` / `accessibilityAllowlist` / `answerPatterns` render inside `ArrayEditor` (`min-w-[130px]` inputs).
- **Unconsumed Settings Fields (`ADM-009`)**: `Settings.tsx` presents UI inputs for 9 individual sub-fields that currently have zero runtime consumers (`topUpCoinsPerRupee`, `withdrawalCoinValuePaise`, `upiEnabled`, `cardsEnabled`, `netbankingEnabled`, `minorHideRealName`, `hindiContent`, `crm.copy.home`, `crm.copy.store`). See [FEATURE-FLAGS-AND-CONFIGURATION.md](../FEATURE-FLAGS-AND-CONFIGURATION.md) §6.

---

## 5. Related Documents

- [FEATURE-FLAGS-AND-CONFIGURATION.md](../FEATURE-FLAGS-AND-CONFIGURATION.md)
- [ADMIN-TO-RUNTIME-MATRIX.md](../ADMIN-TO-RUNTIME-MATRIX.md)

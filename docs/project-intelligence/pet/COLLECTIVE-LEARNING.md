# Pet Collective Learning & Multi-Armed Bandit Architecture

- **Title:** Server-Side UCB Bandit Training, 403-Disabled Student Endpoints, API/Worker Scheduling & Dead Client ML Helpers
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (Server/Admin trainer `pet-training.ts` + `pet.spec.ts` pass) / `IMPLEMENTED_BUT_DISABLED` (student `GET /collective-model` throws `403`, `PET-002`) / `PRESENT_BUT_UNREACHABLE` (client `computeLocalPatterns` & `mergeModels`, `PET-005`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Audits every component of the Collective Learning & Bandit Optimization pipeline: student `403` restrictions, safe telemetry batch ingestion, server training math (`pet-training.ts`), API/worker `setInterval` scheduling (`pet.service.ts`), unused client ML functions (`collectiveLearning.ts`), and Pet Studio ML controls.

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Role |
|---|---:|---|---|
| `apps/api/src/pet/pet.controller.ts` | 255 | 130–149, 165–203 | `403` student routes & admin `/train` / `/retrain` |
| `apps/api/src/pet/pet.service.ts` | 4,705 | 123–167, 449–486, 3,938–4,285 | Scheduled retrain, `retrainCollectiveModel`, batch sanitization |
| `apps/api/src/pet/pet-training.ts` | 2,739 | 1,021–2,094 | Bandit UCB, segment stats, timing, element drivers |
| `apps/mobile/src/pet/collectiveLearning.ts` | 651 | 1–651 | Safe batch sync loop & unreachable local merge helpers |
| `deploy/oracle/docker-compose.yml` | 142 | 75–142 | `api1`, `api2`, `worker` container roles |
| `apps/admin/src/components/PetStudioPanels.tsx` | 3,897 | 3,097–3,636 | Admin trainer, funnel/element drivers, unused flags |

---

## 2. Why Student Endpoints Return `403 ForbiddenException` (`PET-002`)

`PetController` (`apps/api/src/pet/pet.controller.ts:130-148`) intentionally disables three student-facing endpoints:
- `GET /v1/pet/collective-model` -> `throw new ForbiddenException('Operational intelligence controls are restricted to administrators')` (`L130-133`)
- `GET /v1/pet/psychology` -> `throw new ForbiddenException(...)` (`L140-143`)
- `PUT /v1/pet/psychology` -> `throw new ForbiddenException(...)` (`L145-148`)

Client `collectiveLearning.ts` **never fetches `/v1/pet/collective-model`**; instead, it buffers safe client interactions in `pet:collective_analytics:${userId}` and flushes them every 30s (`startSyncLoop`) to `POST /v1/pet/analytics/batch`.

### Telemetry Hardening (`POST /v1/pet/analytics/batch`)
`PetService.recordAnalyticsBatch()` (`pet.service.ts:4204-4285`) enforces strict anti-spoofing protection (`pet.spec.ts` tested):
- Only permits the 6 `SAFE_INTERACTION_BATCH_EVENTS` (`impression`, `click`, `dismiss`, `campaign_impression`, `campaign_clicked`, `campaign_dismissed`).
- Strips `reward`, `revenuePaise`, `revenue`, `conversion`, `userPsychology`, and `outcome` from every incoming event `meta`.
- Always returns `banditUpdated: 0` (models are **never** trained directly from unverified client payloads).

---

## 3. Server Collective Model Training (`pet-training.ts`)

Training runs purely server-side via `trainCollectiveArtifacts()` (`pet-training.ts:1229-1888`) using grounded Postgres data (`PetDelivery`, reconciled `PetAttribution`, `PetEvent`, `UserPsychologyProfile`, `UserRouteStat`, `UserElementStat`, `UserTelemetryEvent`, `VisitorSession`):

1. **Bandit Arms & UCB Scoring (`ensureArmEntry`, `recomputeUcb` at `L1021-1106`):**
   - Aggregates `pulls`, `impressions`, `clicks`, `conversions`, `dismissals`, `revenuePaise`, and `rewards` per `(context, action)` arm from authoritative `PetDelivery` + `PetAttribution` + `PetEvent` rows, updating `avgReward` and UCB exploration bonuses (`ucb`).
   - Reconciles `syncRecentAttributions()` prior to training when invoked by `retrainCollectiveModel()`.
2. **Segment Response Rates (`segmentStats`):** Computes per-segment conversion rates across funnels.
3. **IST Optimal Timing Windows (`optimalTiming`):** Computes per-funnel peak IST hours (`hour` `0..23`) and conversion rates.
4. **7-Funnel & UI Element Drivers (`topFunnels`, `elementConversionDrivers`):** Scores `topup`, `series`, `duels`, `quiz_battles`, `contests`, `practice`, `referrals`, and correlates `<PetAnchor>`/`UserElementStat` click signals with downstream conversions + route dwell times, applying **`< 3s` rapid-bounce negative quality penalties** (`pet-training.ts`).
5. **Versioning (`CollectiveLearningModel`, `schema.prisma:3205-3217`):** Writes a new incremented `version` with `status: 'active'` (retiring previous rows) and embeds `trainingSummary` inside `segmentStats._meta` formatted by `formatCollectiveModel()` (`pet-training.ts:1889-2094`).

---

## 4. Retraining Triggers & Multi-Container Scheduling (`PET-007`)

1. **Admin Manual Trigger (`IMPLEMENTED_AND_TEST_VERIFIED`):** `POST /v1/admin/pet/collective-model/train` (or `/retrain`) in `AdminPetController` (`pet.controller.ts:171-203`, `CONFIG_WRITE` permission, audited in `AuditEvent`), triggered by Pet Studio *"Train Bot Model Now"* (`PetStudioPanels.tsx:3136-3156`).
2. **Automated Scheduled Retrain (`PetService.onModuleInit()`, `pet.service.ts:449-486`):**
   - Registers a `30s` startup check and `1 hour` `setInterval` (`SCHEDULED_RETRAIN_CHECK_MS = 3_600_000`) calling `maybeRunScheduledRetrain()`, skipped only during Jest tests (`NODE_ENV === 'test' || JEST_WORKER_ID !== undefined`).
   - When `pet.published.collectiveLearning.enabled === true` (default **`false`** in `PET_DEFAULT_CONFIG`), checks whether `(now - latestModel.trainedAt) >= retrainIntervalHours` (default `168h` = 7 days) and sufficient new samples (`minSamplesForUpdate`, default `500`) exist.
   - **Worker vs API Topology Caveat (`PET-007`):** Because `api1`, `api2`, and `worker` all launch `PetService` (`docker-compose.yml:86-103`) without a `COLLECTIVE_TRAINING_ENABLED` role flag, all 3 containers execute the hourly check if Collective ML is enabled; concurrent version insert collisions only fail gracefully via `P2002` catch (`pet.service.ts:4189`).

---

## 5. Dead Client ML Code & Unconsumed Flags (`PET-005`)

- **Dead Code in `collectiveLearning.ts`:** `computeLocalPatterns()` (`L389-492`) and `mergeModels()` (`L493-636`) are exported in `apps/mobile/src/pet/collectiveLearning.ts` but **never imported or called anywhere** in `PetProvider.tsx` (`PRESENT_BUT_UNREACHABLE`), because the device never receives any global `CollectiveLearningModel`.
- **Unconsumed Feature Flags (`packages/shared/src/pet.ts:1034-1036`, `PetStudioPanels.tsx:3347-3380`):**
  - `collectiveLearning.featureFlags.onDeviceInference` (`CONFIGURED_BUT_NOT_CONSUMED`)
  - `collectiveLearning.featureFlags.federatedLearning` (`CONFIGURED_BUT_NOT_CONSUMED`)
  - `collectiveLearning.featureFlags.realTimePersonalization` (`CONFIGURED_BUT_NOT_CONSUMED`)
  None of these three booleans are read by `apps/api/src/` or `apps/mobile/src/`.

---

## 6. Related Documents

- [PET-ARCHITECTURE.md](./PET-ARCHITECTURE.md) | [PERSONALIZATION.md](./PERSONALIZATION.md) | [ATTRIBUTION-AND-ANALYTICS.md](./ATTRIBUTION-AND-ANALYTICS.md) | [../admin/PET-STUDIO.md](../admin/PET-STUDIO.md)

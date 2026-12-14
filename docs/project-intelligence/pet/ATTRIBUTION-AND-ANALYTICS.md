# Pet Telemetry, Financial Attribution & Analytics Architecture

- **Title:** Delivery Tracking, Authoritative Order/Conversion Reconciliation, Net Margin Math & Analytics Aggregation
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_AND_TEST_VERIFIED` (`PetDelivery` / `PetAttribution` reconciliation & `SAFE_INTERACTION_BATCH_EVENTS` pass in `pet.spec.ts`), with production experiment-financials aggregation bug (`pet.service.ts:3601-3680`, `PET-010`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Verifies every telemetry and revenue attribution table (`PetEvent`, `PetDelivery`, `PetAttribution`, `UserTelemetryEvent`, `UserRouteStat`, `UserElementStat`, `VisitorSession`), tests whether conversion attribution matches authoritative financial records (`Order`, `Refund`, `WalletTxn`/coin packs, `ReferralCommission`, `Registration`, `DuelRoom`, `Duel`, `Attempt`), and checks analytics queries.

### Source Files Inspected

| File | Total Lines | Inspected Ranges | Role |
|---|---:|---|---|
| `apps/api/src/pet/pet.service.ts` | 4,705 | 159–167, 572–810, 3,092–3,786, 4,204–4,286 | Event/delivery recording, attribution reconciliation, analytics |
| `apps/api/src/pet/pet.spec.ts` | 2,130 | 1–2,130 | Attribution, refund/coin math & spoofing hardening tests |
| `apps/api/src/telemetry/telemetry.controller.ts` | 49 | 1–49 | `POST /v1/telemetry/events` ingestion |
| `apps/api/src/telemetry/telemetry.service.ts` | 681 | 1–200 | Telemetry consent gate & route/element stats |
| `apps/mobile/src/lib/telemetry.ts` | 780 | 1–250 | Session dwell, heartbeat, scroll & click queuing |
| `apps/mobile/src/pet/collectiveLearning.ts` | 651 | 1–388 | Safe `POST /v1/pet/analytics/batch` sync |
| `apps/api/prisma/schema.prisma` | 3,217 | 2,553–2,667, 3,085–3,182 | Pet & Telemetry Prisma models |

---

## 2. Authoritative Attribution Pipeline (`PetService.syncRecentAttributions`)

**Testwise does NOT accept client-reported conversion or revenue values (`PET-002` hardening).** Instead, `PetService.recordAnalyticsBatch()` (`pet.service.ts:4204-4285`) strips client-supplied `reward`, `revenuePaise`, `revenue`, `conversion`, `userPsychology`, and `outcome` keys, only permitting `SAFE_INTERACTION_BATCH_EVENTS` (`impression`, `click`, `dismiss`, `campaign_impression`, `campaign_clicked`, `campaign_dismissed`).

Real conversion attribution happens server-side inside `PetService.syncRecentAttributions()` (`pet.service.ts:3092-3420`), called automatically on `getAnalytics()` and `retrainCollectiveModel()`:

```mermaid
flowchart LR
  PD["PetDelivery Rows\n(last 30d + 72h lookback)"] --> MATCH{"matchDelivery(userId, convDate)"}
  ORD["Order (PAID / REFUND_PENDING / REFUNDED)\n+ Refund (PROCESSED)"] --> MATCH
  REG["Registration (CONFIRMED)"] --> MATCH
  DR["DuelRoom (entryCoins)"] --> MATCH
  DL["Duel (1v1 match)"] --> MATCH
  ATT["Attempt (SUBMITTED / AUTO_SUBMITTED)"] --> MATCH
  REF["ReferralCommission (coinsAwarded)"] --> MATCH
  MATCH -- "clickedAt within 72h" --> C["CLICK_72H"]
  MATCH -- "else shownAt within 24h" --> V["VIEW_24H"]
  C & V --> PA["PetAttribution\n(unique conversionKind + refId)\n+ PetDelivery.outcomeKind/outcomeRefId"]
```

### Financial Math Grounded in Real `Order` & `Refund` Rows (`pet.service.ts:3224-3266`)
1. **Cash vs. Coins Separation (`L3237-3239`):**
   - When `order.provider !== 'COINS' && order.provider !== 'NONE'`: `cashPaise = order.amountPaise`, `coinAmount = 0`.
   - When `order.provider === 'COINS'`: `cashPaise = 0`, `coinAmount = paiseToCoins(order.amountPaise, coinValuePaise)` (`wallet.settings.coinValuePaise`, default `10`).
   - Note: `PetAttribution` matches `Order` directly (which backs coin top-ups & series purchases) and `DuelRoom.entryCoins` / `ReferralCommission.coinsAwarded` — it does not scan raw `WalletTxn` ledger rows directly, relying on canonical `Order` / `DuelRoom` / `ReferralCommission` entities instead.
2. **Refunds & Gateway Fees (`L3240-3248`):**
   - Sums `Refund` rows (`status: 'PROCESSED'`), capped at `order.amountPaise` (or falls back to `order.amountPaise` if `order.status === 'REFUNDED'`). Existing `PetAttribution` rows automatically update if `refundedPaise` changes (`L3218-3221`).
   - `gatewayFeePaise = cashPaise > 0 ? Math.round((cashPaise * gatewayFeePct) / 100) : 0` (`payments.policy.gatewayFeePercent`, default `2%`).
   - Net contribution margin = `grossPaise - refundedPaise - gatewayFeePaise` (`L3764, L3779`).
3. **Deduplication & Priority:** Enforces `@unique([conversionKind, refId])` (`schema.prisma:2653`) so no order or registration can double-count across campaigns, selecting the most recent matching click (`72h`) or impression (`24h`), and recording highest-priority outcome onto `PetDelivery.outcomeKind` / `outcomeRefId` via `CONVERSION_OUTCOME_PRIORITY`.

---

## 3. Telemetry Streams Feeding Analytics & ML

1. **`POST /v1/pet/events` (`pet.service.ts:572-624`):** Accepts `PET_EVENT_NAMES` (55 enum values), deduplicating within 30 minutes per `(userId, event, dedupeKey)` (`PetEvent` table). Powers 7-day trend (`dailyTrend`), `silence_chosen` breakdown (`silenceReasons`), `coin_shortfall_detected`, `asset_failure`, and `recentEvents` (latest 40).
2. **`POST /v1/pet/delivery` (`pet.service.ts:625-810`):** Server-authorized gate for `'shown'` (enforces daily/session caps & min interval, creates `PetDelivery` and updates `PetState.lastProactiveAt`) and outcome updates (`'click'`, `'dismiss'`, `'ignore'`; increments `PetState.dismissalCounts` & sets `suppressedUntil` after `quietAfterDismissals`).
3. **`PUT /v1/pet/history` (`pet.service.ts:556-571`):** Writes `PetTutorialHistory` (`started`, `acknowledged`, `completed`, `skipped`, `dismissed`, `expired`).
4. **`POST /v1/telemetry/events` (`telemetry.controller.ts`, `telemetry.service.ts`):** General navigation/UI telemetry fed by `apps/mobile/src/lib/telemetry.ts` and `<PetAnchor>` clicks, updating `VisitorSession`, `UserRouteStat` (dwell + scroll depth), `UserElementStat`, and `UserTelemetryEvent`, gated by `PetPreference.telemetryConsent`.

---

## 4. Confirmed Aggregation Bug & Limitations (`PET-010`)

> [!WARNING]
> **Experiment Financials Always Zero When Deliveries Exist (`pet.service.ts:3601-3692`):**
> In `PetService.getAnalytics()`, `expFinancials` (`paidOrders`, `grossPaise`, `refundedPaise`, `gatewayFeesPaise`) is **only** populated inside the `else` fallback branch (`deliveriesRows.length === 0`, lines `3624-3692`). When real `PetDelivery` rows exist (`deliveriesRows.length > 0`, lines `3601-3623`), `campaigns[]` aggregates all orders/cash/coins/margins accurately from `PetAttribution`, whereas `expFinancials` remains empty — causing `analytics.experiments[]` (as well as `PetStudio` Overview *"Attributed Orders (30d)"* / *"Net Contribution (30d)"* cards at `PetStudio.tsx:1241-1248, 1559-1569` and `BusinessIntelligence.tsx:167-182`) to show `0` orders and `₹0` revenue in production!
>
> Additionally, `expMap` aggregates by `PetEvent.experiment` (the single global experiment string `'companion-v1'`), not per `ABExperiment.id` from `PetExperimentAssignment`, and `optOutCount` (`pet.service.ts:3485`) only counts `hidden: true` (omitting `promotionsDisabled: true` opt-outs).

---

## 5. Related Documents

- [EXPERIMENTS-AND-CAMPAIGNS.md](./EXPERIMENTS-AND-CAMPAIGNS.md) | [COLLECTIVE-LEARNING.md](./COLLECTIVE-LEARNING.md) | [COMMERCIAL-POLICIES.md](./COMMERCIAL-POLICIES.md) | [../admin/PET-STUDIO.md](../admin/PET-STUDIO.md)

# Current Product & Revenue Funnels

- **Title:** Implemented Monetization Funnels, Telemetry Instrumentation & Pet Conversion Attribution
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document maps all live conversion funnels implemented in the mobile app, telemetry instrumentation (`trackTelemetryFunnel`), backend funnel/retention queries (`EnterpriseAnalyticsController`, `MonitoringService`), and Pet Companion contextual conversion optimization (`PetService`, `PetAttribution`).

### Source Files Inspected

- `apps/api/src/admin/enterprise-analytics.controller.ts` (460–746)
- `apps/api/src/admin/services/monitoring.service.ts` (1–1,033)
- `apps/api/src/pet/pet.service.ts` (3,085–3,430)
- `apps/mobile/src/app/(tabs)/store.tsx` (1–912)
- `apps/mobile/src/app/series/[slug].tsx` (1–1,221)
- `apps/mobile/src/app/wallet/topup.tsx` (1–234)
- `apps/mobile/src/app/wallet/referral.tsx` (1–419)
- `apps/mobile/src/app/tournament/[slug]/index.tsx` (1–354)
- `apps/mobile/src/components/CoinDuels.tsx` (1–184)
- `apps/mobile/src/components/Checkout.tsx` (1–460)
- `apps/admin/src/pages/BusinessIntelligence.tsx` (1–762)

---

## 2. Instrumented Client & Backend Conversion Funnels

### 2.1 Telemetry-Tracked Mobile Funnels (`trackTelemetryFunnel`)
Every user conversion step in mobile emits persisted `UserTelemetryEvent` (`eventType: 'funnel_step'`) with `funnelName` and `funnelStep`:

| Funnel Name | Emitted Steps (Verified in Code) | Trigger Screen / Component |
|---|---|---|
| `series_purchase` | `series_card_click` -> *(series detail view, coupon quote, purchase execute)* | `SeriesCard.tsx:163`, `series/[slug].tsx` |
| `topup` | `pack_select` -> `pay_tap` -> `checkout_open` -> `checkout_success` \| `checkout_cancel` \| `checkout_failed` -> `purchased` | `wallet/topup.tsx:64,75,95,175,219`, `Checkout.tsx:83,101,112,129` |
| `checkout` | `checkout_open` -> `checkout_success` \| `checkout_cancel` \| `checkout_failed` | `Checkout.tsx:15-17,83-130` (for non-topup checkouts) |
| `contest` | `detail_view` -> `register_tap` -> `registered` \| `waitlisted` -> `entry_tap` -> `entered` | `tournament/[slug]/index.tsx:95-163` |
| `coin_duel` | `join_offer` \| `resume_offer` \| `shortfall_topup` | `CoinDuels.tsx:78,126,130` |
| `referral` | `copy` \| `share` \| `claim` | `wallet/referral.tsx:83,108,114` |

### 2.2 Backend Aggregate Funnels (`GET /v1/admin/enterprise/analytics/funnels`, `enterprise-analytics.controller.ts:569-605`)
Admin Business Intelligence (`BusinessIntelligence.tsx`) renders 3 preset 30-day sequential server-side funnels computed via `MonitoringService.computeSequentialFunnel`:
1. **Signup to Monetization (30d):** `signup` -> `onboarding` -> `practice` (`Attempted Test`) -> `purchase` (`Paid Order`).
2. **Tournament Conversion (30d):** `signup` -> `onboarding` -> `contest` (`Contest Joined`).
3. **Store to Purchase (30d):** `store` (`Store Visit`) -> `series_view` (`Series Viewed`) -> `purchase` (`Paid Order`).
4. **Custom Funnel Builder (`POST /v1/admin/enterprise/analytics/funnel`, `L560-567`):** Accepts `steps` (`2..10`) and `days` (`1..365`).

### 2.3 LTV Bucketing Caveat (`GET .../analytics/ltv`, `enterprise-analytics.controller.ts:718-745`)
- Aggregates `Order._sum.amountPaise` per user where `status === 'PAID'` into `₹0–₹99`, `₹100–₹499`, `₹500–₹1999`, `₹2000+`.
- **Same Double-Count Limitation (`FIN-002`):** Because `Order` includes both `COIN_TOPUP` (cash) and `SERIES_PURCHASE`/`TOURNAMENT_ENTRY` (`COINS`), a user who tops up ₹200 and buys a ₹200 test series has `LTV = ₹400` instead of `₹200`!

---

## 3. Pet Companion Contextual Conversion & Attribution Engine (`PetService`)

`PetService.syncRecentAttributions` (`pet.service.ts:3092-3420`) attributes real database conversions back to contextual Pet Companion nudges (`PetDelivery`) using a deterministic 2-window last-touch attribution model:

```mermaid
flowchart LR
    D["PetDelivery (Campaign / Optimization Prompt Shown)"] -->|"Clicked within <= 72h"| C72["Attribute CLICK_72H (Priority)"]
    D -->|"Viewed within <= 24h (No Click)"| V24["Attribute VIEW_24H (Fallback)"]
    C72 --> CONV["Conversions Recorded in PetAttribution"]
    V24 --> CONV
    CONV --> O["ORDER: Separates cashPaise vs coinAmount + refundedPaise + gatewayFeePaise"]
    CONV --> R["REGISTRATION (Tournament)"]
    CONV --> DE["DUEL_ENTRY (coinAmount)"]
    CONV --> ATT["ATTEMPT / DUEL / REFERRAL_COMMISSION"]
```

- **Priority Separation (`pet.service.ts:3237-3249`):** Unlike `MonitoringService`, `PetAttribution` explicitly separates **cash INR** (`provider !== 'COINS' && 'NONE'` -> `cashPaise`, `grossPaise`, `refundedPaise`, `gatewayFeePaise`) from **coin spends** (`provider === 'COINS'` -> `coinAmount`, `cashPaise = 0`)!

---

## 4. Implemented Funnel Bottlenecks & Drop-Off Risks

1. **Double-Step Purchase Friction (`FIN-001`):** A student wanting a ₹199 Test Series with `0` coins must complete two multi-screen checkouts: (1) Series Detail -> HTTP 402 / Shortfall Modal -> `/wallet/topup` -> Pack Selection -> Razorpay/UPI Checkout -> Auto-return -> (2) Re-click Buy -> Confirm Coins -> Series Unlocked. Every extra step introduces drop-off compared to 1-tap INR checkout.
2. **No Dynamic Top-Up Pack Sizing for Exact Shortfall:** `/wallet/topup` ignores shortfall exact amounts and offers only static admin-defined `CoinPack` tiers (e.g., seeded ₹50, ₹100, ₹250), forcing over-purchasing or leftover dust coins (`wallet.purchased`).
3. **Minor Monetization Wall:** Because `policy.age.adultAge = 18`, `wallet.settings.minorTopUpAllowed = false`, and `policy.money` cash gates default off, school users (`Class 6–12` target audience!) hit hard top-up blocks unless admin toggles `minorTopUpAllowed = true` or uses free/gamification flows.

---

## 5. Related Documents

- [PURCHASE-JOURNEYS.md](../user-flows/PURCHASE-JOURNEYS.md)
- [MONETIZATION-USER-FLOWS.md](./MONETIZATION-USER-FLOWS.md)
- [BUSINESS-RISKS-AND-DEPENDENCIES.md](./BUSINESS-RISKS-AND-DEPENDENCIES.md)

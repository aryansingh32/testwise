# 01 — Project Identity

- **Title:** Testwise Project Identity & Platform Profile
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (31 modified tracked files + untracked Question Bank v5 / Practice Engine / Intelligence docs & scripts)
- **Overall Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (Core identity, workspaces, domains, identifiers, and deployment targets verified directly from source files; live Oracle VM production state not queried)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document establishes the verified identity of the **Testwise** software platform from workspace manifests, mobile/admin/API entry points, shared contracts, native modules, and deployment descriptors.

**Methodology:** Line-by-line inspection of root configuration files, all 19 files in `packages/shared/`, application entry points (`apps/api`, `apps/admin`, `apps/mobile`), and `deploy/oracle/*`, cross-referenced with `git status --short` and `pnpm -r typecheck` / `pnpm --filter @testwise/api test`.

### Source Files Inspected

| File | Total Lines | Inspected Range | Purpose |
| :--- | :--- | :--- | :--- |
| `package.json` | 40 | 1–40 | Root workspace scripts, TypeScript version, pnpm overrides |
| `pnpm-workspace.yaml` | 43 | 1–43 | Monorepo workspace globs, build allowlists, security overrides |
| `CLAUDE.md` | 13 | 1–13 | Production Oracle VM host metadata and operational rules |
| `apps/api/src/main.ts` | 101 | 1–101 | Backend NestJS HTTP/WebSocket bootstrap |
| `apps/api/src/app.module.ts` | 220 | 1–220 | Backend modular domain inventory |
| `apps/api/.env.example` | 71 | 1–71 | Backend environment variable contract |
| `apps/admin/src/main.tsx` | 164 | 1–164 | Admin SPA routes and React Query setup |
| `apps/mobile/app.json` | 126 | 1–126 | Expo app identifiers, native permissions, plugins |
| `apps/mobile/app.config.ts` | 68 | 1–68 | Dynamic Expo config, Firebase wiring, EAS production guardrails |
| `apps/mobile/eas.json` | 24 | 1–24 | EAS Build & Submit profiles |
| `apps/mobile/android/app/build.gradle` | 184 | 1–184 | Android namespace, `applicationId`, signing configs |
| `packages/shared/src/config.ts` | 691 | 1–691 | 25 `CONFIG_REGISTRY` platform feature/policy definitions |
| `packages/shared/src/enums.ts` | 304 | 1–304 | Domain enums (exams, tournaments, store, question bank, practice) |
| `deploy/oracle/Caddyfile` | 63 | 1–63 | Edge proxy, TLS, API/WS/LiveKit routing, SPA static serving |

---

## 2. Actual Implementation Description

**Testwise** is a bilingual (**English `EN` and Hindi `HI`**) Indian educational assessment, test-series marketplace, live proctored tournament, and 1v1 duel platform serving two primary student audiences (`SCHOOL` classes 1–12 and `EXAM` competitive exam aspirants).

In source code, the system is structured as a **pnpm monorepo** containing four workspace packages:
1. **`@testwise/shared`** (`packages/shared/`): Compiled TypeScript contract package (`tsc` -> `dist/`) sharing Zod validation schemas, DTO interfaces, string enums, RBAC permissions, rich content-block/scoring utilities, notification templates, proctoring catalogs, Pet companion registry/schemas, and the 25-key `CONFIG_REGISTRY`. (`IMPLEMENTED_SOURCE_VERIFIED`, Confidence: `HIGH`)
2. **`@testwise/api`** (`apps/api/`): NestJS 11 + Express + Prisma + PostgreSQL 17 + Redis 7 + Socket.IO + LiveKit backend monolith split horizontally at runtime into stateless HTTP replicas (`api1`, `api2`) and a stateful real-time/background `worker`. (`IMPLEMENTED_AND_TEST_VERIFIED` for 53 Jest suites / 407 tests, Confidence: `HIGH`)
3. **`@testwise/admin`** (`apps/admin/`): Vite 7 + React 19 operations, content authoring, finance/wallet, proctoring, Pet Studio, and enterprise monitoring/security SPA. (`IMPLEMENTED_SOURCE_VERIFIED`, Confidence: `HIGH`)
4. **`@testwise/mobile`** (`apps/mobile/`): Expo SDK 57 / React Native 0.86 / Expo Router cross-platform student application targeting Android, iOS, and Web (`react-native-web` single-bundle output), including a local native Expo module (`DeviceIntegrity`) for Android/iOS exam proctoring enforcement. (`IMPLEMENTED_SOURCE_VERIFIED`, Confidence: `HIGH`)

---

## 3. Canonical Platform Identifiers & Coordinates

| Attribute | Verified Value | Source Location | Status |
| :--- | :--- | :--- | :--- |
| Monorepo root package | `testwise` (`private: true`) | `package.json:2-3` | `IMPLEMENTED_SOURCE_VERIFIED` |
| Expo app display name | `Testwise` | `apps/mobile/app.json:3` | `IMPLEMENTED_SOURCE_VERIFIED` |
| Expo slug & URL scheme | `slug: "testwise"`, `scheme: "testwise"` | `apps/mobile/app.json:4-5,114` | `IMPLEMENTED_SOURCE_VERIFIED` |
| Expo owner | `hotian` | `apps/mobile/app.json:124` | `IMPLEMENTED_SOURCE_VERIFIED` |
| EAS Project ID | `42eb7e46-cf61-445e-909f-4dace135d4f7` | `apps/mobile/app.json:121` | `IMPLEMENTED_SOURCE_VERIFIED` |
| Android `applicationId` / package | `app.testwise.student` | `apps/mobile/app.json:25`, `apps/mobile/android/app/build.gradle:90-92`, `packages/shared/src/config.ts:636` | `IMPLEMENTED_SOURCE_VERIFIED` |
| iOS `bundleIdentifier` | `app.testwise.student` | `apps/mobile/app.json:12`, `apps/api/.env.example:34` | `IMPLEMENTED_SOURCE_VERIFIED` |
| Firebase Project ID | `testwisee` | `apps/mobile/app.config.ts:65`, `apps/api/.env.example:26` | `IMPLEMENTED_SOURCE_VERIFIED` |
| Production API & Admin URL | `https://testwise.duckdns.org` | `CLAUDE.md:9`, `apps/mobile/app.json:119`, `apps/mobile/eas.json:13,18` | `IMPLEMENTED_SOURCE_VERIFIED` |
| Production VM Host | `161.118.171.193` (OCI Mumbai, Ubuntu 24.04 ARM, `/opt/testwise`) | `CLAUDE.md:4,9`, `deploy/oracle/livekit.yaml:9` | `IMPLEMENTED_SOURCE_VERIFIED` |
| Support contact default | `support@testwise.app` | `packages/shared/src/config.ts:293` | `IMPLEMENTED_SOURCE_VERIFIED` |
| Seed Admin default email | `admin@testwise.local` | `apps/api/.env.example:10`, `apps/api/prisma/seed.ts:20` | `IMPLEMENTED_SOURCE_VERIFIED` |
| Pet Companion default name | `Twi` | `packages/shared/src/pet.ts:2501` | `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 4. Product Capabilities & Implementation Reality Matrix

| Domain | Implemented Capabilities | Default Runtime Posture (`CONFIG_REGISTRY`) | Status | Confidence |
| :--- | :--- | :--- | :--- | :--- |
| **Authentication & Identity** | Student email/password JWT + rotating hashed refresh tokens; Firebase ID token exchange endpoint (`/v1/auth/firebase`); Admin JWT + 9-role RBAC | `auth.methods`: `emailPassword=true`, `google=false`, `phoneOtp=false` | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| **Question Bank & Taxonomy** | 5-level taxonomy (`Exam`, `Subject`, `Chapter`, `Topic`, `Subtopic`, `ExamSyllabusNode`), passages, rich `ContentBlock[]`, `SolutionDetails`, 7-variant `AnswerSpec`, versioning, staging `ImportJob`, AI enrichment | Active in API & Admin (working-tree overhaul) | `IMPLEMENTED_AND_TEST_VERIFIED` (API), `IMPLEMENTED_SOURCE_VERIFIED` (Admin) | `HIGH` |
| **Timed Tests & Attempts** | Sectioned papers, frozen attempt snapshots, answer shuffling & key remapping, server timer + grace period, `evaluateAnswerSpec` scoring, review key release policies | Active (`exam.integrity`, `results.policy`) | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Practice Engine & Mastery** | 9 practice modes (`LEARN`..`CUSTOM`), spaced repetition (`UserTopicMastery`), bookmarks, error reporting, related questions | Backend `/v1/practice/*` implemented; **no mobile screens/routes exist yet** | `BACKEND_ONLY` (Mobile gap `ARCH-001`) | `HIGH` |
| **Tournaments** | Lifecycle state machine (`DRAFT` -> `CLOSED`/`CANCELLED`), `MASS`/`KNOCKOUT`/`LEAGUE`/`DUEL` formats, eligibility gates, waitlists, provisional/final result versions | `features.flags.tournaments=true`; `policy.money` all `false` by default | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| **1v1 Duels & Paid Coin Duels** | Socket.IO `/duels` real-time matchmaking, Elo ratings, configurable bots, rematch, plus escrow-based Coin Duels (`DuelOffer`/`DuelRoom`) | `features.flags.duels=true`; `duels.bots.enabled=true`, `paidEnabled=false`; `duels.paid.enabled=false` | `IMPLEMENTED_AND_TEST_VERIFIED` (API) | `HIGH` |
| **Test Series Store** | Storefront sections, collections, discount events, coupons, reviews, bookmarks, enrollments, idempotent checkout | `features.flags.store=true` | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Coin Wallet, Rewards & Referrals** | Dual-bucket ledger (`purchased` vs `earned` + `held`), coin packs, merch/voucher/UPI redemptions, 3-tier referral commissions | `wallet.settings.enabled=true`, `upiPayoutsEnabled=false`; `gamification.coins.enabled=false` | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |
| **Payment Gateways** | `MockProvider` (non-prod only), `RazorpayProvider` (Orders + Payment Links + webhooks + refunds), `PaytmProvider` | `payments.gateway.provider='MOCK'` | `IMPLEMENTED_AND_TEST_VERIFIED` (Mock/Razorpay); `STUB_OR_PLACEHOLDER` (`PaytmProvider`) | `HIGH` |
| **Exam Proctoring** | `OFF`/`BASIC`/`AI`/`LIVE` modes, Play Integrity / App Attest, native `DeviceIntegrity` module (`FLAG_SECURE`, root/hook/emulator/capture checks), ML Kit face/object, speech recognition, Socket.IO `/proctor`, LiveKit SFU WebRTC | `proctoring.policy.enabled=true`, `strictMode=true`, `requireAttestation=true`, `allowWebProctoring=true` | `IMPLEMENTED_SOURCE_VERIFIED` | `HIGH` |
| **Pet Companion ("Twi")** | Animated guide/assistant, 18+ pages / anchor catalog, server context + recommendations, campaigns, A/B experiments, behavioral rules, psychology profiling, collective UCB bandit training | `pet.published.enabled=true`, `promotionsEnabled=false`, `psychologyProfiling.enabled=false`, `collectiveLearning.enabled=false`, `revenueOptimization.enabled=false` | `IMPLEMENTED_AND_TEST_VERIFIED` (API) | `HIGH` |
| **Enterprise Ops & Security** | Telemetry ingestion, visitor sessions/heatmaps, WAF rules, IP/device blocks, dynamic rate limits, incidents/runbooks/maintenance windows, GDPR/exports, refund/chargeback/PCI workflows | Active via global `SecurityEnforcerMiddleware` & Enterprise Admin pages | `IMPLEMENTED_AND_TEST_VERIFIED` | `HIGH` |

---

## 5. User-Facing Behavior, Dependencies & Verification Status

### User-Facing Surfaces
- **Students (`apps/mobile`)**: Mobile (Android/iOS) and Web SPA (`expo start --web` / single-bundle export) gated by `Gate` (`app.status` maintenance & `minAppVersion`) and `SessionStack` (`(auth)` vs `onboarding` vs `(tabs)` + `STUDENT_ROUTES`) in `apps/mobile/src/app/_layout.tsx:67-180`.
- **Operators (`apps/admin`)**: Web SPA served at root `/` of the Caddy edge proxy in production (`deploy/oracle/Caddyfile:57-62`), gated by `AdminAuthGuard` JWT sessions and 36 granular RBAC permissions (`packages/shared/src/permissions.ts:3-81`).

### Known Limitations & Anomalies
1. **Uncommitted Working-Tree Divergence (`ARCH-001`, `ARCH-002`)**: Working-tree changes overhaul the backend Question Bank, add `PracticeModule`, and upgrade Admin UI, but `apps/mobile` has zero updates; `PetService.getContext` (`apps/api/src/pet/pet.service.ts:2736-2828`) emits `/practice?...` deep links to a route missing from `apps/mobile`.
2. **Legacy Railway Metadata vs Oracle Deployment**: `apps/api/railway.json` and Railway comments in `apps/api/src/main.ts:6` & `apps/api/.env.example:38` coexist with the active Oracle VM Docker Compose stack (`deploy/oracle/`).
3. **Android Release Signing Config**: `apps/mobile/android/app/build.gradle:112-116` still configures `buildTypes.release.signingConfig` to `signingConfigs.debug` for local Gradle builds (production store builds rely on EAS managed signing via `apps/mobile/eas.json:15-19`).

### Related Documents
- [04-TECHNOLOGY-STACK.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/04-TECHNOLOGY-STACK.md)
- [05-SYSTEM-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/05-SYSTEM-ARCHITECTURE.md)
- [06-REPOSITORY-STRUCTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/06-REPOSITORY-STRUCTURE.md)
- [08-CURRENT-WORKING-TREE-CHANGES.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/08-CURRENT-WORKING-TREE-CHANGES.md)

# 06 — Repository Structure

- **Title:** Testwise Monorepo Directory & File Structure
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (31 modified files, multiple untracked Question Bank v5 / Practice / Intelligence additions)
- **Overall Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (Directory tree and file counts verified via `find`, `ls`, `git status`, and `docs/project-intelligence/tracking/SOURCE_INVENTORY.json`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document maps the physical layout of the Testwise monorepo across workspaces, deployment definitions, data assets, Python ingestion/enrichment scripts, verification artifacts, and ignored/local files.

### Source Files & Commands Inspected

| Source / Command | Details | Purpose |
| :--- | :--- | :--- |
| `pnpm-workspace.yaml` | Lines 1–43 | Workspace package resolution (`apps/*`, `packages/*`) |
| `.gitignore` | Lines 1–81 | Ignored builds, secrets, uploads, large CSV/JSONL archives |
| `find . -maxdepth 4 ...` | Full clean tree listing | Actual workspace directory structure |
| `ls -la apps/api/src apps/admin/src/pages apps/mobile/src/app deploy/oracle` | Subdirectory listings | Exact backend modules, admin pages, mobile routes, deploy scripts |
| `git status --short` / `git ls-files --others --exclude-standard` | Modified & untracked listings | Working-tree additions |

---

## 2. Top-Level Monorepo Layout

```text
testwise/
├── package.json                  # Root monorepo scripts (build:shared, dev:*, db:*, typecheck, test, questions:*)
├── pnpm-workspace.yaml           # Workspaces: apps/*, packages/*; allowBuilds + CVE overrides
├── pnpm-lock.yaml                # Locked dependency graph
├── tsconfig.base.json            # Base TypeScript config (ES2022, strict, declaration)
├── docker-compose.yml            # Local dev Postgres 17 (:5433), Redis 7 (:6379), LiveKit v1.9 (:7880-7882)
├── webrun.sh                     # Full-stack local dev launcher (Docker + shared + API + Admin + Mobile Web)
├── CLAUDE.md                     # Production Oracle VM operational instructions
├── .gitignore                    # Excludes secrets, .env*, uploads, native builds, >1MB question-bank archives
├── packages/
│   └── shared/                   # @testwise/shared (19 source files -> compiled dist/)
├── apps/
│   ├── api/                      # @testwise/api (NestJS 11 backend, Prisma schema/migrations, 53 Jest test suites)
│   ├── admin/                    # @testwise/admin (Vite + React 19 admin console SPA)
│   └── mobile/                   # @testwise/mobile (Expo SDK 57 / React Native + Web student app + native DeviceIntegrity)
├── deploy/
│   └── oracle/                   # Production Oracle ARM VM Docker Compose, Dockerfile, Caddyfile, LiveKit, backup & vm.sh
├── data/
│   ├── question-bank-v4*/        # Historical v4 datasets (largely gitignored >1MB archives)
│   └── question-bank-v5/         # [Untracked] Normalized v5 JSONL corpus, taxonomy, index, images manifest, reconciliation report
├── scripts/
│   ├── question-data/            # Python v4/v5 builders, canonical syllabus, AI enrichment & pytest tests
│   ├── pet/                      # Pet companion verification & browser automation scripts
│   └── readiness/                # Browser audit automation scripts
├── docs/
│   ├── DEPLOY-ORACLE.md          # Oracle deployment runbook
│   ├── question-bank/            # [Untracked] Question Bank v5 architecture/migration/findings docs
│   └── project-intelligence/     # [Untracked] This multi-workstream codebase intelligence documentation & tracking
└── audit/                        # Historical readiness/audit logs & screenshots
```

*(Note: Local untracked/gitignored working files in `/` such as `oracle_*.txt`, `rzp-key*.csv`, `.env`, `*.zip`, scraper CSV exports, and `Testwise_Animations_Pack/` are present on disk only and excluded from git/documentation per `.gitignore` and security rules.)*

---

## 3. Workspace Package Breakdown

### 3.1 `packages/shared/` (`@testwise/shared`) — 19 Files

| Path | Lines | Role |
| :--- | :--- | :--- |
| `package.json` / `tsconfig.json` | 18 / 10 | CJS build outputting to `dist/` |
| `src/index.ts` | 16 | Barrel re-export of all 16 source modules |
| `src/enums.ts` | 304 | Shared domain string enums, tournament transitions, public statuses |
| `src/permissions.ts` | 81 | 36 `Permission` keys, 9 `AdminRole` mappings, `hasPermission()` |
| `src/content-blocks.ts` | 782 | `[Untracked]` `ContentBlock`, `SolutionDetails`, `AnswerSpec`, `evaluateAnswerSpec()`, `sanitizeSafeHtml()`, `parseMathSegments()`, `parseLegacyRichText()`, pure-TS `computeCanonicalHash()` |
| `src/schemas.ts` | 571 | Core Zod DTO validation schemas (auth, taxonomy, questions, tournaments, CMS, AI, practice) |
| `src/schemas-m3.ts` | 395 | Tests, attempts, store, orders, results, support, push/campaigns, duel bot schemas |
| `src/config.ts` | 691 | 25-key `CONFIG_REGISTRY` + `ConfigKey` / `ConfigValue` / `PublicAppConfig` types |
| `src/types.ts` | 173 | Core mobile/public DTO interfaces (`AuthResponse`, `MeDto`, `HomeDto`, `Tournament*Dto`) |
| `src/types-m3.ts` | 805 | Test, attempt, store marketplace, order, tournament result, duel, practice & syllabus DTOs |
| `src/format.ts` | 28 | `formatRupees()`, `prizePoolFromTiers()`, `winnerCountFromTiers()`, `pickLang()`, `paiseToCoins()` |
| `src/notifications.ts` | 125 | 8 categories + 50 bilingual `NOTIFICATION_EVENTS` + `renderTemplate()` |
| `src/proctoring.ts` | 498 | Modes, 8 feature switches, `resolveFeatures()`, 34 `FLAG_TYPES`, blocked apps, speech patterns, trust math, Zod contracts & DTOs |
| `src/wallet.ts` | 227 | Coin wallet types, ledger transaction types, rewards, redemptions, shipping/UPI Zod schemas |
| `src/paid-duels.ts` | 90 | Paid coin duel offer schemas, DTOs, `levelForXp()` |
| `src/pet.ts` | 2,610 | Pet animations, actions, micro-events, knowledge base, event rules, tutorials, campaigns, A/B, psychology & collective learning schemas, `PET_DEFAULT_CONFIG` |
| `src/pet-registry.ts` | 762 | `PET_PAGE_REGISTRY` (student routes, modes, themes, subTabs, anchor catalog) |
| `src/enterprise.ts` | 244 | Telemetry, WAF, IP/device blocks, rate limits, alerts, runbooks, exports, GDPR, chargeback/PCI schemas |

### 3.2 `apps/api/` (`@testwise/api`)

```text
apps/api/
├── package.json, tsconfig.json, tsconfig.build.json, nest-cli.json, railway.json
├── .env.example                 # Canonical server env var template (do NOT read .env)
├── prisma/
│   ├── schema.prisma            # Prisma data model & enums (expanded in working tree)
│   ├── migrations/              # SQL migrations (incl. untracked 20261209010000_question_bank_overhaul/)
│   ├── content/                 # Seed content data
│   └── seed.ts, seed-real.ts, seed-original.ts
├── scripts/                     # Load tests, question validation/packaging, untracked questions-cli.ts
├── src/
│   ├── main.ts, app.module.ts, public.controller.ts, student.controller.ts
│   ├── common/                  # 28 files: guards, tokens, Prisma, Redis, WS adapter, storage, audit, filters, specs
│   ├── admin/                   # Admin auth/ops controllers, enterprise controllers, security middleware, monitoring
│   ├── ai/                      # AiService, AiController, untracked AiEnrichmentService & specs
│   ├── app-config/              # AppConfigService & Public/Admin Config controllers + concurrency specs
│   ├── attempts/                # AttemptsService & scoring engine (`scoring.ts`) + specs
│   ├── auth/                    # AuthController, AuthService, FirebaseVerifier, user-mapper + specs
│   ├── catalog/                 # CatalogController & AdminTaxonomyController (5-level syllabus)
│   ├── cms/                     # HomeController & AdminCmsController (banners, home sections) + specs
│   ├── duels/                   # DuelsService, DuelsGateway (/duels), PaidDuelsService, controllers + specs
│   ├── engagement/              # XpService, MissionsService, GameCoinsService + specs
│   ├── notifications/           # NotificationsService, PushWorker, CampaignsService, NotificationScheduler, providers
│   ├── payments/                # PaymentsService, LedgerService, Mock/Razorpay/Paytm providers + specs
│   ├── pet/                     # PetService, PetController, AdminPetController, pet-training.ts + spec
│   ├── practice/                # [Untracked] PracticeModule, PracticeController, PracticeService, IntelligenceService + spec
│   ├── proctoring/              # ProctoringService, ProctoringGateway (/proctor), Attestation, LiveKit, AnswerAnalysis
│   ├── questions/               # QuestionsService, ImportService, controllers + untracked ImportJobs*
│   ├── referral/                # ReferralController, ReferralService + specs
│   ├── results/                 # ResultsService + spec
│   ├── store/                   # StoreService + specs
│   ├── support/                 # Support/FAQ services
│   ├── telemetry/               # TelemetryController, TelemetryService
│   ├── tests/                   # TestsService
│   ├── tournaments/             # TournamentsController, TournamentsService, RegistrationsService + specs
│   └── wallet/                  # WalletController, AdminWalletController, WalletService + specs
└── uploads/, private-uploads/, secrets/   # Runtime directories (gitignored)
```

### 3.3 `apps/admin/` (`@testwise/admin`)

```text
apps/admin/
├── package.json, tsconfig.json, vite.config.ts, index.html, .env.example
├── DESIGN.md, PRODUCT.md, .impeccable/
└── src/
    ├── main.tsx                 # BrowserRouter + QueryClient + lazy-loaded 35 page components across 40+ routes
    ├── index.css                # Tailwind v4 tokens, dark theme, accessible ledger tables, dialog containment
    ├── components/              # Layout, MathText, ui, ErrorBoundary, PetStudioPanels, ProctorOptions,
    │                            # PaidBotControls, AiQuestionGeneratorModal, untracked QuestionContentRenderer
    ├── hooks/                   # Custom React hooks
    ├── lib/                     # api.ts, appearance.ts, diagnostics.ts, diagnostics-react.ts, hooks.ts,
    │                            # untracked question-bank.ts
    └── pages/                   # 35 page files (incl. untracked QuestionQueues.tsx, QuestionEnrichment.tsx,
                                 # QuestionAnalytics.tsx; modified Import.tsx, QuestionEditor.tsx, Questions.tsx, Taxonomy.tsx)
```

### 3.4 `apps/mobile/` (`@testwise/mobile`)

```text
apps/mobile/
├── package.json, tsconfig.json, app.json, app.config.ts, eas.json, eslint.config.js
├── expo-env.d.ts, .env.example, .gitignore
├── DESIGN.md, PRODUCT.md, CLAUDE.md, AGENTS.md, .impeccable/
├── assets/                    # App icons, splash, adaptive icons, pet sprite frames (`assets/pet/`)
├── public/                    # Web PWA icons & manifest.webmanifest
├── scripts/                   # test-api-client.mjs
├── modules/
│   └── device-integrity/      # Custom local Expo native module (`DeviceIntegrity`)
│       ├── expo-module.config.json
│       ├── index.ts
│       ├── src/               # DeviceIntegrityModule.ts, DeviceIntegrityModule.web.ts, DeviceIntegrity.types.ts
│       ├── android/           # AndroidManifest.xml (<queries>, HIDE_OVERLAY_WINDOWS, DETECT_SCREEN_RECORDING),
│       │                      # build.gradle, DeviceIntegrityModule.kt
│       └── ios/               # DeviceIntegrity.podspec, DeviceIntegrityModule.swift
├── android/                   # Prebuilt/generated Android Gradle project (gitignored)
└── src/
    ├── app/                   # Expo Router routes:
    │   ├── _layout.tsx, +html.tsx, +not-found.tsx, index.tsx
    │   ├── (auth)/            # intro, login, register, phone
    │   ├── (tabs)/            # _layout.tsx, home.tsx, arena.tsx, tests.tsx, store.tsx, profile.tsx
    │   ├── onboarding.tsx, join.tsx, analysis.tsx, mistakes.tsx, settings.tsx, privacy.tsx
    │   ├── notifications.tsx, notification-settings.tsx
    │   ├── duels/             # index, challenge/[id], play
    │   ├── exam/              # check.tsx, [attemptId].tsx
    │   ├── orders/            # index, [id]
    │   ├── result/            # [attemptId].tsx
    │   ├── series/            # [slug].tsx
    │   ├── support/           # index, new, [id]
    │   ├── tournament/        # [slug]/index, [slug]/results
    │   └── wallet/            # index, guide, topup, rewards, reward/[id], redemptions, referral
    ├── components/            # 22 root components + 7 store/ components
    ├── i18n/                  # EN/HI translations
    ├── lib/                   # api.ts, session.tsx, routes.ts, push.ts, telemetry.ts, format.ts, math.ts,
    │                          # firebaseAuth.ts, storage.ts, alert.tsx, proctor/* (11 files)
    ├── pet/                   # 21 files: PetProvider, PetBubble, PetPreview, anchors, intelligence,
    │                          # decisionEngine, psychologyProfiler, revenueOptimizer, collectiveLearning, etc.
    ├── theme/                 # Design tokens
    └── types/                 # Empty directory (apps/mobile/src/types/)
```

### 3.5 `deploy/oracle/` & `scripts/`

- **`deploy/oracle/`**: `Dockerfile`, `docker-compose.yml`, `Caddyfile`, `livekit.yaml`, `vm.sh`, `backup.sh`.
- **`scripts/question-data/`**: `build_v5_bank.py`, `canonical_syllabus.py`, `enrich_ai_batch.py`, `test_build_v5_bank.py`, plus earlier v4 data scripts (`18` total files tracked in `SOURCE_INVENTORY.json`).
- **`scripts/pet/`** & **`scripts/readiness/`**: Browser/CDP and headless verification scripts (`browser-check.mjs`, `browser-audit.mjs`, etc.).

---

## 4. Verification Status & Notable Structural Observations

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (Confidence: `HIGH`).
- **Structural Observations:**
  1. `apps/mobile/src/types/` is an empty directory (all shared mobile DTOs are imported directly from `@testwise/shared`).
  2. `apps/mobile/modules/device-integrity/android/build/` contains compiled intermediate Gradle/Kotlin/DEX build artifacts on disk (from local Android builds), while `apps/mobile/android/` is gitignored (`.gitignore:15`).
  3. There is no `apps/mobile/src/app/practice*` directory or file, confirming the mobile student UI has not yet been built for the Question Bank v5 / Practice Engine overhaul.

### Related Documents
- [01-PROJECT-IDENTITY.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/01-PROJECT-IDENTITY.md)
- [07-MODULE-DEPENDENCY-MAP.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/07-MODULE-DEPENDENCY-MAP.md)
- [08-CURRENT-WORKING-TREE-CHANGES.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/08-CURRENT-WORKING-TREE-CHANGES.md)

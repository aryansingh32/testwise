# 07 — Module Dependency Map

- **Title:** Testwise Cross-Package & Internal Module Dependency Map
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (includes new `PracticeModule`, `AiEnrichmentService`, `ImportJobsService`, `content-blocks.ts`, `question-bank.ts`)
- **Overall Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (Verified via `package.json`, `packages/shared/src/*`, `apps/api/src/app.module.ts`, and cross-repo import `rg` scans)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document traces compile-time and runtime dependencies across the four workspace packages (`@testwise/shared`, `@testwise/api`, `@testwise/admin`, `@testwise/mobile`), within `packages/shared/src/`, and across the 13 NestJS `@Module` declarations inside `apps/api/src/app.module.ts`.

### Source Files Inspected

| File | Total Lines | Inspected Range | Purpose |
| :--- | :--- | :--- | :--- |
| `packages/shared/package.json` | 18 | 1–18 | `@testwise/shared` build & export entrypoints |
| `packages/shared/src/index.ts` | 16 | 1–16 | Re-export barrel across 16 shared files |
| `packages/shared/src/*.ts` (all 17 TS files) | 8,402 | Full | Internal imports within `@testwise/shared` |
| `apps/api/package.json` | 75 | 1–75 | `@testwise/shared` workspace dependency |
| `apps/api/src/app.module.ts` | 220 | 1–220 | Root `AppModule` & 13 NestJS module imports/exports |
| `apps/api/src/practice/practice.module.ts` | 12 | 1–12 | `PracticeModule` wiring |
| `apps/api/src/ai/ai.module.ts` | 12 | 1–12 | `AiModule` wiring |
| `apps/admin/package.json` | 33 | 1–33 | `@testwise/shared` workspace dependency |
| `apps/mobile/package.json` | 73 | 1–73 | `@testwise/shared` workspace dependency + `eas-build-post-install` |
| `apps/mobile/modules/device-integrity/index.ts` | 2 | 1–2 | Native Expo module export |

---

## 2. Cross-Package & Cross-Module Dependency Graphs

### 2.1 Workspace Package & Native Module Graph

```mermaid
flowchart LR
  ZOD["zod ^4.6.6"] --> SH["@testwise/shared\n(packages/shared/dist)"]
  SH -->|"workspace:*"| API["@testwise/api\n(apps/api)"]
  SH -->|"workspace:*"| ADM["@testwise/admin\n(apps/admin)"]
  SH -->|"workspace:*"| MOB["@testwise/mobile\n(apps/mobile)"]
  DI["Local Expo Module:\nDeviceIntegrity\n(Kotlin / Swift / Web stub)"] -->|loaded lazily via require| MOB
  PRISMA["Prisma Client\n(@prisma/client)"] --> API
  REDIS["ioredis + Redis WS Adapter"] --> API
```

**Build-Time Coupling Rule (`packages/shared/package.json:5-6`):**
Because `@testwise/shared` specifies `"main": "dist/index.js"` and `"types": "dist/index.d.ts"` rather than `"src/index.ts"`, all three consumers (`api`, `admin`, `mobile`) resolve compiled artifacts in `packages/shared/dist/`. Consequently:
- Local launcher `webrun.sh:68`, `apps/mobile/package.json:70` (`eas-build-post-install`), `apps/api/railway.json:5`, and `deploy/oracle/Dockerfile:25` all explicitly run `pnpm --filter @testwise/shared build` before downstream typechecks/builds.
- `apps/admin/vite.config.ts:7-8` additionally configures `optimizeDeps.include: ['@testwise/shared']` and `build.commonjsOptions.include: [/shared/, /node_modules/]` so Vite ESM bundles can consume `@testwise/shared`'s CommonJS `dist/` output.

### 2.2 Internal Dependency Graph of `packages/shared/src/`

```mermaid
flowchart TD
  IDX["index.ts (barrel)"] --> ENUMS["enums.ts"]
  IDX --> PERMS["permissions.ts"]
  IDX --> CB["content-blocks.ts"]
  IDX --> SCH["schemas.ts"]
  IDX --> SCH3["schemas-m3.ts"]
  IDX --> CFG["config.ts"]
  IDX --> TYP["types.ts"]
  IDX --> TYP3["types-m3.ts"]
  IDX --> FMT["format.ts"]
  IDX --> NOTIF["notifications.ts"]
  IDX --> PROC["proctoring.ts"]
  IDX --> WAL["wallet.ts"]
  IDX --> PD["paid-duels.ts"]
  IDX --> PET["pet.ts"]
  IDX --> PR["pet-registry.ts"]
  IDX --> ENT["enterprise.ts"]

  ENUMS -->|types| PERMS
  ENUMS -->|types| TYP
  ENUMS -->|types| TYP3
  CB -->|schemas & types| SCH
  CB -->|types| TYP3
  PROC -->|proctorOptionsSchema| SCH
  PROC -->|proctorOptionsSchema| SCH3
  PROC -->|ProctorFeatures| TYP3
  PROC -->|FLAG_TYPES, defaults| CFG
  SCH -->|PrizeTier, Eligibility| TYP
  SCH -->|PrizeTier| FMT
  SCH -->|eligibilitySchema| PD
  TYP -->|BannerDto, ExamDto| TYP3
  TYP3 -->|ContinueItemDto, MissionDto| TYP
  PET -->|PET_DEFAULT_CONFIG, petConfigSchema| CFG
  PR -->|re-exported by *| PET
```

*(Note: `types.ts` and `types-m3.ts` have a clean type-only circular reference: `HomeDto` in `types.ts:162-163` uses `import('./types-m3').ContinueItemDto` / `MissionDto`, while `types-m3.ts:18` imports `BannerDto`, `ExamDto` from `./types`. `pet.ts:2` also executes `export * from './pet-registry'`, meaning `index.ts` exports `pet-registry.ts` symbols via `pet.ts`.)*

### 2.3 NestJS Module Graph (`apps/api/src/app.module.ts`)

```mermaid
flowchart TB
  APP["AppModule\n+ SecurityEnforcerMiddleware (*)\n+ ThrottlerGuard (global)\n+ AllExceptionsFilter (global)\n+ HealthController, PetController, AdminPetController, TelemetryController"]

  CORE["@Global() CoreModule\nPrismaService, RedisService, AuditService, TokensService,\nStorageService, PrivateStorageService, AppConfigService,\nUserAuthGuard, AdminAuthGuard, JwtModule, XpService,\nNotificationsService, MissionsService, LedgerService,\nWalletService, GameCoinsService, TelemetryService,\nSecurityEnforcerMiddleware"]

  COMP["CompetitionModule\nAttempts, Payments, Results,\nRegistrations, Store, Tests"]
  NOTIF["NotificationsModule\nPushWorker, Campaigns,\nNotificationScheduler"]
  DUELS["DuelsModule\nDuelsService, DuelsGateway,\nPaidDuelsService"]
  WAL["WalletModule\nReferralService"]
  PROC["ProctoringModule\nProctoring, Gateway, Bus, LiveKit,\nAttestation, AnswerAnalysis"]
  ID["IdentityModule\nAuthService, FirebaseVerifier"]
  ADM["AdminModule\nMonitoringService + Enterprise Controllers"]
  CONT["ContentModule\nQuestionsService, ImportService,\nImportJobsService"]
  PRAC["PracticeModule\nPracticeService, IntelligenceService"]
  TOUR["TournamentsModule\nTournamentsService"]
  CMS["CmsModule\nHomeController, AdminCmsController"]
  AI["AiModule\nAiService, AiEnrichmentService"]

  APP --> CORE
  APP --> COMP
  APP --> NOTIF
  APP --> DUELS
  APP --> WAL
  APP --> PROC
  APP --> ID
  APP --> ADM
  APP --> CONT
  APP --> PRAC
  APP --> TOUR
  APP --> CMS
  APP --> AI

  COMP --> WAL
  COMP --> PROC
  COMP --> ADM
  COMP --> TOUR
  TOUR --> CMS
  COMP --> CMS
```

**Key NestJS Wiring Facts:**
1. **`CoreModule` (`apps/api/src/app.module.ts:107-113`)**: Marked `@Global()`, exporting 18 core infrastructure, auth, engagement, wallet/ledger, telemetry, and security providers so every feature module can inject `PrismaService`, `RedisService`, `AppConfigService`, `AuditService`, `UserAuthGuard`, `AdminAuthGuard`, `XpService`, `NotificationsService`, `MissionsService`, `LedgerService`, `WalletService`, `GameCoinsService`, `TelemetryService`, and `SecurityEnforcerMiddleware` without re-importing them.
2. **Explicit Cross-Module `imports`**:
   - `WalletModule` imports `CompetitionModule` (for `PaymentsService` during top-ups).
   - `ProctoringModule` imports `CompetitionModule` (for `AttemptsService`).
   - `AdminModule` imports `CompetitionModule` (for `PaymentsService`, `ResultsService`, `StoreService`, `TestsService`).
   - `TournamentsModule` imports `CompetitionModule` (for `RegistrationsService`, `TestsService`).
   - `CmsModule` imports `TournamentsModule` and `CompetitionModule`.
3. **Root-Bound Services (`apps/api/src/app.module.ts:213-214`)**: `PetService`, `PetController`, `AdminPetController`, `TelemetryController`, `HealthController`, `ThrottlerGuard`, and `AllExceptionsFilter` are wired directly on `AppModule` rather than inside dedicated sub-modules. Note that `PetService` can inject `AttemptsService` because `CompetitionModule` is imported on `AppModule` (and `PetService` is owned by `AppModule`), and `AdminController` / `EnterpriseMonitoringController` live in `AdminModule` while `TelemetryService` is globally exported from `CoreModule`.
4. **`PracticeModule` & `AiModule` Isolation (`apps/api/src/practice/practice.module.ts:1-12`, `apps/api/src/ai/ai.module.ts:1-12`)**: Neither explicitly imports other feature modules; both rely purely on `@Global() CoreModule` exports (`PrismaService`, `AppConfigService`, `XpService`, `MissionsService`, etc.).

---

## 3. Dependency Consumers of `@testwise/shared` Across Apps

Based on `rg -n "@testwise/shared"` across `apps/`:
- **`apps/api`**: Imported by **46+ files** across auth, catalog, questions, import-jobs, tests, attempts, practice, tournaments, store, payments, wallet, referral, duels, proctoring, pet, telemetry, notifications, cms, admin/enterprise controllers, scripts, and Jest specs.
- **`apps/admin`**: Imported by **18+ files** (`vite.config.ts`, `lib/question-bank.ts`, `components/MathText.tsx`, `components/QuestionContentRenderer.tsx`, `components/ProctorOptions.tsx`, `components/PetStudioPanels.tsx`, `pages/Admins.tsx`, `BusinessIntelligence.tsx`, `Dashboard.tsx`, `Finance.tsx`, `Notifications.tsx`, `PaidDuels.tsx`, `PetStudio.tsx`, `Proctoring.tsx`, `QuestionAnalytics.tsx`, `QuestionEditor.tsx`, `QuestionEnrichment.tsx`, `QuestionQueues.tsx`, `Questions.tsx`, `Results.tsx`, `Settings.tsx`, `Store.tsx`, `TestEditor.tsx`, `TournamentEditor.tsx`, `Tournaments.tsx`, `UserIntelligence.tsx`, `Users.tsx`, `Wallet.tsx`). Note that `Import.tsx` and `Taxonomy.tsx` still contain local copies of shared types (`ARCH-004`).
- **`apps/mobile`**: Imported by **47+ files** across `src/lib/*`, `src/components/*`, `src/pet/*`, and `src/app/*`.

---

## 4. Verification Status & Architectural Gaps

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (Confidence: `HIGH`), verified by `pnpm -r typecheck`.
- **Gap:** `apps/mobile` imports types from `@testwise/shared` (including `AttemptPaperDto`, `PaperQuestion`, `QuestionReview`), which have been extended in the working tree with optional `contentBlocks`, `solutionDetails`, `answerSpec`, and `passage` fields, so `apps/mobile` still typechecks cleanly even though it ignores all of those fields at runtime (`ARCH-001`).

### Related Documents
- [06-REPOSITORY-STRUCTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/06-REPOSITORY-STRUCTURE.md)
- [08-CURRENT-WORKING-TREE-CHANGES.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/08-CURRENT-WORKING-TREE-CHANGES.md)
- [architecture/SHARED-PACKAGES.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/SHARED-PACKAGES.md)
- [architecture/APPLICATION-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/APPLICATION-ARCHITECTURE.md)

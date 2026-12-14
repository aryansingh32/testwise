# 00 — Start Here: Testwise Source-Code Intelligence & Living Knowledge Base

- **Investigation Date:** 2026-12-11 / 2026-12-12
- **Repository:** `/home/unknown/Desktop/projects/testwise` (`testwise`)
- **Branch & Commit:** `main` @ `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty (`31` modified tracked files `+18,849/-1,165` lines + untracked Question Bank v5, Practice Engine, Admin Question Bank Manager & Audit files; `apps/mobile/` is unmodified vs `HEAD`)
- **Audit Scope & Constraint:** Strictly read-only on application code, Prisma schema/migrations, configuration, test suites, and Oracle production VM (`161.118.171.193`). All documentation and inventories sit cleanly under `docs/project-intelligence/`.

---

## 1. Quick Orientation (Pick Your Entry Point)

- **Executive Overview & Status:** [01-PROJECT-IDENTITY.md](./01-PROJECT-IDENTITY.md) · [02-CURRENT-PROJECT-STATUS.md](./02-CURRENT-PROJECT-STATUS.md) · [03-COMPLETE-FEATURE-INVENTORY.md](./03-COMPLETE-FEATURE-INVENTORY.md) · [09-IMPLEMENTATION-STATUS-MATRIX.md](./09-IMPLEMENTATION-STATUS-MATRIX.md)
- **For AI Coding Agents (Low-Token Layered Context):**
  1. Start with [context/PROJECT-CONTEXT-FOR-AI.md](./context/PROJECT-CONTEXT-FOR-AI.md)
  2. Read ONLY your domain sheet: [Frontend](./context/FRONTEND-CONTEXT-FOR-AI.md) · [Backend](./context/BACKEND-CONTEXT-FOR-AI.md) · [Question Bank](./context/QUESTION-BANK-CONTEXT-FOR-AI.md) · [Business](./context/BUSINESS-CONTEXT-FOR-AI.md) · [Admin](./context/ADMIN-CONTEXT-FOR-AI.md) · [Pet & AI](./context/PET-CONTEXT-FOR-AI.md)
  3. Locate exact code files via [FEATURE-TO-FILE-MAP.md](./context/FEATURE-TO-FILE-MAP.md) & verify blast radius in [CHANGE-IMPACT-GUIDE.md](./context/CHANGE-IMPACT-GUIDE.md)
- **Full Master Directory:** [context/DOCUMENTATION-INDEX.md](./context/DOCUMENTATION-INDEX.md)

---

## 2. Measured Investigation Coverage & Platform Footprint

All figures below come directly from [COVERAGE_SUMMARY.json](./tracking/COVERAGE_SUMMARY.json), [SOURCE_INVENTORY.json](./tracking/SOURCE_INVENTORY.json), [ROUTE_INVENTORY.json](./tracking/ROUTE_INVENTORY.json), [API_INVENTORY.json](./tracking/API_INVENTORY.json), [DATABASE_MODEL_INVENTORY.json](./tracking/DATABASE_MODEL_INVENTORY.json), [FINDINGS.json](./tracking/FINDINGS.json), and [VERIFICATION_RESULTS.json](./tracking/VERIFICATION_RESULTS.json):

| Dimension | Exact Measured Count | Notes / Denominator Details |
|---|---:|---|
| **Workspace Applications** | **4** | `@testwise/shared`, `@testwise/api`, `@testwise/admin`, `@testwise/mobile` |
| **Baseline Inventoried Files** | **680** | `628` text source files (`330,728` lines) + `52` binary/redacted entries |
| **Core App Code Inspected** | **465 / 509** files (**94.49%** tool-read / **95.20%** combined lines) | Excludes historical docs, CSV/JSON datasets & root artifacts; `164,805 / 174,416` lines direct `read_file`; all `44` uninspected core files are Android Gradle/manifest/wrapper boilerplate (`MainActivity.kt`/`MainApplication.kt`), `.impeccable`/`DESIGN.md`/`PRODUCT.md`/`AGENTS.md`, `eslint.config.js`/`expo-env.d.ts`/`tsconfig.build.json`, and `jee-advanced.json` seed |
| **Student Routes (`apps/mobile`)** | **44** route/layout files | Plus **2** absent referenced routes (`/practice`, `/roadmap`) |
| **Admin SPA Routes (`apps/admin`)** | **47** `<Route>` entries | Across `35` page files & `33` sidebar links (`9` Admin roles × `36` permissions) |
| **Live Browser Views (Fixture Web)** | **34** | Headless Chrome `143.0.7499.169` across `320px–1440px` (`0` overflow failures) |
| **Frontend Modules Tracked** | **107** | `29` mobile UI + `21` mobile Pet + `15` admin shared + `35` admin page + `7` admin lib/hooks |
| **Backend HTTP & Realtime Surface** | **461** HTTP handlers (`45` controllers) · **31** WS events | `/duels` & `/proctor` Socket.IO namespaces + LiveKit SFU (`34` HTTP endpoints `BACKEND_ONLY`, `3` `403`-disabled) |
| **Database Schema & Local PG DB** | **128** models · **67** enums · **30** migrations | `1,860` schema fields; `3` unreferenced models (`NotificationChannel`, `PaymentProvider`, `DataSubjectRequest`); local DB: `83,420` `Question` rows |
| **Admin Controls & `AppConfig`** | **33** panels · **25** config keys | `19` public / `6` private `AppConfig` keys |
| **Verified Feature Inventory** | **32** `FEAT-*` capabilities (`29` matrix rows) | Using the canonical 14-tag implementation taxonomy |
| **Confirmed Finding IDs** | **156** | `ARCH`(6), `DB`(12), `API`(10), `QB`(13), `FE`(6), `ADM`(32), `LRN`(9), `CMP`(13), `FIN`(11), `PET`(12), `SEC`(10), `PERF`(8), `UX`(8), `A11Y`(6) |
| **Automated Command Checks** | **11** run (`10` pass, `1` fail) | `routes.test.mjs` fails (`join` omitted from `STUDENT_ROUTES`); `Api` Jest uses mocked Prisma (`53/53` suites, `407/407` tests) |

---

## 3. Core Architecture & Key Domain Reports

| Domain | Start Reading Here | Cross-Reference Matrix / Inventory |
|---|---|---|
| **Architecture & Working Tree** | [05-SYSTEM-ARCHITECTURE.md](./05-SYSTEM-ARCHITECTURE.md) | [08-CURRENT-WORKING-TREE-CHANGES.md](./08-CURRENT-WORKING-TREE-CHANGES.md) · [architecture/SHARED-PACKAGES.md](./architecture/SHARED-PACKAGES.md) |
| **Student Frontend & Live UI** | [frontend/FRONTEND-OVERVIEW.md](./frontend/FRONTEND-OVERVIEW.md) | [COMPLETE-ROUTE-INVENTORY.md](./frontend/COMPLETE-ROUTE-INVENTORY.md) · [UI-UX-AUDIT.md](./frontend/UI-UX-AUDIT.md) · [SCREENSHOT-INDEX.md](./frontend/SCREENSHOT-INDEX.md) |
| **User Journeys** | [user-flows/USER-JOURNEY-OVERVIEW.md](./user-flows/USER-JOURNEY-OVERVIEW.md) | `17` flow docs (`AUTHENTICATION` through `FAILURE-AND-RECOVERY-JOURNEYS`) |
| **Backend & APIs** | [backend/BACKEND-OVERVIEW.md](./backend/BACKEND-OVERVIEW.md) | [COMPLETE-API-REFERENCE.md](./backend/COMPLETE-API-REFERENCE.md) · [API-CALLER-MATRIX.md](./backend/API-CALLER-MATRIX.md) |
| **Database & Lifecycle** | [database/DATABASE-OVERVIEW.md](./database/DATABASE-OVERVIEW.md) | [COMPLETE-DATA-DICTIONARY.md](./database/COMPLETE-DATA-DICTIONARY.md) · [DATA-INTEGRITY.md](./database/DATA-INTEGRITY.md) |
| **Question Bank v5** | [question-bank/QUESTION-BANK-OVERVIEW.md](./question-bank/QUESTION-BANK-OVERVIEW.md) | [CURRENT-DATASET-STATUS.md](./question-bank/CURRENT-DATASET-STATUS.md) · [QUESTION-BANK-INTEGRATION-MATRIX.md](./question-bank/QUESTION-BANK-INTEGRATION-MATRIX.md) |
| **Learning & Practice** | [learning/LEARNING-SYSTEM-OVERVIEW.md](./learning/LEARNING-SYSTEM-OVERVIEW.md) | [PRACTICE-ENGINE.md](./learning/PRACTICE-ENGINE.md) · [ROADMAP-ENGINE.md](./learning/ROADMAP-ENGINE.md) |
| **Competitions & Proctoring** | [competitions/COMPETITION-OVERVIEW.md](./competitions/COMPETITION-OVERVIEW.md) | [BOTS-AND-FAIRNESS.md](./competitions/BOTS-AND-FAIRNESS.md) · [PROCTORING-AND-ANTI-CHEAT.md](./competitions/PROCTORING-AND-ANTI-CHEAT.md) |
| **Monetization & Ledger** | [business/BUSINESS-MODEL-OVERVIEW.md](./business/BUSINESS-MODEL-OVERVIEW.md) | [COMPLETE-REVENUE-STREAMS.md](./business/COMPLETE-REVENUE-STREAMS.md) · [BUSINESS-RISKS-AND-DEPENDENCIES.md](./business/BUSINESS-RISKS-AND-DEPENDENCIES.md) |
| **Admin Panel & Ops** | [admin/ADMIN-OVERVIEW.md](./admin/ADMIN-OVERVIEW.md) | [ADMIN-CONTROL-INVENTORY.md](./admin/ADMIN-CONTROL-INVENTORY.md) · [ADMIN-TO-RUNTIME-MATRIX.md](./admin/ADMIN-TO-RUNTIME-MATRIX.md) |
| **Pet Companion & AI** | [pet/PET-OVERVIEW.md](./pet/PET-OVERVIEW.md) | [ADMIN-CONFIGURATION-CONNECTIONS.md](./pet/ADMIN-CONFIGURATION-CONNECTIONS.md) · [AI-INTEGRATIONS.md](./pet/AI-INTEGRATIONS.md) |
| **Security & Scalability** | [security/SECURITY-ARCHITECTURE.md](./security/SECURITY-ARCHITECTURE.md) | [CONFIRMED-SECURITY-FINDINGS.md](./security/CONFIRMED-SECURITY-FINDINGS.md) · [performance/PERFORMANCE-OVERVIEW.md](./performance/PERFORMANCE-OVERVIEW.md) |
| **Deployment & Verification** | [infrastructure/DEPLOYMENT-ARCHITECTURE.md](./infrastructure/DEPLOYMENT-ARCHITECTURE.md) | [verification/CONFIRMED-FINDINGS.md](./verification/CONFIRMED-FINDINGS.md) · [verification/BUILD-AND-TEST-RESULTS.md](./verification/BUILD-AND-TEST-RESULTS.md) · [verification/HISTORICAL-REPORT-RECONCILIATION.md](./verification/HISTORICAL-REPORT-RECONCILIATION.md) |

---

## 4. Machine-Readable Inventories (`tracking/*.json`)

All `12` JSON files live under [tracking/](./tracking/):
- `SOURCE_INVENTORY.json`, `AUDIT_PROGRESS.json`, `AGENT_PROGRESS.json`, `COVERAGE_SUMMARY.json`
- `ROUTE_INVENTORY.json`, `API_INVENTORY.json`, `COMPONENT_INVENTORY.json`, `DATABASE_MODEL_INVENTORY.json`
- `ADMIN_CONTROL_INVENTORY.json`, `FEATURE_INVENTORY.json`, `FINDINGS.json`, `VERIFICATION_RESULTS.json`

# Investigation Completeness & Denominator Disclosure Report

- **Title:** Exhaustive Scope Coverage, Measured Denominators & Verified Boundaries
- **Investigation Date:** 2026-12-11 / 2026-12-12
- **Repository Branch:** `main`
- **Commit Hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status:** Dirty (`31` modified tracked files `+18,849/-1,165` lines + untracked Question Bank v5 / Practice / Admin / Audit files)
- **Status:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (Codebase, Local DB, Builds, Fixture Chrome Web) / `UNKNOWN` (Oracle Production VM & Native iOS/Android Hardware)
- **Confidence:** `HIGH`

---

## 1. Honest Application Code vs. Total Repository Coverage

Per project investigation rules, coverage is reported transparently against BOTH the **core application codebase** and the **full repository baseline** (including large historical docs, CSV/JSON datasets, and native Gradle templates):

| Coverage Tier | Files Inspected / Total | Direct Tool-Read Lines / Total | Combined Inspected Lines / Total | Uninspected Explanation |
|---|---:|---:|---:|---|
| **Application Source, Schema, Migrations & Deploy (`packages/shared`, `apps/api/src`, `apps/api/prisma/{schema.prisma,migrations}`, `apps/admin/src`, `apps/mobile/src`, `apps/mobile/modules`, `deploy/oracle`)** | **389 / 389** (`100.0%`) | `FULL_TOOL_READ` (`100%` lines read via `read_file`) | **389 / 389** (`100.0%`) | **0** application source or migration files missed (`Reviewer 2` independently verified `0` files with `inspected_lines == 0`) |
| **Core Non-Data Baseline Bucket (`509` text files excl. `historical-docs`, `data/`, `root` CSVs, `medmcqa.json`)** | **465 / 509** (`91.36%`) | **164,805 / 174,416** (`94.49%`) | **166,049 / 174,416** (`95.20%`) | **`44`** files uninspected line-by-line: `21` Android Gradle/manifest/res wrappers (`MainActivity.kt`, `MainApplication.kt`, `build.gradle`, `res/*.xml`), `16` `apps/mobile` root/meta (`.impeccable/*`, `AGENTS.md`, `PRODUCT.md`, `eslint.config.js`, `expo-env.d.ts`, `manifest.webmanifest`), `5` `apps/admin` root/meta (`.impeccable/*`, `DESIGN.md`, `PRODUCT.md`, `tsbuildinfo`), `1` `apps/api/tsconfig.build.json`, `1` `jee-advanced.json` (`5,977`L seed dataset) |
| **Full Repository Baseline (`SOURCE_INVENTORY.json`: all text source/data/historical files)** | **496 / 628** (`78.98%`; `424` doc-cited) | **167,959 / 330,728** (`50.78%`) | **170,312 / 330,728** (`51.50%`) | Remaining `81` non-core files = `47` historical audit reports/plans (`42,040`L), `20` root scrapers/HTML/CSVs (`7,144`L), `16` Hindi pilot artifacts (`12,572`L), `1` `medmcqa.json` (`15,602`L); plus `52` excluded secret/binary files (`680` total entries) |

*(Exact values are automatically generated in [COVERAGE_SUMMARY.json](../tracking/COVERAGE_SUMMARY.json) and [SOURCE_INVENTORY.json](../tracking/SOURCE_INVENTORY.json).)*

---

## 2. Independent Surface Parity Verification (`1:1` Match)

| Tracked Surface | Live Repository Ground Truth | Knowledge Base Inventory | Verification Result |
|---|---|---|---|
| **Applications / Workspace Packages** | `4` (`@testwise/shared`, `@testwise/api`, `@testwise/admin`, `@testwise/mobile`) | `COVERAGE_SUMMARY.json` & `04-TECHNOLOGY-STACK.md` | **Verified 1:1** |
| **Mobile Routes (`apps/mobile/src/app`)** | `44` route/layout `.tsx` files + `2` absent Pet/API links (`/practice`, `/roadmap`) | `ROUTE_INVENTORY.json` (`44` + `2`), `COMPLETE-ROUTE-INVENTORY.md` | **Verified 1:1** |
| **Admin SPA Routes & Pages (`apps/admin`)** | `47` nested `<Route>` elements in `main.tsx` (`1` `<Layout />` shell), `35` `.tsx` files (`PaidDuels` embedded), `33` sidebar links | `ROUTE_INVENTORY.json` (`47`), `admin/pages/*.md` (`34`) + `PET-STUDIO.md` (`1`) = `35` | **Verified 1:1** |
| **Backend Controllers & HTTP API** | `45` `@Controller` classes (`461` HTTP decorators: `193` GET, `189` POST, `29` PUT, `20` PATCH, `30` DELETE) across `13` Nest modules | `API_INVENTORY.json` (`461`), `COMPLETE-API-REFERENCE.md`, `API-CALLER-MATRIX.md` | **Verified 1:1** |
| **WebSocket Gateways & Events** | `2` Socket.IO namespaces (`/duels`, `/proctor`) + LiveKit SFU (`31` documented event rows) | `API_INVENTORY.json` (`31`), `WEBSOCKET-EVENTS.md` | **Verified 1:1** |
| **Prisma Schema & Local DB** | `128` models, `67` enums, `1,860` fields, `30` migrations (`129` PG tables locally; `3` unreferenced models) | `DATABASE_MODEL_INVENTORY.json` (`128`/`67`/`30`), `COMPLETE-DATA-DICTIONARY.md` | **Verified 1:1** |
| **Frontend Modules & Components** | `29` mobile UI + `21` mobile Pet + `15` admin shared + `35` admin page + `7` admin `lib`/`hooks` (`107` total) | `COMPONENT_INVENTORY.json` (`107`), `COVERAGE_SUMMARY.json` (`107`) | **Verified 1:1** |
| **Admin Controls & `AppConfig`** | `33` panel surfaces + `25` `CONFIG_REGISTRY` keys (`19` public, `6` private) + `36` permissions × `9` roles | `ADMIN_CONTROL_INVENTORY.json`, `ADMIN-TO-RUNTIME-MATRIX.md`, `ADMIN-PERMISSIONS.md` | **Verified 1:1** |
| **Confirmed Findings** | `156` unique finding IDs across `14` prefixes (`ARCH`, `DB`, `API`, `QB`, `FE`, `ADM`, `LRN`, `CMP`, `FIN`, `PET`, `SEC`, `PERF`, `UX`, `A11Y`) | `FINDINGS.json` (`156`), `CONFIRMED-FINDINGS.md` (`156`) | **Verified 1:1** |

---

## 3. Verification Boundaries & Remaining Limitations

All boundaries remain explicitly separated from verified facts (see [UNVERIFIED-AREAS.md](./UNVERIFIED-AREAS.md)):
1. **Oracle VM Production (`161.118.171.193`):** Not accessed under read-only operational constraints; deployed schema, `AppConfig` runtime state, container builds (`PetStudio` asset gap), and v5 dataset sync status are **`UNKNOWN`**.
2. **Physical Native Devices (`adb devices = 0`):** Browser CDP rendering (`34` views) does **not** prove Play Integrity, Apple App Attest, Android `FLAG_SECURE`, ML Kit face detection, or `@livekit/react-native`.
3. **Live Third-Party Gateways & APIs:** Razorpay live checkout/webhooks, real Firebase Auth tokens, Coarena LLM HTTP completions, and FCM/APNs push dispatches were verified structurally and via mocks/unit tests only.
4. **Automated Test Limits:** `apps/api` Jest tests (`53/53` suites, `407/407` tests) mock Prisma (`0` Supertest DB integration tests); `apps/admin` has `0` automated test or lint scripts; `scripts/readiness/routes.test.mjs` currently fails (`1/2`) on `join.tsx` omission from `STUDENT_ROUTES`.

---

## 4. Related Documents

- [CROSS-AGENT-REVIEW.md](./CROSS-AGENT-REVIEW.md)
- [RUNTIME-VERIFICATION.md](./RUNTIME-VERIFICATION.md)
- [BUILD-AND-TEST-RESULTS.md](./BUILD-AND-TEST-RESULTS.md)
- [UNVERIFIED-AREAS.md](./UNVERIFIED-AREAS.md)
- [COVERAGE_SUMMARY.json](../tracking/COVERAGE_SUMMARY.json)

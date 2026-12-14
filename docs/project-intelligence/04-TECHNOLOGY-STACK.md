# 04 — Technology Stack

- **Title:** Testwise Technology Stack & Dependency Inventory
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted changes; `pnpm -r typecheck` and `apps/api` Jest tests pass)
- **Overall Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (All package manifests, compiler configs, native Gradle/Podspec files, Dockerfiles, and Python scripts inspected directly)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

This document inventories every language, runtime, framework, database, cache, real-time transport, native SDK, build tool, and infrastructure dependency declared and consumed across all Testwise workspace packages and deployment scripts.

### Source Files Inspected

| File | Total Lines | Inspected Range | Purpose |
| :--- | :--- | :--- | :--- |
| `package.json` | 40 | 1–40 | Root scripts, TypeScript, pnpm overrides |
| `pnpm-workspace.yaml` | 43 | 1–43 | Workspace globs, `allowBuilds`, CVE overrides |
| `tsconfig.base.json` | 11 | 1–11 | Base TS compiler options (`ES2022`, `strict`) |
| `packages/shared/package.json` | 18 | 1–18 | Shared package deps (`zod`, `typescript`) |
| `packages/shared/tsconfig.json` | 10 | 1–10 | CommonJS emit settings |
| `apps/api/package.json` | 75 | 1–75 | Backend NestJS, Prisma, Redis, Jest dependencies |
| `apps/api/tsconfig.json` | 15 | 1–15 | NestJS decorator & CJS settings |
| `apps/api/nest-cli.json` | 6 | 1–6 | Nest CLI build config |
| `apps/api/railway.json` | 12 | 1–12 | Legacy/alternative Railway Railpack config |
| `apps/admin/package.json` | 33 | 1–33 | Admin Vite, React, Tailwind, KaTeX dependencies |
| `apps/admin/tsconfig.json` | 16 | 1–16 | Admin ESNext bundler TypeScript config |
| `apps/admin/vite.config.ts` | 10 | 1–10 | Vite plugins & CJS `@testwise/shared` interop |
| `apps/mobile/package.json` | 73 | 1–73 | Expo SDK 57, RN, LiveKit, ML Kit, Firebase deps |
| `apps/mobile/tsconfig.json` | 21 | 1–21 | Expo TypeScript config |
| `apps/mobile/app.config.ts` | 68 | 1–68 | Dynamic Expo plugins & Firebase config |
| `apps/mobile/app.json` | 126 | 1–126 | Static Expo config & native plugins |
| `apps/mobile/android/app/build.gradle` | 184 | 1–184 | Android Gradle, Hermes/JSC, GMS plugin |
| `apps/mobile/modules/device-integrity/android/build.gradle` | 18 | 1–18 | Native Android Expo module Gradle config |
| `apps/mobile/modules/device-integrity/ios/DeviceIntegrity.podspec` | 23 | 1–23 | Native iOS CocoaPods spec (`ios 16.4`) |
| `docker-compose.yml` | 29 | 1–29 | Local dev Postgres, Redis, LiveKit containers |
| `deploy/oracle/Dockerfile` | 45 | 1–45 | Production multi-stage `node:20-bookworm-slim` & `caddy:2-alpine` |
| `deploy/oracle/docker-compose.yml` | 142 | 1–142 | Production services & tuning flags |

---

## 2. Core Toolchain & Monorepo Management

| Layer | Technology / Version | Source Evidence | Status |
| :--- | :--- | :--- | :--- |
| **Package Manager** | `pnpm` (`12.6.0` in production Docker image) | `deploy/oracle/Dockerfile:7`, `pnpm-workspace.yaml:1-43` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Node.js Runtime** | Node.js `20` (`node:20-bookworm-slim`), `@types/node ^22.18.0` | `deploy/oracle/Dockerfile:3`, `apps/api/package.json:57` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **TypeScript** | `5.9.3` (root, `shared`, `api`, `admin`), `~6.0.3` (`apps/mobile`) | `package.json:25`, `apps/mobile/package.json:60` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **TS Compilation Target** | `ES2022`, `strict: true`, `declaration: true` (overridden `false` in `api`) | `tsconfig.base.json:1-11`, `apps/api/tsconfig.json:10` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Schema Validation** | `zod ^4.6.6` (pinned via `pnpm.overrides` & `pnpm-workspace.yaml`) | `package.json:32`, `packages/shared/package.json:13` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Offline Data Pipeline** | Python 3 (`scripts/question-data/*.py`, `apps/api/scripts/fetch-real-questions.py`) | `scripts/question-data/build_v5_bank.py` (untracked) | `IMPLEMENTED_SOURCE_VERIFIED` |

### Security Dependency Overrides
`pnpm-workspace.yaml:16-43` and `package.json:28-38` enforce workspace-wide transitive CVE patches for `body-parser`, `multer`, `qs`, `@grpc/grpc-js`, `node-forge`, `re2js`, `fast-xml-parser`, `uuid`, `deepmerge-ts`, `minimatch`, `cross-spawn`, `websocket-driver`, `decode-uri-component`, `zod`, `effect`, `engine.io`, `fast-uri`, `ws`, `tar`, and `glob`.

---

## 3. Shared Package (`@testwise/shared`)

- **Location:** `packages/shared/`
- **Compilation:** CommonJS (`"module": "commonjs"`, `"moduleResolution": "node"` -> `dist/*.js` + `dist/*.d.ts`) (`packages/shared/tsconfig.json:3-8`).
- **Runtime Dependencies:** Only `zod ^4.6.6` (`packages/shared/package.json:13`), keeping all schemas, pure-TS SHA-256 hashing (`content-blocks.ts:624-736`), UTF-8 password byte length (`schemas.ts:11-23`), HTML sanitization, and LaTeX parsing runtime-agnostic across Node.js, web browsers, and React Native Hermes.

---

## 4. Backend Stack (`@testwise/api`)

| Category | Technology & Version | Usage in Source | Status |
| :--- | :--- | :--- | :--- |
| **HTTP Framework** | NestJS `^11.1.6` + `@nestjs/platform-express ^11.1.6` | `apps/api/src/main.ts:35`, `apps/api/src/app.module.ts` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **API Docs** | `@nestjs/swagger ^12.1.3`, `swagger-ui-express ^5.0.1` | `apps/api/package.json:26,44` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **ORM & Database** | Prisma `6.10.1` (`prisma`, `@prisma/client`), PostgreSQL `17-alpine` | `apps/api/package.json:50,59`, `deploy/oracle/docker-compose.yml:37` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Unused DB Driver Deps** | `@prisma/adapter-pg ^7.10.1`, `pg ^8.23.1`, `@types/pg ^8.23.1` | Declared in `apps/api/package.json:29,32,40`, **0 imports in `apps/api/src/`** | `CONFIGURED_BUT_NOT_CONSUMED` |
| **Cache, Locks, Pub/Sub** | Redis `7-alpine`, `ioredis ^5.11.1` | `apps/api/src/common/redis.service.ts:3`, `deploy/oracle/docker-compose.yml:61` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Rate Limiting** | `@nestjs/throttler ^6.4.0` + `@nest-lab/throttler-storage-redis ^1.2.0` + `ResilientThrottlerStorage` | `apps/api/src/app.module.ts:190-198` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **WebSockets** | `@nestjs/websockets ^11.2.7`, `@nestjs/platform-socket.io ^11.2.12`, `socket.io ^4.8.4`, `@socket.io/redis-adapter ^8.3.0` | `apps/api/src/common/redis-io.adapter.ts:3`, `apps/api/src/duels/duels.gateway.ts`, `apps/api/src/proctoring/proctoring.gateway.ts` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Auth & Security** | `@nestjs/jwt ^11.0.2`, `bcrypt ^6.0.0`, `helmet ^8.1.0`, `firebase-admin ^14.5.1` | `apps/api/src/main.ts:11`, `apps/api/src/common/tokens.service.ts`, `apps/api/src/auth/firebase-verifier.ts` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Live Video SFU** | LiveKit Server `v1.9` + `livekit-server-sdk ^2.19.1` | `apps/api/src/proctoring/livekit.service.ts`, `deploy/oracle/docker-compose.yml:106` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Files & Spreadsheets** | `exceljs ^4.4.0`, `adm-zip ^0.6.1`, `@resvg/resvg-js ^2.6.2` (devDep) | `apps/api/src/questions/import.service.ts:14-16`, `apps/api/package.json:33,35,51` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Testing** | Jest `^30.5.2`, `ts-jest ^29.4.15`, `@nestjs/testing ^11.1.6` | `apps/api/package.json:49,58,60,64-69` (`53 suites / 407 tests` passing) | `IMPLEMENTED_AND_TEST_VERIFIED` |

---

## 5. Admin Console Stack (`@testwise/admin`)

| Category | Technology & Version | Usage in Source | Status |
| :--- | :--- | :--- | :--- |
| **Build Tool** | Vite `^7.1.7` + `@vitejs/plugin-react ^5.0.3` | `apps/admin/vite.config.ts:1-10` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **UI Framework** | React `^19.1.1` + React DOM `^19.1.1` | `apps/admin/package.json:18-19`, `apps/admin/src/main.tsx` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Routing & Data** | `react-router ^7.18.5`, `@tanstack/react-query ^5.90.2` | `apps/admin/src/main.tsx:1,4` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Styling & Icons** | Tailwind CSS `^4.1.13` (`@tailwindcss/vite`), `lucide-react ^0.544.0` | `apps/admin/vite.config.ts:1`, `apps/admin/src/index.css` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Math Rendering** | `katex ^0.19.0` (`renderToString`, `trust: false`) | `apps/admin/src/components/MathText.tsx:2,73-78` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Realtime & LiveKit** | `socket.io-client ^4.8.4`, `livekit-client ^2.22.4` | `apps/admin/package.json:16,21` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Fonts** | Google Fonts (`Plus Jakarta Sans`, `Noto Sans Devanagari`) | `apps/admin/index.html:9` | `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 6. Mobile & Student Web Stack (`@testwise/mobile`)

| Category | Technology & Version | Usage in Source | Status |
| :--- | :--- | :--- | :--- |
| **App Platform** | Expo SDK `~57.0.33`, Expo Router `~57.0.31`, React Native `0.86.3`, React `19.2.3` | `apps/mobile/package.json:21,37,45,48` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Web Target** | `react-native-web ^0.21.4`, `react-dom 19.2.3`, Metro single-output bundler | `apps/mobile/app.json:41-42`, `apps/mobile/package.json:46,51` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **JS Engine (Android)** | Hermes (`hermesEnabled`) | `apps/mobile/android/app/build.gradle:177-181` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Data & i18n** | `@tanstack/react-query ^5.104.1`, `i18next ^26.4.2`, `react-i18next ^17.0.16`, `expo-localization` | `apps/mobile/package.json:19,35,43,47` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Fonts & UI** | `@expo-google-fonts/plus-jakarta-sans`, `@expo-google-fonts/noto-sans-devanagari`, `@expo/vector-icons`, `expo-linear-gradient`, `react-native-webview` | `apps/mobile/src/app/_layout.tsx:4-15`, `apps/mobile/package.json:7-10,33,52` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Auth & Push** | `@react-native-firebase/app` & `auth ^27.2.0`, `@react-native-google-signin/google-signin ^16.1.5`, `expo-notifications`, `expo-secure-store` | `apps/mobile/app.config.ts:47`, `apps/mobile/app.json:47,76,103-104` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Proctoring & AI/Media** | `@livekit/react-native ^3.0.0`, `@livekit/react-native-webrtc ^144.2.0`, `livekit-client ^2.22.4`, `@react-native-ml-kit/face-detection ^2.0.1`, `@react-native-ml-kit/image-labeling 2.0.0`, `expo-camera`, `expo-audio`, `expo-av`, `expo-speech-recognition`, `expo-screen-capture`, `@expo/app-integrity` | `apps/mobile/package.json:6,9,11-18,24-27,38,40,44` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Custom Native Module** | Local Expo Module `DeviceIntegrity` (`DeviceIntegrityModule.kt`, `DeviceIntegrityModule.swift`, `DeviceIntegrity.podspec` iOS 16.4+) | `apps/mobile/modules/device-integrity/` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Realtime** | `socket.io-client ^4.8.4` | `apps/mobile/package.json:53` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Build & CI** | EAS CLI `>= 16.0.0` (`development` APK, `preview` APK, `production` AAB + Play Store submit), ESLint 9 (`eslint-config-expo`) | `apps/mobile/eas.json:1-24`, `apps/mobile/package.json:58-59` | `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 7. Infrastructure, Proxy & Deployment Stack

| Layer | Technology | Configuration Evidence | Status |
| :--- | :--- | :--- | :--- |
| **Reverse Proxy & TLS** | Caddy 2 (`caddy:2-alpine`) with host networking, Let's Encrypt, zstd/gzip, HSTS | `deploy/oracle/Dockerfile:43-45`, `deploy/oracle/Caddyfile:1-63` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Container Orchestration** | Docker Compose v2 (`docker-compose.yml` local dev; `deploy/oracle/docker-compose.yml` prod) | `docker-compose.yml`, `deploy/oracle/docker-compose.yml` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Database Tuning (Prod)** | Postgres 17 (`max_connections=200`, `shared_buffers=2GB`, `effective_cache_size=12GB`, `jit=off`, `shm_size=1gb`) | `deploy/oracle/docker-compose.yml:41,46-51` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Cache Tuning (Prod)** | Redis 7 (`--appendonly yes`, `--maxmemory 512mb`, `--maxmemory-policy volatile-lru`) | `deploy/oracle/docker-compose.yml:65` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Native Image Build Tools** | `python3`, `make`, `g++`, `openssl`, `fonts-dejavu-core` (for `bcrypt` & native node addons) | `deploy/oracle/Dockerfile:5` | `IMPLEMENTED_SOURCE_VERIFIED` |
| **Backups & Ops** | Nightly cron `pg_dump` -> gzip (`/opt/testwise/backups`, 14-day retention) + `vm.sh` rsync/deploy helper | `deploy/oracle/backup.sh:1-9`, `deploy/oracle/vm.sh:1-20` | `IMPLEMENTED_SOURCE_VERIFIED` |

---

## 8. Verification Status & Notable Technical Findings

- **Typecheck Status:** `pnpm -r typecheck` passed across `@testwise/shared`, `@testwise/api`, `@testwise/admin`, and `@testwise/mobile` on the current working tree (exit code 0).
- **Test Status:** `pnpm --filter @testwise/api test` passed all **53 test suites / 407 tests**.
- **Anomalies Observed:**
  1. `apps/api/package.json:29,32,40` includes `@prisma/adapter-pg ^7.10.1`, `pg ^8.23.1`, and `@types/pg ^8.23.1` alongside Prisma `6.10.1`, though `@prisma/adapter-pg` and `pg` are never imported in `apps/api/src/` (`CONFIGURED_BUT_NOT_CONSUMED`).
  2. `apps/mobile/package.json:60` uses TypeScript `~6.0.3` and React `19.2.3`, while the rest of the monorepo uses TypeScript `5.9.3` and `apps/admin` uses React `^19.1.1`.
  3. `apps/mobile/android/app/build.gradle:112-116` assigns `signingConfigs.debug` to `buildTypes.release` (meaning local Gradle release builds use debug signing unless overridden or built via EAS managed credentials).
  4. `apps/mobile/package.json:24-25` declares both `expo-audio` and legacy `expo-av`.

### Related Documents
- [01-PROJECT-IDENTITY.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/01-PROJECT-IDENTITY.md)
- [05-SYSTEM-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/05-SYSTEM-ARCHITECTURE.md)
- [architecture/APPLICATION-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/APPLICATION-ARCHITECTURE.md)

# Shared Packages (`@testwise/shared`)

- **Title:** `@testwise/shared` Exhaustive Contract Catalog & Cross-App Drift Audit
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (7 modified files inside `packages/shared/` + uncommitted `content-blocks.ts` & `pet-registry.ts`? Wait: both tracked in HEAD; working-tree diffs are in `enums.ts`, `index.ts`, `schemas.ts`, `schemas-m3.ts`, `types-m3.ts`, plus runtime inspection of `dist/`).
- **Overall Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (Verified by complete line-by-line inspection of all 19 files in `packages/shared/`, Node runtime inspection of compiled `packages/shared/dist/`, and `pnpm -r typecheck` exit `0`)
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

`@testwise/shared` is the single shared TypeScript workspace package serving `@testwise/api`, `@testwise/admin`, and `@testwise/mobile`. Because it depends solely on `zod ^4.6.6`, all validation schemas, canonical enumerations, RBAC permissions, rich content-block parsers, pure-TS SHA-256 hashing, proctoring policies, notification templates, configuration schemas, and DTO types execute identically across Node.js, browser Vite bundles, and React Native / Hermes.

This document catalogs every file, export, schema, enum, config key, notification event, proctoring flag, pet registry entry, and cross-application contract divergence observed directly in source code.

### Source Files Inspected (All 19 Files in `packages/shared/`)

| File | Total Lines | Inspected Range | Responsibility |
| :--- | :--- | :--- | :--- |
| `packages/shared/package.json` | 18 | 1–18 | Package manifest (`dist/` entry points, `zod` dep) |
| `packages/shared/tsconfig.json` | 10 | 1–10 | CommonJS compilation config (`outDir: dist`) |
| `packages/shared/src/index.ts` | 16 | 1–16 | Root re-export barrel across 15 domain modules |
| `packages/shared/src/enums.ts` | 304 | 1–304 | 33 shared enum/type definitions + tournament transitions |
| `packages/shared/src/permissions.ts` | 81 | 1–81 | 36 `Permission` keys, 9 `AdminRole` mappings, `hasPermission` |
| `packages/shared/src/content-blocks.ts` | 782 | 1–782 | `ContentBlock`, `SolutionDetails`, `AnswerSpec`, `evaluateAnswerSpec`, HTML sanitizer, math parser, SHA-256 |
| `packages/shared/src/schemas.ts` | 571 | 1–571 | Auth, taxonomy, v5 question bank, tournaments, CMS, AI, practice Zod schemas |
| `packages/shared/src/schemas-m3.ts` | 395 | 1–395 | Tests, attempts/events, store, coupons/checkout, support, push/campaigns, bots Zod schemas |
| `packages/shared/src/config.ts` | 691 | 1–691 | `CONFIG_REGISTRY` (25 keys: 19 public, 6 private) |
| `packages/shared/src/types.ts` | 173 | 1–173 | Core auth, home, exam, banner, and tournament DTO interfaces |
| `packages/shared/src/types-m3.ts` | 805 | 1–805 | Paper/attempt, store marketplace, order, result, duel, syllabus, and practice DTOs |
| `packages/shared/src/format.ts` | 28 | 1–28 | Currency, prize pool, localization, coin conversion helpers |
| `packages/shared/src/notifications.ts` | 125 | 1–125 | 8 categories, 50 `NOTIFICATION_EVENTS`, template renderer |
| `packages/shared/src/proctoring.ts` | 498 | 1–498 | 8 features, 34 `FLAG_TYPES`, blocked apps, speech matching, attestation/API schemas |
| `packages/shared/src/wallet.ts` | 227 | 1–227 | Wallet/redemption enums, 6 DTOs, 10 Zod schemas, `coinsToPaise` |
| `packages/shared/src/paid-duels.ts` | 90 | 1–90 | Paid duel offer schemas, DTOs, `levelForXp` |
| `packages/shared/src/pet.ts` | 2,610 | 1–2,610 | Companion intelligence/campaigns/analytics Zod schemas, 61 tutorials, `PET_DEFAULT_CONFIG` |
| `packages/shared/src/pet-registry.ts` | 762 | 1–762 | 40-route `PET_PAGE_REGISTRY`, 258 `PET_ANCHOR_CATALOG`, route/theme helpers |
| `packages/shared/src/enterprise.ts` | 244 | 1–244 | 17 telemetry types + 24 enterprise analytics/security/incident/GDPR/PCI schemas |

Cross-app divergence checks also inspected `apps/api/prisma/schema.prisma` (`^enum ` declarations), `apps/api/src/questions/questions.controller.ts` (`290–528`), `apps/api/src/common/storage.service.ts` (`1–139`), `apps/api/src/questions/import.service.ts` (`1–100`), `apps/admin/src/components/MathText.tsx` (`1–470`), `apps/admin/src/components/QuestionContentRenderer.tsx` (`1–120`), `apps/admin/src/pages/Import.tsx` (`1–100`), `apps/admin/src/pages/Taxonomy.tsx` (`1–100`), `apps/admin/src/lib/question-bank.ts` (`1–300`), and `apps/mobile/src/lib/math.ts` (`1–42`).

---

## 2. Package Build Mechanics & Internal Dependency Graph

- **Manifest (`packages/shared/package.json:1-18`, `tsconfig.json:1-10`)**:
  - `"main": "dist/index.js"`, `"types": "dist/index.d.ts"`. Compiles `src/` -> `dist/` with `module: "commonjs"`, `moduleResolution: "node"`, `declaration: true` (extending `../../tsconfig.base.json`).
  - Downstream apps **never** import `packages/shared/src/*` directly; `pnpm build:shared` must run after edits to `packages/shared/src/` (`webrun.sh:68`, `deploy/oracle/Dockerfile:25`, `apps/mobile/package.json:70` `eas-build-post-install`).
  - `apps/admin/vite.config.ts:7-8` enables CommonJS interop (`optimizeDeps.include: ['@testwise/shared']`, `build.commonjsOptions.include: [/shared/, /node_modules/]`).

```mermaid
flowchart TD
  IDX["index.ts (root barrel)"] --> ENUMS["enums.ts"]
  IDX --> PERMS["permissions.ts"]
  IDX --> CB["content-blocks.ts"]
  IDX --> SCH["schemas.ts"]
  IDX --> CFG["config.ts"]
  IDX --> TYP["types.ts"]
  IDX --> FMT["format.ts"]
  IDX --> SCH3["schemas-m3.ts"]
  IDX --> TYP3["types-m3.ts"]
  IDX --> NOTIF["notifications.ts"]
  IDX --> PROC["proctoring.ts"]
  IDX --> WAL["wallet.ts"]
  IDX --> PD["paid-duels.ts"]
  IDX --> PET["pet.ts"]
  IDX --> ENT["enterprise.ts"]
  PET -->|"export *"| PR["pet-registry.ts"]

  ENUMS -->|AdminRole type| PERMS
  ENUMS -->|types| TYP
  ENUMS -->|types| TYP3
  CB -->|schemas & AnswerSpec| SCH
  CB -->|types| TYP3
  PROC -->|proctorOptionsSchema| SCH
  PROC -->|proctorOptionsSchema| SCH3
  PROC -->|ProctorFeatures| TYP3
  PROC -->|FLAG_TYPES, defaults| CFG
  SCH -->|PrizeTier, Eligibility| TYP
  SCH -->|PrizeTier| FMT
  SCH -->|eligibilitySchema| PD
  TYP <-->|"type-only cross-refs"| TYP3
  PET -->|petConfigSchema, PET_DEFAULT_CONFIG| CFG
```

---

## 3. Complete Export Catalog by Source File

### 3.1 `src/index.ts` (Lines 1–16)
Re-exports `*` from all sibling modules except `./pet-registry`, which is re-exported transitively via `pet.ts:2` (`export * from './pet-registry'`).

### 3.2 `src/enums.ts` (Lines 1–304) — 33 Enum/Type Definitions & Lifecycle Rules

`enums.ts` exports 32 runtime `as const` objects with matching string-union `type`s, 1 type-only union (`TestKind`), and 2 tournament state helpers:

| Category | Exported Enums & Constants (`enums.ts`) | Prisma `schema.prisma` Counterpart |
| :--- | :--- | :--- |
| **Core Identity & Audience** | `Language` (`EN`, `HI`), `Audience` (`SCHOOL`, `EXAM`), `ExamCategory` (`SCHOOL`, `COMPETITIVE`), `AdminRole` (`SUPER_ADMIN`, `OPERATIONS`, `CONTENT`, `FINANCE`, `FRAUD`, `SUPPORT`, `SECURITY`, `INCIDENT_COMMANDER`, `DATA_OFFICER`) | `Language`, `Audience`, `ExamCategory`, `AdminRole` |
| **Question Bank Core** | `QuestionType` (`MCQ_SINGLE`, `MCQ_MULTI`, `NUMERIC`), `Difficulty` (`EASY`, `MEDIUM`, `HARD`), `QuestionStatus` (`DRAFT`, `IN_REVIEW`, `APPROVED`, `REJECTED`, `RETIRED`) | `QuestionType`, `Difficulty`, `QuestionStatus` |
| **Question Bank v5 (Working Tree)** | `SyllabusNodeType` (`SUBJECT`, `CHAPTER`, `TOPIC`, `SUBTOPIC`), `ClassificationMethod` (`SOURCE_METADATA`, `RULE`, `AI`, `HUMAN`), `ClassificationStatus` (`PENDING`, `VERIFIED`, `REJECTED`), `AssetKind` (`QUESTION`, `SOLUTION`, `OPTION`, `PASSAGE`), `AssetStatus` (`VERIFIED`, `PENDING`, `FAILED`), `TranslationStatus` (`MISSING`, `AI_DRAFT`, `IN_REVIEW`, `REVIEWED`, `APPROVED`, `REJECTED`), `LicenceStatus` (`UNVERIFIED`, `PENDING_REVIEW`, `CLEARED`, `RESTRICTED`, `OWNED`), `ImportJobStatus` (`PENDING`, `STAGING`, `VALIDATING`, `CLASSIFYING`, `IMPORTING`, `COMPLETED`, `FAILED`, `PAUSED`, `ROLLED_BACK`) | `SyllabusNodeType`, `ClassificationMethod`, `ClassificationStatus`, `AssetKind`, `AssetStatus`, `TranslationStatus`, `LicenceStatus`, `ImportJobStatus` *(alongside legacy `ImportStatus`)* |
| **Practice & Mastery (Working Tree)** | `PracticeMode` (`LEARN`, `PRACTICE`, `EXAM`, `SPEED`, `PYQ`, `ADAPTIVE`, `MISTAKE`, `REVISION`, `CUSTOM`), `PracticeSessionStatus` (`IN_PROGRESS`, `COMPLETED`, `ABANDONED`), `MasteryLevel` (`NOT_STARTED`, `LEARNING`, `NEEDS_REVISION`, `PROFICIENT`, `MASTERED`), `MistakeCategory` (`CONCEPTUAL`, `CALCULATION`, `MISREADING`, `GUESS`, `TIME_PRESSURE`), `QuestionRelationType` (`SIMILAR`, `PREREQUISITE`, `SAME_CONCEPT_DIFFERENT_PATTERN`, `PROGRESSIVE`), `ErrorReportStatus` (`OPEN`, `TRIAGED`, `FIXED`, `DISMISSED`) | `PracticeMode`, `PracticeSessionStatus`, `MasteryLevel`, `MistakeCategory`, `QuestionRelationType`, `ErrorReportStatus` |
| **Tournaments & CMS** | `TournamentStatus` (10 values: `DRAFT`, `SCHEDULED`, `REG_OPEN`, `REG_CLOSED`, `LIVE`, `IN_REVIEW`, `FINAL`, `REWARDS_APPROVED`, `CLOSED`, `CANCELLED`), `TOURNAMENT_TRANSITIONS` (state machine map), `PUBLIC_TOURNAMENT_STATUSES` (9 values, omits `DRAFT`), `TournamentFormat` (`MASS`, `KNOCKOUT`, `LEAGUE`, `DUEL`), `EntryMode` (`FREE`, `PAID`), `RewardType` (`NONE`, `CASH`, `VOUCHER`, `SCHOLARSHIP`, `MERCHANDISE`, `MIXED`), `FundingSource` (`PLATFORM`, `SPONSOR`, `ENTRY_FEES`), `BannerLinkType` (`NONE`, `TOURNAMENT`, `EXAM`, `SERIES`, `URL`), `HomeSectionKey` (`LIVE_TOURNAMENTS`, `CONTINUE_LEARNING`, `DAILY_MISSIONS`, `POPULAR_EXAMS`, `LEADERBOARD`), `TestKind` (type-only: `'TOURNAMENT' \| 'PRACTICE' \| 'MOCK' \| 'SECTIONAL' \| 'PREVIOUS_YEAR'`) | `TournamentStatus`, `TournamentFormat`, `EntryMode`, `RewardType`, `FundingSource`, `BannerLinkType`, `TestKind` *(note `HomeSectionKey` is string-keyed in CMS)* |
| **Store Marketplace** | `StoreSectionKey` (12 keys), `StoreLayoutVariant` (6), `StoreCollectionRuleType` (6), `StoreDiscountScopeType` (3), `StoreDiscountValueType` (2) | Shared-only (stored as string/JSON columns; 59 total `enum` blocks exist in `schema.prisma`, including backend-only enums such as `AuthProvider`, `UserStatus`, `TokenOwner`, `TestStatus`, `OrderKind`, `IncidentSeverity`) |

### 3.3 `src/permissions.ts` (Lines 1–81) — 36 Permissions & 9-Role RBAC Matrix

`Permission` (`permissions.ts:3-42`) defines **24 core** + **12 enterprise** dot-delimited capabilities, evaluated via `hasPermission(role, permission)` (`79-81`):

- **Core (24)**: `dashboard.view`, `content.read`, `content.write`, `content.review`, `tournament.read`, `tournament.write`, `cms.write`, `users.read`, `users.write`, `config.read`, `config.write`, `audit.read`, `admins.manage`, `store.write`, `finance.read`, `finance.write`, `results.write`, `support.read`, `support.write`, `notify.send`, `wallet.read`, `wallet.write`, `proctor.view`, `proctor.act`.
- **Enterprise (12)**: `analytics.read`, `analytics.write`, `security.read`, `security.write`, `incidents.read`, `incidents.write`, `monitoring.read`, `monitoring.write`, `exports.read`, `exports.write`, `payments.read`, `payments.write`.

| `AdminRole` | Count | Granted Permissions (`ROLE_PERMISSIONS`, `permissions.ts:46-77`) |
| :--- | :--- | :--- |
| `SUPER_ADMIN` | 36 | All `Permission` values |
| `OPERATIONS` | 20 | `dashboard.view`, `content.read`, `tournament.read`, `tournament.write`, `cms.write`, `users.read`, `config.read`, `audit.read`, `store.write`, `results.write`, `support.read`, `support.write`, `notify.send`, `finance.read`, `wallet.read`, `proctor.view`, `analytics.read`, `monitoring.read`, `incidents.read`, `security.read` |
| `CONTENT` | 6 | `dashboard.view`, `content.read`, `content.write`, `content.review`, `tournament.read`, `store.write` |
| `FINANCE` | 11 | `dashboard.view`, `tournament.read`, `users.read`, `audit.read`, `finance.read`, `finance.write`, `support.read`, `wallet.read`, `wallet.write`, `payments.read`, `payments.write` |
| `FRAUD` | 14 | `dashboard.view`, `tournament.read`, `users.read`, `users.write`, `audit.read`, `results.write`, `support.read`, `wallet.read`, `proctor.view`, `proctor.act`, `security.read`, `security.write`, `analytics.read`, `exports.read` |
| `SUPPORT` | 7 | `dashboard.view`, `tournament.read`, `users.read`, `support.read`, `support.write`, `finance.read`, `wallet.read` |
| `SECURITY` | 9 | `dashboard.view`, `security.read`, `security.write`, `analytics.read`, `exports.read`, `incidents.read`, `monitoring.read`, `users.read`, `audit.read` |
| `INCIDENT_COMMANDER` | 8 | `dashboard.view`, `incidents.read`, `incidents.write`, `monitoring.read`, `monitoring.write`, `analytics.read`, `security.read`, `exports.read` |
| `DATA_OFFICER` | 6 | `dashboard.view`, `exports.read`, `exports.write`, `analytics.read`, `audit.read`, `users.read` |

### 3.4 `src/content-blocks.ts` (Lines 1–782) — Rich Content, Answer Evaluation & Hashing

1. **Content Block Schemas (`5-73`)**:
   - **Leaf union (`leafContentBlockSchema`)**: `textBlockSchema` (`type: 'text'`, `text`, optional `html`, `format?: 'plain' | 'markdown' | 'html'`), `mathBlockSchema` (`type: 'math'`, `latex`, `display?`), `imageBlockSchema` (`type: 'image'`, `url`, `assetId?`, `alt?`, `caption?`, `width?`, `height?`), `tableBlockSchema` (`type: 'table'`, `headers?`, `rows`, `caption?`), `codeBlockSchema` (`type: 'code'`, `code`, `language?`).
   - **Full union (`contentBlockSchema`)**: adds non-nested `passageBlockSchema` (`type: 'passage'`, `title?`, `body`, `blocks?: LeafContentBlock[]`).
2. **Pedagogical Solution Breakdown (`77-118`)**:
   - `solutionDetailsSchema`: `stepByStep` (`solutionStepSchema`: `stepNumber`, `title?`, `content`, `blocks?`), `shortcutMethod?` (`solutionShortcutSchema`: `timeSavedSec?`), `conceptAndFormula?` (`solutionConceptSchema`: `summary`, `keyFormulas[]`, `chapterTopicNote?`), `whyOthersIncorrect?` (`z.partialRecord(optionLabelEnum, ...)`), `commonMistakes[]`, `hints[]` (`solutionHintSchema`: `level?: 1 | 2 | 3`, `text`, `blocks?`).
3. **7-Variant `AnswerSpec` & Evaluator (`122-276`)**:
   - `answerSpecSchema` discriminated on `kind`: `SINGLE` (`correctLabel`), `MULTI` (`correctLabels[]`), `NUMERIC_EXACT` (`value`, `unit?`), `NUMERIC_TOLERANCE` (`value`, `tolerance >= 0`, `unit?`), `NUMERIC_RANGE` (`min`, `max`, `inclusive?`, `unit?`), `NUMERIC_MULTI` (`values[]`, `tolerance?`, `unit?`), `NUMERIC_DISJOINT` (`ranges[]`, `unit?`). Validates `max >= min` via `.superRefine()`.
   - `evaluateAnswerSpec(spec, given, multiSelectPolicy: MultiSelectPolicy = 'ALL_OR_NOTHING')` (`221-276`): uses `NUMERIC_EPS = 1e-9` floating-point tolerance; supports `PARTIAL` credit ratio (`chosen.length / correct.size`, rounded to 4 decimals when zero wrong labels are chosen) on `MULTI` questions.
4. **HTML Sanitizer & Math Parser (`280-620`)**:
   - `sanitizeSafeHtml(html)` (`323-342`): strips null bytes, dangerous tags (`script`, `style`, `iframe`, `object`, `embed`, `svg`, `math`), comments, `on*=` handlers, and `javascript:`/`vbscript:`/`data:text/html` over up to **5 passes**, keeping **20 tags** (`SAFE_HTML_TAGS`: `b`, `strong`, `i`, `em`, `u`, `sub`, `sup`, `br`, `p`, `code`, `pre`, `ul`, `ol`, `li`, `table`, `thead`, `tbody`, `tr`, `td`, `th`) with numeric `colspan`/`rowspan` (1–100) only on `td`/`th`, and using a `$`-aware `HTML_TAG_RE` so `$a<b$ and $c>d$` is never mistaken for an HTML tag.
   - `parseMathSegments(text)` (`406-506`): parses `$...$`, `$$...$$`, `\(...\)`, `\[...\]`, nested `\begin{env}...\end{env}`, handles escaped `\$`, and applies `looksLikeCurrencyProse()` so prices such as `$10` stay plain text.
   - `parseLegacyRichText(input, images?)` (`570-620`): splits legacy text on `<table>`, `<pre><code>`, and fenced Markdown code blocks, parses text/math segments, and appends image blocks.
5. **Canonical Deduplication (`624-782`)**:
   - Pure-TypeScript FIPS 180-4 SHA-256 implementation (`sha256Hex` + `encodeUtf8Bytes`, zero Node `crypto` dependency so React Native & browser bundles run identically).
   - `normalizeCanonicalText(raw)` (`746-758`) applies NFKC, straightens smart quotes/dashes, strips HTML tags and `&nbsp;`, collapses whitespace, and lowercases.
   - `computeCanonicalHash(input)` (`764-782`) hashes normalized `type`, `passageText`, `stem`, and `opts` separated by `\u001f`.

### 3.5 `src/schemas.ts` (Lines 1–571) — Core & Question Bank v5 Schemas

- **Password & Auth**: `utf8ByteLength` (`11-23`), `MAX_PASSWORD_BYTES = 72` (`26`), `registerSchema`, `loginSchema`, `refreshSchema`, `onboardingSchema` (requires `classLevel` when `audience === 'SCHOOL'`), `preferencesSchema`, `adminLoginSchema`, `adminCreateSchema` (9 roles, >=10-char password <=72 UTF-8 bytes).
- **Taxonomy & v5 Question Bank**: `examSchema`, `subjectSchema`, `chapterSchema`, `topicSchema`, `subtopicSchema`, `examSubjectSchema`, `examSyllabusNodeSchema`, `questionPassageSchema`, `OPTION_LABELS = ['A'..'F']`, `questionOptionSchema`, `questionSchema` (validates via `validateQuestionAnswer` at `274-300`, accepting either `answerSpec` `NUMERIC_*` or legacy `correctNumeric`), `questionRelationSchema`, `questionErrorReportCreateSchema`, `questionErrorReportResolveSchema`, `questionReviewSchema`, and 25-column `QUESTION_IMPORT_COLUMNS` (`308-330`).
- **Tournaments & CMS**: `prizeTierSchema`, `eligibilitySchema`, `tournamentSchema` (validates chronological dates, `entryMode`/`entryFeePaise`, capacity, non-overlapping rank tiers), `tournamentTransitionSchema`, `ruleChangeSchema`, `bannerSchema`, `homeSectionUpdateSchema`, `userStatusSchema`.
- **AI & Practice (Working Tree)**: `aiGenerateQuestionsSchema`, `aiEnhanceQuestionSchema`, `aiExplainQuestionSchema`, `practiceSessionCreateSchema` (`mode`: 9 `PracticeMode` values, `count` 1..100 default 15, `timeLimitSec` 30..14400), `practiceAnswerSubmitSchema`.

### 3.6 `src/schemas-m3.ts` (Lines 1–395) — Tests, Store, Payments, Engagement & Duels

- **Tests & Attempts**: `testSchema` (1..20 sections, up to 500 questions/section), `assembleSchema` (`chapterId`, `topicId`, `subtopicId`, `examYear`, `bilingualOnly`, `hasSolution`, `count` 1..200), `questionBookmarkSchema`, `answerSchema`, `saveAnswersSchema`, `attemptEventSchema` (13 telemetry/proctor event types, strict `meta`, enforces `clientSessionId` when `sequence` present, signal-type matching on `CAMERA_SIGNAL` / `MIC_SIGNAL`).
- **Store & Payments**: `seriesSchema`, `seriesReviewSchema`, `storeSectionUpdateSchema` (12 sections, 6 layout variants), `storeCollectionSchema`, `storeDiscountEventSchema` (XOR % vs flat + chronological + exam guard), `couponSchema` (XOR % vs flat), `checkoutSchema`, `razorpayVerifySchema`, `refundRequestSchema`.
- **Results, Support, Push & Duels**: `resultActionSchema`, `rewardActionSchema` (`PAY_COINS` option), `faqSchema`, `notificationSchema`, `ticketCreateSchema` (6 categories incl. `DATA_DELETION`), `ticketReplySchema`, `deviceSchema` (`FCM`/`APNS`), `notificationPrefsSchema`, `campaignSchema` (`ALL`/`USERS`/`TOURNAMENT`/`EXAM`/`SEGMENT` + channel/target refinements), `templateUpdateSchema`, `botPersonaSchema` (`ratingMax >= ratingMin`).

### 3.7 `src/types.ts` (1–173) & `src/types-m3.ts` (1–805) — Shared DTO Interfaces

- **`types.ts` (12 exports)**: `AuthTokens`, `MeDto`, `AuthResponse`, `ExamDto`, `BannerDto`, `EventAdDto`, `TournamentCardDto`, `TournamentDetailDto`, `HomeSectionDto`, `LeaderboardEntryDto`, `HomeDto`, `Paginated<T>`.
- **`types-m3.ts` (41 exports)**:
  - *Tests & Attempts*: `AttemptStatus`, `AnswerKeyPolicy`, `PaperOption` *(with optional `contentBlocks`)*, `QuestionPassageDto`, `PaperQuestion` *(with optional `contentBlocks`, `passageId`, `passage`, `expectedTimeSec`)*, `PaperSection`, `SavedAnswer`, `AttemptPaperDto`, `QuestionReview` *(with optional `solutionBlocks`, `solutionDetails`, `misconceptionTags`, `answerSpec`)*, `SectionScore`, `AttemptResultDto`, `TestCardDto`.
  - *Store Marketplace*: `StoreSubjectRefDto`, `StoreExamRefDto`, `StoreActiveCouponDto`, `SeriesReviewDto`, `SeriesDiscountEventSummaryDto`, `SeriesCardDto`, `SeriesDetailDto`, `StoreCategoryTileDto`, `StoreCollectionViewAllParams`, `StoreSectionFeedDto`, `StoreMarketplaceDto`, `StoreCatalogPageDto`.
  - *Orders & Tournaments*: `OrderStatus`, `OrderDto`, `CheckoutDto`, `RegistrationState`, `MyTournamentStateDto`, `LeaderboardRowDto`, `TournamentResultDto`, `MyTournamentRowDto`.
  - *Engagement & Duels*: `MissionDto`, `NotificationDto`, `FaqDto`, `TicketDto`, `ContinueItemDto`, `DuelPlayerDto`, `DuelQuestionDto`, `DuelScoreDto`, `DuelQuestionResultDto`, `DuelFinishedDto`, `DuelProfileDto`, `DuelHistoryDto`, `DuelLeaderRowDto`.
  - *Practice & Syllabus (Working Tree)*: `UserTopicMasteryDto`, `SyllabusNodeDto`, `QuestionRelationDto`, `QuestionErrorReportDto`, `PracticeSessionQuestionDto`, `PracticeSessionAnswerDto`, `PracticeSessionDto`, `PracticeAnswerResultDto`, `PracticeBrowseTopicDto`, `PracticeBrowseChapterDto`, `PracticeBrowseSubjectDto`, `PracticeWeakTopicDto`, `PracticeBrowseDto`.

### 3.8 `src/config.ts` (Lines 1–691) — `CONFIG_REGISTRY` (25 Keys)

Exports `CONFIG_REGISTRY`, `ConfigKey`, `ConfigValue<K>`, `CONFIG_KEYS`, and `PublicAppConfig`:
- **Public (`19` keys)**: `pet.published`, `auth.methods`, `policy.money`, `policy.age`, `app.status`, `features.flags`, `exam.integrity`, `results.policy`, `gamification.xp`, `gamification.missions`, `legal.links`, `support.contact`, `duels.settings`, `wallet.settings`, `referral.settings`, `crm.copy`, `duels.paid`, `gamification.coins`, `proctoring.policy`. *(Note: backend `AppConfigService` strips sensitive fields from `pet.published`, `duels.settings`, and `proctoring.policy` via `SERVER_ONLY` before sending `/v1/config`.)*
- **Private (`6` keys, `public: false`)**: `pet.draft`, `payments.gateway`, `duels.bots`, `payments.policy`, `notifications.schedule`, `ai.settings`.

*(Full key-by-key schema fields, defaults, and redaction rules are cataloged in [CONFIGURATION-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/CONFIGURATION-ARCHITECTURE.md).)*

### 3.9 `src/format.ts` (Lines 1–28)

Exports `formatRupees(paise)` (`en-IN` `₹`), `prizePoolFromTiers(tiers)`, `winnerCountFromTiers(tiers)`, `pickLang(en, hi, lang)`, and `paiseToCoins(paise, coinValuePaise)` (`Math.ceil`).

### 3.10 `src/notifications.ts` (Lines 1–125)

- **`NotificationCategory` (8)** & `CATEGORY_INFO` (`19-28`): `TOURNAMENTS`, `DUELS`, `RESULTS`, `PAYMENTS` (`mutable: false`), `LEARNING`, `ACCOUNT` (`mutable: false`), `SUPPORT`, `PROMOTIONS`.
- **`NOTIFICATION_EVENTS` (50 keys)** + `NotificationEventKey`, `NOTIFICATION_EVENT_KEYS`, `TemplateVar`, `renderTemplate(text, vars, lang)` (`46-125`):
  - *Proctor & Tournaments (13)*: `PROCTOR_AUTO_WARNING`, `PROCTOR_TERMINATED`, `PROCTOR_WARNING`, `TOURNAMENT_REGISTERED`, `TOURNAMENT_WAITLISTED`, `TOURNAMENT_WAITLIST_PROMOTED`, `TOURNAMENT_REGISTRATION_CANCELLED`, `TOURNAMENT_STARTING_SOON`, `TOURNAMENT_LIVE`, `TOURNAMENT_ENDING_SOON`, `TOURNAMENT_CANCELLED`, `TOURNAMENT_RULES_CHANGED`, `ATTEMPT_AUTO_SUBMITTED`.
  - *Promotions (3)*: `NEW_TOURNAMENT`, `REGISTRATION_CLOSING_SOON`, `SEATS_FILLING_FAST`.
  - *Results & Rewards (8)*: `RESULTS_PROVISIONAL`, `RESULTS_FINAL`, `RESULT_DISQUALIFIED`, `RESULT_REINSTATED`, `RESULT_SCORE_ADJUSTED`, `REWARD_APPROVED`, `REWARD_PAID`, `REWARD_WITHHELD`.
  - *Payments & Wallet (13)*: `PAYMENT_SUCCESS`, `PAYMENT_FAILED`, `CHECKOUT_EXPIRED`, `REFUND_INITIATED`, `REFUND_PROCESSED`, `COINS_TOPPED_UP`, `COINS_CREDITED`, `COINS_DEBITED`, `REDEMPTION_REQUESTED`, `REDEMPTION_APPROVED`, `REDEMPTION_FULFILLED`, `REDEMPTION_REJECTED`, `SERIES_UNLOCKED`.
  - *Learning (5)*: `ACCESS_GRANTED`, `ACCESS_EXPIRING`, `TEST_RESULT_READY`, `MISSION_COMPLETED`, `STREAK_REMINDER`.
  - *Duels (4)*: `DUEL_CHALLENGE_ACCEPTED`, `DUEL_REMATCH_REQUEST`, `DUEL_RESULT`, `DUEL_TIER_UP`.
  - *Support & Account (4)*: `SUPPORT_REPLY`, `ACCOUNT_SUSPENDED`, `ACCOUNT_REINSTATED`, `DELETION_REQUESTED`.

### 3.11 `src/proctoring.ts` (Lines 1–498)

- **Modes & Features**: `ProctorMode`, `FlagSeverity`, `FlagStatus`, `PROCTOR_MODE_INFO`, `PROCTOR_FEATURES` (8: `autoSubmit`, `connectionCheck`, `faceCheck`, `objectDetection`, `speech`, `liveStream`, `screenShare`, `instantDisqualify`), `PROCTOR_FEATURE_INFO`, `proctorOptionsSchema`, `resolveFeatures(mode, options, policy)` (applies mode preset -> exam overrides -> global policy ceiling, auto-disabling `faceCheck`/`objectDetection`/`speech` when `liveStream` is true).
- **34 `ProctorFlagType` / `FLAG_TYPES`**: `FACE_MISSING`, `MULTIPLE_FACES`, `LOOKING_AWAY`, `CAMERA_BLOCKED`, `VOICE_DETECTED`, `ANSWER_SPOKEN`, `BACKGROUND_NOISE`, `APP_SWITCH`, `SPLIT_SCREEN`, `SCREENSHOT`, `SCREEN_RECORDING`, `EXTERNAL_DISPLAY`, `REMOTE_APP`, `ACCESSIBILITY_SERVICE`, `ROOTED_DEVICE`, `EMULATOR`, `USB_DEBUGGING`, `HEADPHONES`, `PERMISSION_REVOKED`, `MULTIPLE_DEVICES`, `CONNECTION_LOST`, `ATTESTATION_FAILED`, `APP_TAMPERED`, `OVERLAY_DETECTED`, `PHONE_DETECTED`, `OBJECT_DETECTED`, `CAMERA_STOPPED`, `SCREEN_SHARE_STOPPED`, `POOR_CONNECTION`, `LOW_TRUST`, `ANSWER_COLLUSION`, `ANSWER_TIMING`, `ANSWER_SPEED`, `ADMIN_NOTE` (plus `PROCTOR_FLAG_TYPES`, `SEVERITIES`).
- **Detection Defaults & Helpers**: 16 `DEFAULT_BLOCKED_APPS` (`REMOTE_CONTROL`, `SCREEN_MIRROR`, `SCREEN_RECORDER`), 5 `DEFAULT_ACCESSIBILITY_ALLOWLIST`, 5 EN/HI `DEFAULT_ANSWER_PATTERNS`, `normaliseTranscript()`, `matchAnswerSpeech()`, `trustScore()`, `trustBand()`, `riskBand()`.
- **Contracts**: Types `IntegrityReport`, `DeviceInfo`, `AttestationEvidence`, `PreflightResultDto`, `EvidenceDto`, `ProctorFlagDto`, `ProctorActionDto`, `ProctorSessionDto`, `ProctorSessionDetailDto`; Schemas `attestChallengeSchema`, `proctorPreflightSchema`, `proctorFlagSchema` (strict details allowlist), `proctorHeartbeatSchema`, `proctorWarnSchema`, `proctorReasonSchema`, `flagReviewSchema`, `adminFlagSchema`.

### 3.12 `src/wallet.ts` (Lines 1–227)

- **Enums/Info**: `RewardKind` (`MERCH`, `VOUCHER`, `UPI_CASH`, `OTHER`), `RedemptionStatus` (`PENDING`, `APPROVED`, `FULFILLED`, `REJECTED`, `CANCELLED`, `FAILED`), `WalletTxnType` (15 types), `REWARD_KIND_INFO`.
- **DTOs (6)**: `WalletDto`, `WalletTxnDto`, `CoinPackDto`, `RewardDto`, `RedemptionDto`, `AdminRedemptionDto`.
- **Schemas & Helpers (11)**: `shippingAddressSchema`, `upiVpaSchema`, `redeemSchema`, `topUpSchema`, `coinPackSchema`, `rewardSchema` (forbids `UPI_CASH` with `allowPurchasedCoins: true` or `<100` paise), `voucherCodesSchema`, `redemptionActionSchema`, `walletAdjustSchema`, `walletFreezeSchema`, `coinsToPaise()`.

### 3.13 `src/paid-duels.ts` (Lines 1–90)

Exports `paidDuelOfferSchema` (`prizeCoins <= entryCoins * 2`), `paidDuelOfferUpdateSchema`, `PaidDuelOfferDto`, `PaidDuelJoinResultDto`, `AdminPaidDuelOfferDto`, `CoinRewardsDto`, and `levelForXp(xp, xpPerLevel)`.

### 3.14 `src/pet.ts` (Lines 1–2,610) & `src/pet-registry.ts` (Lines 1–762)

- **Vocabulary Constants (`pet.ts`)**: `PET_ANIMATIONS` (10), `PET_PEEK_ZONES` (5), `PET_FEATURE_FLAGS` (10), `PET_AUDIENCE_SEGMENTS` (17), `PetPersona` (5), `PET_ACTION_IDS` (29), `PET_MICRO_EVENT_IDS` (79), `PET_FUNNEL_GOALS` (9), `PET_EVENT_NAMES` (55).
- **Schemas & Defaults**: `petTutorialSchema`, `petKnowledgeSchema`, `petEventRuleSchema`, `petCustomStringsSchema`, `petCampaignTypeSchema` (8), `petCampaignSchema`, `psychologyTraitSchema` (8 traits), `petSegmentDefinitionSchema`, `messageVariantSchema`, `messageTemplateSchema`, `revenueCampaignSchema`, `abExperimentSchema`, `behaviorRuleSchema`, `collectiveLearningModelSchema`, `userPsychologyProfileSchema`, `petAnalyticsEventSchema`, `petAnalyticsConfigSchema`, `revenueOptimizationSchema`, `psychologyProfilingSchema`, `collectiveLearningConfigSchema`, `petArbitrationConfigSchema`, `petAssetConfigSchema`, `petConfigSchema` (uniqueness + `next` tutorial cycle `.superRefine()`), `petPreferencesSchema`, `petPreferencesPatchSchema`, `PET_DEFAULT_PREFERENCES`, `PET_DEFAULT_KNOWLEDGE` (13 entries), `PET_DEFAULT_EVENT_RULES` (46 entries), and `PET_DEFAULT_CONFIG` (**61** default tutorials verified at runtime).
- **DTOs & Helpers**: `PetContestSummary`, `PetPromotionSummary`, `PetCampaignSummary`, `PetServerRecommendation`, `PetContextDto`, `petCohort` (FNV-1a hash mod 100), `petRouteMatches`, `petProtectedRoute`.
- **`pet-registry.ts`**: **40-route** `PET_PAGE_REGISTRY` (modes `blocked` / `quiet_help_only` / `contextual_full`, themes `light` / `dark`), **258** unique anchors in `PET_ANCHOR_CATALOG`, **10** dynamic `PET_ANCHOR_PREFIXES`, `PET_ANCHOR_GROUPS`, `normalizePetRoute`, `matchPetRoutePattern`, `resolvePetPageEntry`, `petRouteMode`, `petRouteTheme`, `isPetDarkRoute`, `petPageKeyFromRoute`, `isKnownPetAnchor`.

### 3.15 `src/enterprise.ts` (Lines 1–244)

Exports `TELEMETRY_EVENT_TYPES` (17 event names) and **24** Zod schemas for telemetry, WAF/security blocking, fraud alerts, incident management, BI funnels/dashboards, GDPR/data exports, retention policies, and payment operations (`userTelemetryEventSchema`, `userTelemetryBatchSchema`, `blockedIpCreateSchema`, `blockedDeviceCreateSchema`, `rateLimitRuleSchema`, `wafRuleSchema`, `wafTestSchema`, `fraudAlertUpdateSchema`, `runbookStepSchema`, `runbookSchema`, `maintenanceWindowSchema`, `alertRuleSchema`, `postMortemSchema`, `funnelQuerySchema`, `exportJobCreateSchema`, `gdprRequestCreateSchema`, `scheduledExportSchema`, `dataRetentionPolicySchema`, `customDashboardSchema`, `dashboardWidgetSchema`, `refundWorkflowActionSchema`, `chargebackActionSchema`, `pciCheckUpdateSchema`).

---

## 4. Duplicated & Divergent Contracts Across Apps (`ARCH-001`, `ARCH-002`, `ARCH-004`, `ARCH-006`)

| Finding | Location | Divergence vs `@testwise/shared` | Impact |
| :--- | :--- | :--- | :--- |
| **`ARCH-004` HTML Allowlist Drift** | `apps/admin/src/components/MathText.tsx:6-27` vs `packages/shared/src/content-blocks.ts:280-301` | Admin `SAFE_HTML_ELEMENTS` permits `span` and omits `pre`; shared `SAFE_HTML_TAGS` permits `pre` and omits `span`. | `<pre>` stripped in Admin preview or `<span>` stripped on API ingest. |
| **`ARCH-004` Callout Block Drift** | `apps/admin/src/components/QuestionContentRenderer.tsx:33-42` vs `content-blocks.ts:65-72` | Admin defines `CalloutContentBlock` (`type: 'callout'`), absent from `contentBlockSchema`. | Saving callout blocks fails API Zod validation. |
| **`ARCH-004` Duplicated Enums & DTOs** | `apps/admin/src/pages/Import.tsx:46-55`, `Taxonomy.tsx:35`, `lib/question-bank.ts:29-1023`, `lib/api.ts:41-569` | Local copies of `JobStatus`, `SyllabusNodeType`, and question/admin DTOs instead of importing `@testwise/shared`. | Silent UI/API type skew when enums evolve. |
| **`ARCH-004` Legacy Importer Column Spec & Magic Bytes** | `packages/shared/src/schemas.ts:308-330`; `apps/api/src/common/storage.service.ts:6-26` vs `import.service.ts:26,73-89` | `QUESTION_IMPORT_COLUMNS` covers only legacy 25 CSV columns (not v5 JSONL schema); `hasValidImageMagic` and extension lists are duplicated across API services. | Confuses legacy vs v5 import contracts; inconsistent upload magic-byte checks. |
| **`ARCH-004` Mobile Math Regex** | `apps/mobile/src/lib/math.ts:1-42` vs `content-blocks.ts:406-506` | Mobile replaces LaTeX with Unicode via regexes rather than consuming `parseMathSegments` / `ContentBlock[]`. | Cannot render structured tables, code blocks, passages, or complex formulas (`ARCH-001`). |
| **`ARCH-002` Missing Pet Practice Route** | `apps/api/src/pet/pet.service.ts:2736-2828` vs `pet-registry.ts` & `apps/mobile/src/lib/routes.ts` | Backend recommends `/practice?...` routes absent from `PET_PAGE_REGISTRY` (40 entries) and mobile router. | Deep link hits `+not-found.tsx` (`BROKEN`). |
| **`ARCH-006` Manifest Query Sync** | `packages/shared/src/proctoring.ts:170-187` vs `apps/mobile/modules/device-integrity/android/src/main/AndroidManifest.xml:4-30` | `DEFAULT_BLOCKED_APPS` (16 apps) must be manually mirrored in `<queries>` (which also adds 9 root/hook packages). | Admin additions to `blockedApps` fail Android 11+ visibility until a native rebuild. |
| **`ARCH-003` RBAC Drift** | `apps/api/src/questions/questions.controller.ts:400,485` vs `permissions.ts:6-7` | Uses `Permission.CONTENT_WRITE` on review routes instead of `Permission.CONTENT_REVIEW`. | Incorrect role authorization on question review endpoints. |

---

## 5. Verification Status & Related Documents

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`), runtime-verified against compiled `packages/shared/dist/index.js` (`40` registry pages, `258` anchors, `61` tutorials, `34` flag types, `50` notification events, `36` permissions, `25` config keys) and `pnpm -r typecheck` (exit `0`).
- **Known Limitations:** `TestKind` in `enums.ts:180` is exported solely as a TypeScript type (`z.enum(...)` schemas in `schemas-m3.ts` duplicate its string array); `apps/admin` DTO interfaces remain local rather than shared.

### Related Documents
- [07-MODULE-DEPENDENCY-MAP.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/07-MODULE-DEPENDENCY-MAP.md)
- [08-CURRENT-WORKING-TREE-CHANGES.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/08-CURRENT-WORKING-TREE-CHANGES.md)
- [architecture/APPLICATION-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/APPLICATION-ARCHITECTURE.md)
- [architecture/CONFIGURATION-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/CONFIGURATION-ARCHITECTURE.md)

# Testwise Domain & Technical Glossary

- **Title:** Canonical Terminology, System Concepts & Metric Definitions
- **Investigation date:** 2026-12-11 / 2026-12-12
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Confidence:** `HIGH`

---

## Product & Feature Concepts

- **"Quiz Battle"**: Student-facing UI branding (`arena.tsx`, `en.ts`) and Pet campaign target category for the **1v1 Duels** engine (`DuelsGateway`, `DuelsService`, `PaidDuelsService`). Not a separate backend module.
- **"Test Wars"**: Student-facing UI branding (`notifications.ts`, `en.ts`) for scheduled competitive **Tournaments** (`TournamentsService`, `TournamentFormat.MASS`).
- **"Practice" Tab (Mobile UI Mismatch)**: The 4th bottom tab in `apps/mobile/src/app/(tabs)/_layout.tsx` displays `"Practice"` with a shopping-bag icon, yet navigates to `(tabs)/store.tsx` (*Test Series Marketplace* — `"Practice tests"`). The actual adaptive Question Bank practice engine (`PracticeModule` `/v1/practice/*`) has zero mobile UI screens (`FE-001`).
- **Twi**: Default name (`packages/shared/src/pet.ts:2501`) of the global interactive Pet companion (`PetProvider.tsx`), animated from `74` WebP sprite frames across 10 animation sequences.

## Question Bank & Learning Concepts

- **`publishEligible`**: Computed boolean (`Question.status === 'APPROVED' && Question.contentVerified && (licenceStatus === 'CLEARED' || licenceStatus === 'OWNED')`). Strictly enforced by `PracticeService` (`/v1/practice/*`); **bypassed** by `TestsService.setStatus('PUBLISHED')` and Admin `TestEditor`, and used only as Stage 1 waterfall preference in `DuelsService.pickQuestions` (`QB-003`).
- **`ContentBlock` & `AnswerSpec`**: Rich JSON v5 question schemas (`packages/shared/src/content-blocks.ts`) supporting `text`, `math`, `image`, `table`, `code`, `passage` blocks and 7 grading specifications (`SINGLE`, `MULTI`, `NUMERIC_EXACT`, `NUMERIC_TOLERANCE`, `NUMERIC_RANGE`, `NUMERIC_MULTI`, `NUMERIC_DISJOINT`). Rendered cleanly in Admin `QuestionContentRenderer`, ignored by Mobile `exam/[attemptId].tsx` & `ReviewItem.tsx`.
- **Canonical v5 Dataset (`80,914`) vs DB Corpus (`83,420`)**: Raw source CSVs (`83,277`) deduplicated into `data/question-bank-v5/questions.jsonl` (`80,914`: `80,126` `READY_DRAFT` + `788` `HELD`). Local PostgreSQL holds `83,420` `Question` rows = `80,126` imported v5 `DRAFT` + `3,294` pre-v5 baseline (`3,292` `APPROVED`).
- **`QuestionPassage` vs `QuestionTranslation`**: Multi-question comprehension stems (`QuestionPassage`, supports `contentBlocksHi`) vs staged English-to-Hindi AI translations (`QuestionTranslation`, holds Hindi rich blocks).
- **Roadmaps (`NOT_IMPLEMENTED`)**: Sequential milestone/path study trees are not implemented anywhere in schema/API/mobile; only flat-to-nested `ExamSyllabusNode` hierarchy exists in backend & Admin `Taxonomy.tsx`.

## Economy, Wallet & Financial Accounting Concepts

- **Purchased Coins (`Wallet.purchased`)**: Coins credited exclusively via real-money INR `COIN_TOPUP` orders (or admin credit), tracked in ledger account `COIN_LIABILITY_PURCHASED` as deferred revenue liability. Never withdrawable to UPI.
- **Earned Coins (`Wallet.earned`)**: Coins credited via competition prizes, paid duel winnings, referral signup/commissions, daily check-ins, or admin grants (`COIN_LIABILITY_EARNED` / `PLATFORM_PROMO_EXPENSE`). Eligible for adult UPI cashouts when enabled.
- **Held Coins (`Wallet.held`)**: Coins reserved atomically during pending reward redemptions (`Redemption`) or disputed top-up refund holds (`TopupRefundHold`).
- **`COIN_TOPUP` vs `createCoinOrder`**: Only Coin Top-Ups call Razorpay/Mock for real INR (`PaymentsService.createOrder`); purchasing Test Series or Tournament entries strictly spends existing Wallet coins via `PaymentsService.createCoinOrder` (`FIN-001`).
- **Dual-Approval Threshold**: Default `payments.policy.refundDualApprovalAbovePaise = 50000` (`₹500`) enforces two separate admins on legacy `Refund` and large `UPI_CASH` reward redemptions, bypassed by `EnterprisePaymentsController.processRefundWorkflow` (`FIN-004`).

## Architecture, Security & Deployment Concepts

- **`worker` vs `api1`/`api2`**: Oracle VM runs `api1`/`api2` (`DUELS_ENGINE_ENABLED=false`, `ANSWER_ANALYSIS_ENABLED=false`, `connection_limit=25`) behind Caddy HTTP `least_conn` and one dedicated `worker` (`DUELS_ENGINE_ENABLED=true`, `ANSWER_ANALYSIS_ENABLED=true`) pinned for `/socket.io/*` (`DuelsGateway`, `ProctoringGateway`).
- **`CONFIG_REGISTRY`**: Canonical 25-key runtime configuration store (`packages/shared/src/config.ts`: `19` public, `6` admin-only) persisted in `AppConfig` + `ConfigChange`, cached 2s in-process + 30s in Redis with `'config:changed'` pub/sub invalidation.
- **`SERVER_ONLY` Config Redaction**: Stripping rule in `AppConfigService.getPublic()` hiding secret keys and 9 Pet intelligence objects (`campaigns`, `revenueCampaigns`, `experiments`, `behaviorRules`, `psychologyProfiling`, `collectiveLearning`, `revenueOptimization`, `messageTemplates`, `arbitration`) from `/v1/app/config`.
- **`STRICT_MODE` Proctoring**: Global default `proctoring.policy.strictMode = true` terminates an exam attempt immediately upon the first strict flag (`>= 0.7` confidence across 14 flag types), overriding repeated-count warning rules (`CMP-005`).
- **`tw_vid`**: Anonymous first-party visitor tracking cookie / `x-visitor-id` header minted by `SecurityEnforcerMiddleware` and stored in `VisitorSession` (`telemetry.service.ts`).

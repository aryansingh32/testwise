# Testwise Student App

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Users

Testwise serves Indian school students in Classes 6–12 and competitive-exam aspirants. Both audiences matter. The product should also welcome learners from other fields; the current school/exam categories are implementation boundaries, not a permanent limit on the audience.

Specific additional fields, their content, and their onboarding requirements remain open decisions. Do not imply that content for an additional field exists before it is available.

## Product Purpose

Help learners prepare through practice tests, review mistakes, and participate in Test War tournaments and 1v1 duels. Support ongoing learning alongside competition, with clear rules and understandable results.

Success means learners can find relevant practice, complete it reliably, understand their performance, and choose a useful next step. No quantitative success target has been established.

## Positioning

The confirmed product combines individual exam practice and review with competitive testing, server-controlled rules, and transparent results. This describes the product mechanism, not a claim of market uniqueness or proven learning outcomes.

## Operating Context

Testwise targets web and Android. The initial launch is on the web, with phone and desktop browsers as the first design and verification priority. The existing implementation uses Expo, React Native, React Native Web, and Expo Router, with Android and iOS configuration present.

Current learner journeys include:

- Choose English or Hindi, identify school or exam interests, and set a study goal during onboarding.
- Discover tests and series, complete timed attempts, and review results, analysis, and mistakes.
- Explore tournaments, review their rules, register when eligible, and follow result states.
- Enter 1v1 duels and review their outcomes.
- Manage orders, wallet/rewards, notifications, account settings, and support requests where enabled.

The app reads content and business configuration from the backend. Admin users manage that configuration in the separate admin app; this record covers the learner app only.

For local student-web development, run `pnpm --filter @testwise/mobile web --port 8081 --localhost` from the repository root. API access and environment configuration are needed for connected flows. This command is a development entry point, not evidence that a server is running.

## Capabilities and Constraints

- Preserve English/Hindi UI support and bilingual content handling. Do not assume all question content has a Hindi translation.
- Server configuration governs available login methods, eligibility, payments, rewards, and other business behavior. Existing screens do not establish that a feature is enabled in production.
- Server timing, scoring, attempt persistence, and result states are core testing constraints. UI changes must not invent scores, payment success, reward approval, or final results.
- Age and guardian-consent behavior exists in onboarding. Expanding to new audiences must preserve applicable eligibility handling.
- Proctoring has platform-specific implementations and permissions. Browser and native capabilities must not be presented as identical without verification.
- Preserve recoverable loading, empty, error, and connection states, especially during attempts and authentication.
- Current onboarding implements SCHOOL and EXAM audience types. Supporting other fields may require taxonomy, onboarding, and backend work; it is not already implemented merely because the audience direction is broader.
- Current payment availability, reward policy, release status, and supported content coverage must be checked against current configuration before making public claims. Older planning documents are not deployment evidence.

## Brand Commitments

Use the existing Testwise name and established feature terminology, including Test War and 1v1 duels. Existing icons and application assets live in `assets/`.

This initialization confirms product direction only. It does not establish a new visual identity or a new marketing voice.

## Evidence on Hand

- `src/app/`: implemented learner routes and journeys.
- `src/app/onboarding.tsx`: current audience categories, language, study goal, and age/consent flow.
- `src/i18n/en.ts` and `src/i18n/hi.ts`: existing interface terminology and translations.
- `src/components/`, `src/theme/tokens.ts`, and `assets/`: incumbent interface and visual assets.
- `../../packages/shared/src/config.ts`: business configuration definitions; not live configuration values.
- `../../README.md` and `../../docs/PLAN.md`: product and implementation background. Some plan details are historical; current code and confirmed user direction take precedence.
- `../../docs/readiness/`: existing reports and browser captures. Recheck their freshness before treating them as current validation.

No testimonials, learning-outcome statistics, audience-size claims, or market-superiority claims were confirmed during initialization.

## Product Principles

1. Serve both school students and exam aspirants without closing the product to other learning fields.
2. Prioritize usable browser journeys while preserving existing native functionality.
3. Make practice, feedback, and the next learning step understandable alongside competitive features.
4. Keep rules, eligibility, result status, and enabled capabilities truthful and clear.
5. Preserve learner progress and provide recovery when connections or services fail.

## Accessibility & Inclusion

English and Hindi are established product needs. Preserve readable Devanagari, language switching, existing accessibility semantics, and reduced-motion behavior. Web-first work must account for keyboard and touch use across browser sizes.

No formal accessibility conformance target or additional language commitment was established during initialization.

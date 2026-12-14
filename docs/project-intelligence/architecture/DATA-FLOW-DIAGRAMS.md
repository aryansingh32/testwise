# End-to-End Data Flow Diagrams

- **Investigation Date**: 2026-12-11
- **Repository Branch**: `main`
- **Commit Hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-Tree Status**: Dirty (uncommitted QB v5 / practice / admin overhaul)
- **Scope**: Cross-layer data flows linking Student App (`apps/mobile`), Admin Console (`apps/admin`), NestJS API & Socket.IO Worker (`apps/api`), Redis, PostgreSQL, and External Providers.

---

## 1. Authentication, Session & Config Bootstrap Flow

```mermaid
sequenceDiagram
  autonumber
  participant App as Mobile / Student Web
  participant API as NestJS API (/v1/auth, /v1/app)
  participant FB as Firebase Auth
  participant Redis as Redis
  participant PG as PostgreSQL

  App->>API: GET /v1/app/config (public CONFIG_REGISTRY slice)
  API->>Redis: Read cached public AppConfig (TtlCache 5-15s + DB fallback)
  API-->>App: Config map (features.flags, policy.money, pet.published, ...)
  App->>API: POST /v1/auth/login or /v1/auth/firebase
  alt Firebase Google / Phone
    API->>FB: Verify ID Token via Firebase Admin SDK
    FB-->>API: Verified uid + email/phone claims
  else Email + Password
    API->>Redis: Check/increment login lockout counter
    API->>PG: Lookup User + bcrypt.compare (constant-time DUMMY_HASH fallback)
  end
  API->>PG: Create RefreshToken (opaque SHA-256 hash)
  API-->>App: HS256 Access JWT (15m) + Refresh Token
  Note over App: Stored in SecureStore (native) or localStorage (web)
  App->>API: GET /v1/me (Bearer JWT)
  API->>Redis: Check revoked:user:{id}
  API->>PG: Load User profile + exams + status check
  API-->>App: UserDto -> Gate mounts Onboarding or (tabs)
```

---

## 2. Mock Exam & Tournament Proctored Attempt Flow

```mermaid
sequenceDiagram
  autonumber
  participant App as Student App
  participant API as API (/v1/attempts, /v1/proctor)
  participant Worker as Socket.IO /proctor & LiveKit
  participant PG as PostgreSQL

  App->>API: POST /v1/proctor/preflight (exam/check)
  API->>PG: Record ProctorSession + Play Integrity / App Attest verify
  API-->>App: Pre-check verdict + LiveKit room token (if LIVE mode)
  App->>API: POST /v1/attempts/start { testId, tournamentId }
  API->>PG: Tx: lock User FOR UPDATE, load TestQuestions, create Attempt (begun=false)
  App->>API: POST /v1/attempts/:id/begin (Exam Player mounted)
  API->>PG: Set begun=true, startedAt, deadlineAt = now + duration
  loop Autosave & Proctoring
    App->>API: PUT /v1/attempts/:id/answers (idempotent)
    App->>API: POST /v1/proctor/attempts/:id/flags | heartbeat
    API->>PG: Evaluate proctor rule thresholds (auto-warn / auto-submit / DQ)
    API->>Worker: Emit live flag to Admin Proctoring (/proctor socket)
  end
  App->>API: POST /v1/attempts/:id/submit
  API->>PG: Tx: evaluateAnswerSpec() & scoreQuestion() -> AttemptAnswer + Attempt + XpEvent
  Note over PG: Does NOT update Question.attemptCount or UserTopicMastery (LRN-005)
```

---

## 3. Financial Flow: Top-Up, Store Purchase & Redemption

```mermaid
flowchart LR
  subgraph RealMoney[INR Gateway Inflow]
    Pack[CoinPack Selection\n/wallet/topup] --> Order1[POST /v1/wallet/topup\nOrder status=CREATED]
    Order1 --> Rzp[Razorpay / Mock Link]
    Rzp -->|HMAC Webhook / Verify| Fulfil[PaymentsService.fulfilTopUp]
    Fulfil -->|WalletTxn TOPUP\nLedger: RECEIVABLE -> COIN_LIABILITY_PURCHASED| WalletP[(Wallet.purchased)]
  end

  subgraph CoinSpend[Coin Consumption]
    Series[TestSeries Checkout\nPOST /v1/store/series/:slug/purchase] -->|Purchased 1st, Earned 2nd| Burn[Ledger: COIN_LIABILITY -> PLATFORM_REVENUE]
    PaidDuel[Paid Duel Room\nPOST /v1/duels/paid/rooms/:id/join] -->|Adult: ANY/EARNED_FIRST\nMinor: EARNED_ONLY| Escrow[(Wallet.held + DUEL_ESCROW)]
    Escrow -->|Win / Rake| SettleDuel[Pay prize to Winner.earned\nRake -> PLATFORM_REVENUE]
  end

  subgraph Payouts[Redemption & Referrals]
    WalletE[(Wallet.earned)] -->|Redeem UPI_CASH >= Rs10\nAdult >=18| Hold[WalletTxn REDEEM_HOLD]
    Hold -->|Admin MARK_PAID / PAY_COINS| Payout[Burn held -> PLATFORM_REWARD_EXPENSE]
    Payout -->|3% / 2% / 1%| Ref[ReferralCommission\nCredit Referrer.earned]
  end
```

---

## 4. Question Bank v5 Ingestion & Practice Pipeline (Current Working-Tree State)

```mermaid
flowchart TD
  Raw[all_questions_clean_v4.csv\n83,272 + 5 review rows] -->|scripts/question-data/build_v5_bank.py\nDedup + Canonical Syllabus + AnswerSpec| V5[data/question-bank-v5/questions.jsonl\n80,914 canonical questions\n80,126 READY_DRAFT + 788 HELD]
  V5 -->|ImportJobsService / CLI\nSHA-256 asset dedup| PGQ[(PostgreSQL Question\n83,420 total: 80,127 DRAFT\n3,292 publishEligible)]
  Admin[Admin Console\nQuestions / QuestionEditor / Queues\nEnrichment / Taxonomy] -->|Review, Licence, AI Translate\nIMPLEMENTED_SOURCE_VERIFIED| PGQ
  PGQ -->|publishEligible=true\n14 endpoints /v1/practice/*| PracticeAPI[PracticeService & IntelligenceService\nBACKEND_ONLY - 0 mobile callers]
  PGQ -->|TestQuestion\nstatus=APPROVED bypasses publishEligible| MockTests[Tests & Tournaments\nLIVE on Mobile]
  PGQ -->|Duel fallback bypasses publishEligible| Duels[1v1 Duels\nLIVE on Mobile]
```

---

## 5. Pet Intelligence Data & Control Loop

```mermaid
flowchart LR
  AdminStudio[Admin PetStudio\npet.draft -> pet.published] -->|AppConfig JSON| Config[GET /v1/app/config]
  ServerAPI[PetController\nGET /v1/pet/context] -->|Aggregates User, Home, Wallet\nMistakes, Practice recs| ClientEngine[Mobile PetProvider\nintelligence.ts, decisionEngine.ts\nrevenueOptimizer.ts]
  Config --> ClientEngine
  ClientEngine -->|Anchors, Scroll, Cooldowns\nRule Arbitration| UI[Floating PetAnimation & PetBubble\nNote: /practice deep links -> +not-found]
  ClientEngine -->|POST /v1/pet/events & analytics/batch| PG[(PetEvent + PetTutorialHistory)]
  PG -->|Manual Admin Retrain or un-locked 15m/cron| Bandit[CollectiveLearningModel\n/v1/pet/collective-model returns 403]
```

---

## Related Documents
- [SYSTEM-ARCHITECTURE](../05-SYSTEM-ARCHITECTURE.md)
- [APPLICATION-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/APPLICATION-ARCHITECTURE.md)
- [COMPLETE-API-REFERENCE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/backend/COMPLETE-API-REFERENCE.md)
- [ENTITY-RELATIONSHIP-DIAGRAMS.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/database/ENTITY-RELATIONSHIP-DIAGRAMS.md)

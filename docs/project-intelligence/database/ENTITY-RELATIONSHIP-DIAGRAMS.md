# Entity-Relationship Diagrams — Testwise

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted Question Bank v5 overhaul + project-intelligence docs)

---

## 1. Scope & Investigation Methodology

This document presents Mermaid `erDiagram` visualizations across all 8 functional subdomains covering all **128 Prisma models**, derived directly from `apps/api/prisma/schema.prisma` (lines 1–3,217) and verified against PostgreSQL `pg_constraint` foreign keys (`143` FKs) and un-constrained logical references.

- Solid/standard ER connectors denote enforced PostgreSQL foreign keys (`FK`).
- Dashed lines / `(logical ref, no FK)` annotations in labels denote application-level ID references without DB-level FK enforcement (see [RELATIONSHIPS.md](./RELATIONSHIPS.md) and DB-006 in [DATA-INTEGRITY.md](./DATA-INTEGRITY.md)).

---

## 2. Diagram 1: Identity, Auth, Support, Referrals & CMS

```mermaid
erDiagram
  User ||--o{ UserExam : "targets"
  Exam ||--o{ UserExam : "selected_by"
  User ||--o{ RefreshToken : "owns"
  AdminUser ||--o{ RefreshToken : "owns"
  User ||--o{ User : "referredBy (self)"
  User ||--o{ ReferralCommission : "earns"
  User ||--o{ SupportTicket : "opens"
  SupportTicket ||--o{ TicketMessage : "contains"
  User ||--o{ XpEvent : "earns_xp"

  User {
    string id PK
    string email UK
    string firebaseUid UK
    string phone UK
    string referralCode UK
    string referredById FK
    datetime deletedAt
  }
  AdminUser {
    string id PK
    string email UK
    AdminRole role
  }
  RefreshToken {
    string id PK
    TokenOwner owner
    string userId FK
    string adminId FK
    string tokenHash UK
  }
  SupportTicket {
    string id PK
    string userId FK
    TicketCategory category
    TicketStatus status
  }
  Banner {
    string id PK
    BannerPlacement placement
    BannerLinkType linkType
  }
  AppConfig {
    string key PK
    int version
  }
  ConfigChange {
    string id PK
    string key
    int version
  }
  AuditEvent {
    string id PK
    ActorType actorType
    string entityType
  }
```

*(Standalone config/CMS models in this domain with no FKs: `Banner`, `HomeSection`, `Faq`, `AppConfig`, `ConfigChange`, `AuditEvent`.)*

---

## 3. Diagram 2: Taxonomy, Question Bank, Import & Practice

```mermaid
erDiagram
  Exam ||--o{ ExamSubject : "maps"
  Subject ||--o{ ExamSubject : "mapped_in"
  Subject ||--o{ Chapter : "has"
  Subject ||--o{ Topic : "has"
  Chapter ||--o{ Topic : "groups"
  Topic ||--o{ Subtopic : "has"
  Exam ||--o{ ExamSyllabusNode : "defines"
  ExamSyllabusNode ||--o{ ExamSyllabusNode : "parent"
  Subject ||--o{ QuestionPassage : "scopes"
  Subject ||--o{ Question : "categorizes"
  Exam ||--o{ Question : "targets"
  Chapter ||--o{ Question : "categorizes"
  Topic ||--o{ Question : "categorizes"
  Subtopic ||--o{ Question : "categorizes"
  QuestionPassage ||--o{ Question : "groups"
  Question ||--o{ Question : "canonicalQuestion"
  ImportBatch ||--o{ Question : "imports"
  ImportJob ||--o{ Question : "imports"
  ImportJob ||--o{ QuestionStaging : "stages"
  Question ||--o{ QuestionStaging : "resolved_to"
  Question ||--o{ QuestionOption : "has_options"
  Question ||--o{ QuestionVersion : "snapshots"
  Question ||--o{ QuestionClassification : "classified_as"
  ExamSyllabusNode ||--o{ QuestionClassification : "links"
  Question ||--o{ QuestionSource : "provenance"
  Question ||--o{ QuestionAsset : "media"
  QuestionOption ||--o{ QuestionAsset : "option_media"
  QuestionPassage ||--o{ QuestionAsset : "passage_media"
  Question ||--o{ QuestionTranslation : "localized"
  Question ||--o{ QuestionRelation : "from"
  Question ||--o{ QuestionRelation : "to"
  Question ||--o{ QuestionErrorReport : "reported"
  User ||--o{ QuestionErrorReport : "reports"
  User ||--o{ UserTopicMastery : "tracks"
  User ||--o{ PracticeSession : "runs"
  PracticeSession ||--o{ PracticeAnswer : "records"
  Question ||--o{ PracticeAnswer : "answered_in"
  User ||--o{ PracticeAnswer : "answers"
  User ||--o{ UserQuestionBookmark : "bookmarks"
  Question ||--o{ UserQuestionBookmark : "bookmarked_by"
```

---

## 4. Diagram 3: Tournaments, Tests, Attempts & Results

```mermaid
erDiagram
  Exam ||--o{ Test : "for_exam"
  Test ||--o{ TestSection : "contains"
  Test ||--o{ TestQuestion : "contains"
  TestSection ||--o{ TestQuestion : "groups"
  Question ||--o{ TestQuestion : "used_in"
  Exam ||--o{ Tournament : "hosts"
  Subject ||--o{ Tournament : "scopes"
  Test ||--o{ Tournament : "uses_paper"
  Tournament ||--o{ TournamentRuleChange : "logs_changes"
  Tournament ||--o{ Registration : "enrolls"
  User ||--o{ Registration : "registers"
  Order ||--o| Registration : "pays_for"
  User ||--o{ Attempt : "takes"
  Test ||--o{ Attempt : "attempted_in"
  Tournament ||--o{ Attempt : "tournament_attempts"
  Attempt ||--o{ AttemptAnswer : "saves"
  Attempt ||--o{ AttemptEvent : "logs"
  Tournament ||--o{ ResultVersion : "publishes"
  ResultVersion ||--o{ ResultEntry : "ranks"
```

*(Logical refs without DB FK: `ResultEntry.userId -> User.id`, `ResultEntry.attemptId -> Attempt.id`, `AttemptAnswer.questionId -> Question.id`.)*

---

## 5. Diagram 4: Proctoring, Attestation & Duels (Free & Paid)

```mermaid
erDiagram
  Attempt ||--o| ProctorSession : "monitored_by"
  User ||--o{ ProctorSession : "proctored_user"
  ProctorSession ||--o{ ProctorFlag : "raises"
  ProctorSession ||--o{ ProctorAction : "records"
  ProctorSession ||--o{ ProctorSnapshot : "captures"
  User ||--o{ AttestedKey : "registers"
  BotPersona ||--o{ Duel : "plays_in"
  Duel ||--o{ DuelAnswer : "records"
  DuelOffer ||--o{ DuelRoom : "spawns"
  BotPersona ||--o{ DuelRoom : "fills_seat"

  BannedDevice {
    string id PK
    string deviceHash UK
    string userId "logical_ref"
    string sessionId "logical_ref"
  }
  Duel {
    string id PK
    DuelMode mode
    DuelStatus status
    string playerAId "logical_ref"
    string playerBId "logical_ref"
  }
  DuelRoom {
    string id PK
    string offerId FK
    string duelId UK "logical_ref"
    string playerAId "logical_ref"
    string playerBId "logical_ref"
    int cycle
  }
```

---

## 6. Diagram 5: Store Marketplace, Payments, Double-Entry Ledger & Coin Wallet

```mermaid
erDiagram
  Exam ||--o{ TestSeries : "categorizes"
  TestSeries ||--o{ SeriesTest : "includes"
  Test ||--o{ SeriesTest : "bundled_in"
  TestSeries ||--o{ Enrollment : "grants"
  User ||--o{ Enrollment : "enrolled_in"
  Order ||--o| Enrollment : "unlocks"
  TestSeries ||--o{ SeriesReview : "reviewed"
  User ||--o{ SeriesReview : "writes"
  TestSeries ||--o{ SeriesBookmark : "bookmarked"
  User ||--o{ SeriesBookmark : "bookmarks"
  TestSeries ||--o{ SeriesView : "viewed"
  User ||--o{ SeriesView : "views"
  StoreCollection ||--o{ StoreCollectionItem : "curates"
  TestSeries ||--o{ StoreCollectionItem : "featured_in"
  Exam ||--o{ StoreDiscountEvent : "scopes"
  StoreDiscountEvent ||--o{ StoreDiscountEventItem : "discounts"
  TestSeries ||--o{ StoreDiscountEventItem : "discounted_by"
  User ||--o{ Order : "places"
  Order ||--o{ PaymentEvent : "receives_webhooks"
  Order ||--o{ Refund : "refunded_via"
  User ||--o| Wallet : "owns"
  User ||--o{ WalletTxn : "records"
  User ||--o{ Redemption : "requests"
  RewardItem ||--o{ Redemption : "redeemed_for"
  RewardItem ||--o{ VoucherCode : "stocks"

  StoreSection {
    string key PK
    string layoutVariant
  }
  Coupon {
    string id PK
    string code UK
    int usedCount
  }
  CoinPack {
    string id PK
    int coins
    int pricePaise
  }
  LedgerEntry {
    string id PK
    string txnId
    string account
    int debitPaise
    int creditPaise
    string orderId "logical_ref"
    string tournamentId "logical_ref"
  }
```

---

## 7. Diagram 6: Notifications & Push Delivery

```mermaid
erDiagram
  NotificationCampaign ||--o{ Notification : "generates"
  Notification ||--o{ NotificationRead : "read_by"
  User ||--o{ NotificationRead : "reads"
  Notification ||--o{ PushOutbox : "enqueues"
  PushOutbox ||--o{ PushDelivery : "attempts"
  PushDevice ||--o{ PushDelivery : "targets"
  User ||--o{ PushDevice : "registers"
  User ||--o{ NotificationSetting : "configures"

  NotificationTemplate {
    string key PK
    boolean push
    boolean inbox
  }
  ReminderLog {
    string key PK
    datetime createdAt
  }
```

---

## 8. Diagram 7: Pet Companion, Behavioral Telemetry & Collective Learning

```mermaid
erDiagram
  User ||--o| PetPreference : "configures"
  User ||--o| PetState : "maintains"
  User ||--o{ PetTutorialHistory : "completes"
  User ||--o{ PetEvent : "emits"
  User ||--o{ PetDelivery : "receives"
  User ||--o{ PetAttribution : "converts"
  User ||--o{ PetExperimentAssignment : "assigned"
  User ||--o| UserPsychologyProfile : "profiled"
  User ||--o{ VisitorSession : "sessions"
  User ||--o{ UserRouteStat : "route_stats"
  User ||--o{ UserElementStat : "element_stats"
  User ||--o{ UserTelemetryEvent : "telemetry"

  CollectiveLearningModel {
    string id PK
    int version UK
    string status
    json arms
  }
```

---

## 9. Diagram 8: Enterprise Admin, Security, Governance & Compliance

```mermaid
erDiagram
  Incident ||--o| PostMortem : "documented_by"

  Runbook {
    string id PK
    string name
  }
  MaintenanceWindow {
    string id PK
    string status
    datetime scheduledStart
  }
  AlertRule {
    string id PK
    string metric
    IncidentSeverity severity
  }
  NotificationChannel {
    string id PK
    string type "UNUSED_IN_APP"
  }
  BlockedIP {
    string id PK
    string cidr UK
  }
  BlockedDevice {
    string id PK
    string fingerprint UK
  }
  RateLimitRule {
    string id PK
    string path
    string method
  }
  WAFRule {
    string id PK
    string condition
    string action
  }
  FraudAlert {
    string id PK
    string userId "logical_ref"
    string status
  }
  ExportJob {
    string id PK
    string type
    string status
  }
  GDPRRequest {
    string id PK
    string userId "logical_ref"
    string verificationToken UK
  }
  ScheduledExport {
    string id PK
    string schedule
  }
  DataRetentionPolicy {
    string id PK
    string entityType UK
  }
  PaymentProvider {
    string id PK
    string name UK "UNUSED_IN_APP"
  }
  Settlement {
    string id PK
    string provider
    bigint netAmountPaise
  }
  Chargeback {
    string id PK
    string providerChargebackId UK
    string orderId "logical_ref"
  }
  RefundWorkflow {
    string id PK
    string orderId "logical_ref"
    string userId "logical_ref"
  }
  PCIComplianceCheck {
    string id PK
    string requirement UK
  }
  CustomDashboard {
    string id PK
    string name
  }
  DashboardWidget {
    string id PK
    string dashboardId "logical_ref"
  }
  RequestLog {
    string id PK
    string requestId UK
    string userId "logical_ref"
  }
  DataSubjectRequest {
    string id PK
    string verificationToken UK "UNUSED_IN_APP"
  }
```

*(Note: Across all 24 Enterprise Admin tables, only `PostMortem -> Incident` (`ON DELETE CASCADE`) has a PostgreSQL foreign key; the remaining 22 tables are standalone or link via logical string IDs.)*

---

## 10. Verification Status & Known Limitations

- **ER Model & FK Mapping:** `IMPLEMENTED_AND_RUNTIME_VERIFIED` (**Confidence: HIGH**) — All 128 Prisma models and 143 PostgreSQL foreign keys match `apps/api/prisma/schema.prisma` and live PostgreSQL `pg_constraint`.
- **Unconstrained Logical Links (`DB-006`):** `PARTIALLY_IMPLEMENTED` (**Confidence: HIGH**) — Over 40 relational ID columns (`Duel*`, `ResultEntry`, `LedgerEntry`, `Proctor*`, `Notification*`, `Pet*`, and 22 of 24 enterprise tables) lack PostgreSQL `FOREIGN KEY` constraints and are annotated as logical refs.

---

## 11. Related Documents

- [RELATIONSHIPS.md](./RELATIONSHIPS.md)
- [COMPLETE-DATA-DICTIONARY.md](./COMPLETE-DATA-DICTIONARY.md)
- [DATA-INTEGRITY.md](./DATA-INTEGRITY.md)

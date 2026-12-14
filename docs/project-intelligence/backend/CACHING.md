# Caching Architecture

- **Title:** Testwise Multi-Layer Caching & Invalidation Reference
- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (uncommitted working-tree changes present)
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Scope & Investigation Methodology

Testwise combines **short-lived in-process `TtlCache` maps**, **domain-specific process memory caches**, **Redis key/value stores**, **Redis Pub/Sub cache invalidation**, and **HTTP `Cache-Control` static asset headers** to reduce Postgres read load across `api1`, `api2`, and `worker`. This document catalogs every cache instance, key format, TTL, max capacity, eviction/invalidation strategy, and cross-replica coherence gaps.

### Source Files Inspected

| File | Line Count | Inspected Range | Cache / Mechanism |
| :--- | :--- | :--- | :--- |
| `apps/api/src/common/ttl-cache.ts` | 36 | 1–36 | `TtlCache` single-flight promise cache |
| `apps/api/src/common/ttl-cache.spec.ts` | 41 | 1–41 | Expiry, single-flight, error non-caching, max-entry clear tests |
| `apps/api/src/common/redis.service.ts` | 212 | 1–212 | Redis client `getJson`/`setJson`/`incr`/`publish`/`subscribe` |
| `apps/api/src/app-config/app-config.service.ts` | 311 | 1–311 | Runtime `AppConfig` cache (60s TTL + Redis `config:changed`) |
| `apps/api/src/common/auth.guards.ts` | 134 | 1–134 | `UserAuthGuard.userCache` (5s TTL, 50k max) + `revoked:user:*` + `user:invalidated` |
| `apps/api/src/admin/security-enforcer.middleware.ts` | 201 | 1–201 | Security rules cache (3s TTL, single-flight `inflight`) |
| `apps/api/src/common/tokens.service.ts` | 147 | 49–63 | `keyObjects` permanent `crypto.KeyObject` cache |
| `apps/api/src/auth/auth.service.ts` | 372 | 195–245 | `streakCache` daily IST touch dedupe (200k max) |
| `apps/api/src/cms/cms.controller.ts` | 304 | 70–220 | `HomeController.shared` (`TtlCache(8_000, 200)`) |
| `apps/api/src/attempts/attempts.service.ts` | 807 | 1–807 | `testTrees` (`TtlCache(10_000, 100)`) & `papers` (`TtlCache(600_000, 1500)`) |
| `apps/api/src/proctoring/answer-analysis.service.ts` | 144 | 1–144 | `cohorts` (`TtlCache(60_000, 50)`) |
| `apps/api/src/main.ts` | 101 | 65–66 | Static `/uploads/` HTTP `maxAge: '7d'` |

---

## 2. `TtlCache` Primitive (`apps/api/src/common/ttl-cache.ts`)

`TtlCache(ttlMs, maxEntries = 1000)` stores **Promises** (`Map<string, { exp: number; value: Promise<unknown> }>`) to achieve built-in **single-flight coalescing**:
- If two requests hit the same missing or expired key simultaneously, only one `load()` promise runs; concurrent callers await the same promise (`lines 14-25`).
- Rejected promises immediately delete the key (`this.entries.delete(key)` at line 20) so transient failures are never cached.
- When `entries.size >= maxEntries`, `this.entries.clear()` performs an O(1) full flush before inserting (`line 18`).

---

## 3. Complete Inventory of In-Process Caches

| Component & Field | File : Line | Primitive | TTL | Max Capacity | Invalidated By | Coherence Across Replicas |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`AppConfigService.local` & `publicCache`** | `app-config.service.ts:9-11, 106-169` | Two-tier (`Map` + Redis `config:${key}`) | `2,000 ms` local / `30s` Redis | Bounded by 19 `CONFIG_KEYS` + 1 `publicCache` | Local `delete` + Redis `del` + Redis Pub/Sub `'config:changed'` (`lines 111-115, 295-298`) | **Coherent** across `api1`/`api2`/`worker` |
| **`UserAuthGuard.userCache`** | `common/auth.guards.ts:33-85` | `Map` | `5,000 ms` (5s) | `50,000` (clears at cap) | Checks Redis `revoked:user:*` (30s) on cache hit + Redis Pub/Sub `'user:invalidated'` | **Coherent** for revocations/suspensions |
| **`SecurityEnforcerMiddleware.cache`** | `security-enforcer.middleware.ts:39-90` | Single snapshot + `inflight` | `3,000 ms` (3s) | 1 bundled rules snapshot | Local `invalidateCache()` ONLY | **Stale up to 3s** on non-mutating replicas (**`API-002`**) |
| **`HomeController.shared`** | `cms/cms.controller.ts:74` | `TtlCache` | `8,000 ms` (8s) | `200` keys | TTL expiration only (public banners, leaderboard, live tournaments, sections) | Eventual consistency (<=8s) |
| **`AttemptsService.testTrees`** | `attempts/attempts.service.ts:68` | `TtlCache` | `10,000 ms` (10s) | `100` tests | TTL expiration only | Eventual consistency (<=10s); tests with attempts are immutable anyway |
| **`AttemptsService.papers`** | `attempts/attempts.service.ts:380` | `TtlCache` | `600,000 ms` (10m) | `1,500` attempts | TTL expiration only (contains frozen immutable paper layout; timer/answers/status are always loaded fresh from DB!) | Safe across replicas (paper Q/A snapshot is immutable) |
| **`AnswerAnalysisService.cohorts`** | `proctoring/answer-analysis.service.ts:30` | `TtlCache` | `60,000 ms` (1m) | `50` tests/tournaments | TTL expiration (`worker` only) | Single `worker` process only |
| **`AuthService.streakDone`** | `auth/auth.service.ts:195-205` | `Map<userId, istDay>` | IST calendar day (`YYYY-MM-DD`) | `200,000` (clears at cap) | DB `applyStreak` also checks `lastActiveOn` (`lines 213-221`) & idempotent XP key, so cross-replica misses are safe | Safe (idempotent DB guard) |
| **`TokensService.keyObjects`** | `common/tokens.service.ts:49` | `Map<secret, KeyObject>` | Process lifetime | 2 secrets (`USER`, `ADMIN`) | Never (process env immutable) | N/A |
| **`PaymentsService.inflight`** | `payments/payments.service.ts` | `singleFlight` `Map<key, Promise>` | Duration of in-flight call | Active requests | Deleted in `finally` | Per-replica only; durable dedupe uses DB unique `idempotencyKey` |

---

## 4. Complete Inventory of Redis Keys & Prefixes

| Key Pattern | TTL | Writer(s) | Reader(s) | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **`config:{key}`** | `30s` | `AppConfigService.get` | `AppConfigService.get` | Serialized DB JSON per config key (invalidated immediately on write via `del` + `'config:changed'`) |
| **`attest:chal:{id}`** | `300s` (5m) | `AttestationService.challenge` | `AttestationService.consume` (one-time `del`) | Play Integrity / App Attest single-use challenge nonce (`attestation.service.ts:54-63`) |
| **`throttle:*`** | Window (default 60s) | `ResilientThrottlerStorage` | Global `ThrottlerGuard` (`300/60s`) & route `@Throttle` | Distributed rate limiting |
| **`dynrl:{ruleId}:{key}`** | `rule.windowMs` | `SecurityEnforcerMiddleware` | `SecurityEnforcerMiddleware` | Admin-configured dynamic WAF/path rate limits |
| **`revoked:user:{userId}`** | `30s` | Admin suspension / user deletion / GDPR erasure / security actions | `UserAuthGuard.canActivate` | Prevents 5s local `userCache` from accepting freshly suspended users |
| **`login:fail:{email}`** | `900s` (15m) | `AuthService.login` | `AuthService.login` | Brute-force account lockout (threshold = 10) |
| **`lock:{name}`** | `20s`–`600s` | `RedisService.withLock` | All 9 Redis-locked periodic workers | Single-leader mutual exclusion |
| **`proctor:offline:{sessionId}`** | Set/reset on heartbeat | `ProctoringService.flagOffline` | `ProctoringService.heartbeat` / `flagOffline` | Emits `CONNECTION_LOST` once per offline episode |
| **`duel:paid:streak:{userId}` / `loss:{userId}`** | Multi-day / duel lifecycle | `DuelsGateway` | `DuelsGateway` | Consecutive paid-duel win/loss throttling against bots |
| **`telemetry:rl:*` / similar** | Short window | `TelemetryService` | `TelemetryService` | Batch telemetry ingestion throttling |

*(Note: when Redis is unavailable, `RedisService` degrades gracefully for reads/writes; `ResilientThrottlerStorage` flips a 5s circuit breaker to in-memory throttling, while `withLock` skips worker execution so replicas don't collide.)*

---

## 5. HTTP & CDN Caching

- **Static Uploads (`apps/api/src/main.ts:65-66`):** Express serves `/uploads/*` with `maxAge: '7d'` and `index: false` (`Cache-Control: public, max-age=604800`).
- **Private Evidence (`apps/api/src/proctoring/proctoring.controller.ts:110-124`, `storage.service.ts:122-138`):** `GET /v1/proctor/evidence?key=...&exp=...&sig=...` enforces HMAC expiry (`sig = hmac_sha256(secret, key:exp)`) and serves private files dynamically with no public static mount.
- **Public JSON Endpoints:** Dynamic endpoints (`/v1/app/config`, `/v1/catalog/exams`, `/v1/home`, `/v1/store/*`) rely on in-memory `TtlCache` rather than HTTP `ETag`/`Cache-Control` response headers so config toggles and published content reflect quickly without CDN purge delays.

---

## 6. Related Documents

- [BACKEND-ARCHITECTURE.md](../architecture/BACKEND-ARCHITECTURE.md)
- [AUTHENTICATION-AND-AUTHORIZATION.md](./AUTHENTICATION-AND-AUTHORIZATION.md)
- [TRANSACTIONS-AND-CONCURRENCY.md](./TRANSACTIONS-AND-CONCURRENCY.md)
- [MODULES-CORE-IDENTITY-CMS-NOTIFS.md](./modules/MODULES-CORE-IDENTITY-CMS-NOTIFS.md)

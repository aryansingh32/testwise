# Environment Configuration

- **Investigation Date**: 2026-12-11
- **Repository Branch**: `main`
- **Commit Hash**: `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Scope**: Environment variable declarations across `apps/api/.env.example`, `apps/admin/.env.example`, `apps/mobile/.env.example`, `deploy/oracle/docker-compose.yml`, and `apps/api/src/common/production-env.ts`. **Zero secret values are read or exposed.**

---

## Environment Files Present (Key Names Verified Only)

- `apps/api/.env` (19 keys active locally: `DATABASE_URL`, `PORT`, `JWT_USER_SECRET`, `JWT_ADMIN_SECRET`, `CORS_ORIGINS`, `PUBLIC_BASE_URL`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `REDIS_URL`, `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_PATH`, `PLAY_INTEGRITY_SA_FILE`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `COARENA_API_KEY`, `COARENA_BASE_URL`, `COARENA_ANTHROPIC_BASE_URL`, `COARENA_MODEL`).
- `apps/admin/.env`: `VITE_API_URL`.
- `apps/mobile/.env`: `EXPO_PUBLIC_API_URL`.
- Production VM secrets (unaccessed): `/opt/testwise/{.env, app.env, seed.env}` and `/opt/testwise/secrets/firebase-adminsdk.json`.

---

## Production Startup Validation (`apps/api/src/common/production-env.ts` & `tokens.service.ts`)

When `NODE_ENV === 'production'`:
- `production-env.ts` / `main.ts` enforces non-placeholder secrets (`JWT_USER_SECRET`, `JWT_ADMIN_SECRET` >= 32 chars, `DEVICE_HASH_SALT` set, non-localhost `CORS_ORIGINS` / `PUBLIC_BASE_URL`).
- `MockProvider.isConfigured()` returns `false` in production so unconfigured gateways cannot silently simulate money.

---

## Key Environment Variables by Subsystem

| Category | Variables | Notes / Defaults |
|---|---|---|
| **Database & Redis** | `DATABASE_URL`, `REDIS_URL`, `POSTGRES_PASSWORD` | Prod compose adds `?connection_limit=25&pool_timeout=10&connect_timeout=3`; local port `5433` |
| **HTTP & Lifecycle** | `PORT` (`4000`), `CORS_ORIGINS`, `PUBLIC_BASE_URL`, `SHUTDOWN_DELAY_MS` (`3000`), `SHUTDOWN_TIMEOUT_MS` (`25000`) | Health turns 503 during drain before SIGTERM exits |
| **Auth & Security** | `JWT_USER_SECRET`, `JWT_ADMIN_SECRET`, `DEVICE_HASH_SALT`, `EVIDENCE_MAX_MB` (`8`) | `TokensService` enforces `>=32` char JWT secrets |
| **Workers / Split Roles** | `DUELS_ENGINE_ENABLED`, `ANSWER_ANALYSIS_ENABLED` | `false` on `api1`/`api2`; `true` on `worker`; local dev defaults `DUELS_ENGINE_ENABLED` to enabled when unset |
| **Payments** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `MOCK_WEBHOOK_SECRET` | Razorpay selectable in admin only when all 3 keys are set (or env/admin config); `PaytmProvider` unimplemented |
| **Firebase & Push** | `FIREBASE_PROJECT_ID` (`testwisee`), `FIREBASE_SERVICE_ACCOUNT`, `FIREBASE_SERVICE_ACCOUNT_PATH`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY`, `APNS_PRIVATE_KEY_PATH`, `APNS_BUNDLE_ID`, `APNS_PRODUCTION` | Note: `APNS_PRIVATE_KEY_PATH` is read in `push.providers.ts:100,111` but omitted from `.env.example` |
| **Proctoring & LiveKit** | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `PLAY_INTEGRITY_SA_JSON`, `PLAY_INTEGRITY_SA_FILE` | Local dev uses LiveKit `devkey`/`secret` |
| **AI (Coarena)** | `COARENA_API_KEY`, `COARENA_BASE_URL`, `COARENA_ANTHROPIC_BASE_URL`, `COARENA_MODEL` | `COARENA_ANTHROPIC_BASE_URL` read into field in `ai.service.ts:45-46` but unused |
| **Admin / Mobile Build** | `VITE_API_URL`, `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_API_TIMEOUT_MS`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `ALLOW_CLEARTEXT`, `EAS_BUILD_PROFILE` | `localhost`/`127.0.0.1` auto-rewritten to LAN/Tailscale host on dev clients |

For full runtime hierarchy & `CONFIG_REGISTRY` keys, see [CONFIGURATION-ARCHITECTURE.md](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/architecture/CONFIGURATION-ARCHITECTURE.md).

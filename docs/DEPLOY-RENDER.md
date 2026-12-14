# Deploying Testwise API on Render (Free Tier)

Stack topology:
- **Web Service**: Render Free (`512 MB` RAM, Node `20.20.2`, `singapore` region)
- **PostgreSQL**: Neon Serverless Free (`ap-southeast-1`, pooled runtime `DATABASE_URL`)
- **Redis**: Upstash Redis Free (`rediss://` TCP/TLS for Socket.IO adapter, distributed locks, and throttling)
- **Object Storage**: Tigris S3 (`https://t3.storage.dev`, private bucket `testwise` for `/uploads/*` fallback & signed proctoring evidence/exports)

---

## 1. Blueprint / Render Service Configuration

`render.yaml` in the repo root configures the `testwise-api` web service automatically:

- **Root Directory**: `.` *(monorepo root so `@testwise/shared` and `pnpm-lock.yaml` resolve)*
- **Build Command**:
  ```bash
  corepack enable && corepack prepare pnpm@12.6.0 --activate && pnpm install --frozen-lockfile --prod=false && pnpm --filter @testwise/shared build && pnpm --filter @testwise/api run prisma:generate && pnpm --filter @testwise/api build
  ```
- **Start Command**:
  ```bash
  cd apps/api && node --max-old-space-size=384 dist/main.js
  ```
  *(Starts the compiled API directly with `cwd=apps/api` and a `384 MB` V8 heap ceiling inside Render's `512 MB` RAM limit, avoiding runtime Corepack/pnpm overhead.)*
- **Health Check Path**: `/ping` *(lightweight `200 OK` without triggering Neon/Upstash usage)*

---

## 2. Database Migrations (Must Use Unpooled Neon URL)

Because `DATABASE_URL` uses Neon's PgBouncer `-pooler` host for runtime connection pooling, **apply Prisma migrations against the direct unpooled URL (`DATABASE_URL_UNPOOLED`)** before exposing traffic:

```bash
DATABASE_URL="<neon-unpooled-url>" pnpm --filter @testwise/api run prisma:deploy
```

Create the initial `SUPER_ADMIN` account (no self-signup route exists on `/v1/admin/auth`):

```bash
SEED_ADMIN_EMAIL="<admin-email>" SEED_ADMIN_PASSWORD="<strong-password>" DATABASE_URL="<neon-unpooled-url>" pnpm --filter @testwise/api run seed
```

---

## 3. Environment Variables

Required in Render Environment:
- `NODE_ENV=production`
- `DATABASE_URL` — Neon pooled connection string (`?sslmode=require&channel_binding=require`)
- `REDIS_URL` — Upstash `rediss://...` TLS URL
- `JWT_USER_SECRET`, `JWT_ADMIN_SECRET` — distinct secrets, `>=32` characters each
- `CORS_ORIGINS` — comma-separated HTTPS origins (web & admin SPA, no paths/wildcards)
- `PUBLIC_BASE_URL` — `https://<your-service>.onrender.com` (used for upload URLs, signed evidence links, and Razorpay callbacks)
- `DUELS_ENGINE_ENABLED=true`
- `SHUTDOWN_DELAY_MS=0`, `SHUTDOWN_TIMEOUT_MS=15000` *(stays inside Render's `30s` `SIGTERM` deadline)*
- `DEVICE_HASH_SALT` — unique secret salt
- `TIGRIS_STORAGE_ENDPOINT=https://t3.storage.dev`, `TIGRIS_STORAGE_BUCKET=testwise`, `TIGRIS_STORAGE_ACCESS_KEY_ID`, `TIGRIS_STORAGE_SECRET_ACCESS_KEY`

Optional integration credentials (features remain safely gated until configured):
- **Razorpay**: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` *(plus switch `payments.gateway` → `RAZORPAY` in Admin Settings)*
- **Firebase Auth / Push**: `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT` *(JSON or base64)*
- **Apple Push**: `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY`, `APNS_BUNDLE_ID`, `APNS_PRODUCTION`
- **LiveKit Video Proctoring**: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`
- **Android Play Integrity**: `PLAY_INTEGRITY_SA_JSON` *(note: default `proctoring.policy` requires attestation on mobile unless adjusted in Admin Settings)*
- **Coarena AI**: `COARENA_API_KEY`, `COARENA_MODEL`

---

## 4. Operational Notes & Verification

- Check readiness after deploy:
  - `GET /ping` → `200 OK`
  - `GET /health` → `200 OK` (`ok: true`, `db: true`, `redis: "PONG"`, `storage: "s3"`)
  - `GET /v1/admin/enterprise/monitoring/runtime` *(admin bearer token)* → RSS, heap, HTTP in-flight, and adaptive job run telemetry
- **Neon Free (`100 CU-hrs/mo`)**: Avoid external `24/7` `/ping` keepalives; allowing Render to spin down after 15 minutes of inactivity lets Neon auto-suspend during off-hours.
- **Large media**: Keep banner video uploads small (`<=10 MB`) on the Free `512 MB` instance.

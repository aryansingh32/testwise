# Deploying Testwise Student Web App (`@testwise/mobile`) to Cloudflare

`apps/mobile` configures `"output": "single"` in [app.json](../apps/mobile/app.json), so `expo export --platform web` produces a pure static SPA in `apps/mobile/dist`.

Configured files:
- [apps/mobile/wrangler.jsonc](../apps/mobile/wrangler.jsonc) — Cloudflare Workers Static Assets (`name: testwise-web`, `assets.directory: ./dist`, `not_found_handling: single-page-application`)
- [apps/mobile/public/_headers](../apps/mobile/public/_headers) — immutable caching for `/_expo/static/*`, revalidation on `/index.html`, and baseline security headers (copied into `apps/mobile/dist/_headers`)
- [apps/mobile/package.json](../apps/mobile/package.json) — `"build:web": "pnpm --filter @testwise/shared build && expo export --platform web"`

*(No `_redirects` file is used: Workers handles SPA fallback via `"not_found_handling": "single-page-application"`, and Cloudflare Pages handles SPA fallback automatically when no root `404.html` exists.)*

---

## Option 1: Cloudflare Workers + Static Assets (Recommended)

In **Cloudflare Dashboard -> Workers & Pages -> Create -> Import a repository** (`aryansingh32/testwise`, branch `main`):

- **Worker name:** `testwise-web` *(must match `"name"` in `apps/mobile/wrangler.jsonc`)*
- **Root directory:** leave blank *(repo root so Cloudflare runs `pnpm install` against root `package.json` + `pnpm-lock.yaml`)*
- **Build command:**
  ```bash
  pnpm --filter @testwise/mobile run build:web
  ```
- **Deploy command:**
  ```bash
  npx wrangler deploy --config apps/mobile/wrangler.jsonc
  ```
- **Build Watch Paths (optional, Recommended):**
  `apps/mobile/**`, `packages/shared/**`, `package.json`, `pnpm-lock.yaml`

### Build & Runtime Environment Variables (Cloudflare Dashboard -> Settings -> Build -> Variables and secrets)
```env
NODE_VERSION=20.20.2
EXPO_PUBLIC_API_URL=https://testwise-9djq.onrender.com
EXPO_PUBLIC_API_TIMEOUT_MS=45000
```
*(Optional: set `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` if you later wire web Google sign-in. Setting `EXPO_PUBLIC_API_TIMEOUT_MS=45000` avoids timeouts when the Render Free API wakes from sleep.)*

---

## Option 2: Cloudflare Pages (Static Site Alternative)

If you use **Workers & Pages -> Create -> Pages -> Connect to Git**:
- **Root directory:** leave blank *(repo root)*
- **Build command:** `pnpm --filter @testwise/mobile run build:web`
- **Build output directory:** `apps/mobile/dist`
- **Build Watch Paths:** `apps/mobile/**`, `packages/shared/**`, `package.json`, `pnpm-lock.yaml`
- **Environment Variables:** same `NODE_VERSION`, `EXPO_PUBLIC_API_URL`, and `EXPO_PUBLIC_API_TIMEOUT_MS` as above.

*(SPA fallback works automatically on Pages because there is no root `404.html`, and headers use `apps/mobile/dist/_headers`.)*

---

## Required Post-Deploy Step (Backend CORS)

Once Cloudflare gives you your live URL (for example `https://testwise-web.<subdomain>.workers.dev`, `https://testwise-web.pages.dev`, or your custom domain), add that exact `https://` origin to **`CORS_ORIGINS`** on your Render backend (`testwise-9djq`):

```env
CORS_ORIGINS=https://testwise-admin.onrender.com,https://testwise-web.<your-subdomain>.workers.dev
```

*(Save & let Render restart `testwise-9djq`.)*

---

## Manual CLI Deploy (Optional)

```bash
EXPO_PUBLIC_API_URL=https://testwise-9djq.onrender.com \
EXPO_PUBLIC_API_TIMEOUT_MS=45000 \
pnpm --filter @testwise/mobile run build:web

npx wrangler deploy --config apps/mobile/wrangler.jsonc
```

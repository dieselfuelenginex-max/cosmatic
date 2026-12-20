# COSMATIC — Staging Environment

Status as of 2026-12-20 (Asia/Rangoon): Neon staging branch **created
and verified read-only**. Render staging services **not created yet**
(steps below; creating them needs owner approval). No production
data change, deploy or push was made for this setup.

## Production live check (read-only, 2026-12-20)

- `GET https://cosmatic-api.onrender.com/health` → 200,
  `{"status":"ok","service":"cosmatic",...}` (~0.55s, warm).
- `GET https://cosmatic-web.onrender.com/s/moon` → 200, SPA shell
  (455 bytes, `lang="my"`); deep link served correctly.
- `GET https://cosmatic-api.onrender.com/public/shops/moon` → 200,
  `total: 100` products (first page 50). Note: API routes are at
  `/public/...`, **not** `/api/public/...` (that returns 404).
- API security headers present: HSTS
  (`max-age=31536000; includeSubDomains`), `x-content-type-options:
  nosniff`, `x-frame-options: DENY`,
  `referrer-policy: strict-origin-when-cross-origin`,
  `permissions-policy: camera=(), microphone=(), geolocation=(),
  payment=()`. No `Content-Security-Policy` header observed.
- Web security headers present: HSTS
  (`max-age=315360000; includeSubdomains; preload`),
  `x-content-type-options: nosniff`. No CSP / frame / referrer /
  permissions headers observed on the static site.

## Neon staging branch (created 2026-12-20)

| Item | Value |
|---|---|
| Project | `patient-bar-18176297` |
| Branch name | `staging` |
| Branch id | `br-ancient-morning-bizkjmdb` |
| Parent (production) branch | `production` / `br-dark-night-bi56kk8g` |
| Endpoint id | `ep-round-salad-biue77du` (read_write, state: active) |
| Direct host | `ep-round-salad-biue77du.c-5.ap-southeast-1.aws.neon.tech` |
| Pooled host | `ep-round-salad-biue77du-pooler.c-5.ap-southeast-1.aws.neon.tech` |
| Database / role | `neondb` / `neondb_owner` |

Created via the Neon API (`POST /projects/{id}/branches` with a
read_write endpoint, HTTP 201) through the registered `custom.neon`
connector. Connection URIs were fetched in memory only and never
printed or stored in this repo; get them from the Neon console (or
the connector helper pattern) when configuring Render.

Read-only verification over the Neon HTTPS SQL endpoint
(pooled URI, `SELECT count(*)` only):

- 45 public tables; `schema_migrations` = 19 rows, latest
  `0019_migration_ledger.sql` (matches `migrations/0001`–`0019`).
- `shops` = 3 (slugs: `cosmic`, `moon`, `moonb`),
  `shop_products` = 112, `products` (central catalog) = 100,
  `brands` = 29, `orders` = 2, `users` = 2.

### ⚠️ Data handling — staging is a full production copy

A Neon branch is a copy-on-write clone of production at creation
time. This branch therefore contains **real production data**:
user accounts and password hashes, sessions/tokens, orders,
customer data and payment-slip references. Rules:

- Treat staging access like production access. Do not share the
  staging URLs publicly and do not invite pilot testers onto this
  branch until the owner decides on scrubbing.
- Before any wider use, with explicit owner approval: invalidate
  copied sessions/auth tokens on the branch, and decide whether to
  scrub/anonymise users, customers and orders, or reset the branch
  from a scrubbed state. (Not done in this setup — no data changes
  were authorised.)
- Staging writes never flow back to production, and production
  writes after 2026-12-20 do not appear in staging. To refresh:
  delete and recreate the branch, or use Neon "reset from parent"
  — either re-copies production data, so the rules above apply
  again. Refreshing is an owner-approved operation.
- Never point staging services at the production endpoint, and
  never point production services at the staging endpoint. Check
  the host contains `ep-round-salad-biue77du` before every staging
  DB operation.

## Render staging services (to create, owner approval required)

Repo: `dieselfuelenginex-max/cosmatic`. There is no `render.yaml`
in the repo; production was configured in the dashboard, so mirror
it manually. Deploy the **same commit as production** first, with
auto-deploy **off** (manual deploys only) so staging never changes
by surprise. If a service name is taken, Render appends a suffix —
then use the real assigned URLs everywhere below instead of the
assumed ones.

### 1. API — `cosmatic-api-staging` (Web Service)

1. Render dashboard → New → Web Service → connect the repo.
2. Name: `cosmatic-api-staging`. Runtime: Node (repo requires
   Node >= 20). Root directory: *(blank — repo root)*.
3. Build command: `npm ci`
4. Start command: `npm start` (runs `node src/index.js`; Render
   provides `PORT`).
5. Instance type: Free (same limits/sleep behaviour as production).
6. Auto-deploy: **Off**. Health check path: `/health`.
7. Add the API environment variables below, then create/deploy.

### 2. Web — `cosmatic-web-staging` (Static Site)

1. Render dashboard → New → Static Site → same repo.
2. Name: `cosmatic-web-staging`. Root directory: `frontend`.
3. Build command: `npm ci && npm run build`
4. Publish directory: `dist`
5. Add rewrite rule: `/*` → `/index.html` (SPA deep links such as
   `/s/moon` must serve the shell, as in production).
6. Add `VITE_API_BASE_URL` below **before** the first build — Vite
   bakes it into the bundle at build time; changing it later needs
   a rebuild/redeploy.
7. Auto-deploy: **Off**.

### Environment variables (names only — values in dashboards only)

API (`cosmatic-api-staging`):

| Variable | Staging value |
|---|---|
| `NODE_ENV` | `production` (match prod cookie/security behaviour) |
| `PORT` | set by Render — do not set manually |
| `DATABASE_URL` | staging **pooled** URI (host `ep-round-salad-biue77du-pooler...`) |
| `DATABASE_MIGRATION_URL` | staging **direct** URI (host `ep-round-salad-biue77du...`, no `-pooler`); only needed for migration/seed runs, can be omitted from the running service |
| `CORS_ALLOWED_ORIGINS` | `https://cosmatic-web-staging.onrender.com` (exact origin, never `*`; also the CSRF Origin allowlist) |
| `APP_PUBLIC_URL` | `https://cosmatic-web-staging.onrender.com` |
| `EMAIL_PROVIDER` | `none` — verification/reset email stays blocked on staging too; use pre-verified/test accounts, never real customer emails |
| `EMAIL_FROM` | leave unset while `EMAIL_PROVIDER=none` |
| `AI_PROVIDER` | leave unset (deterministic assistant only; no LLM in runtime) |
| `KEEPALIVE_URL` / `KEEPALIVE_INTERVAL_MS` | leave unset on staging (do not burn free instance hours; cold starts are acceptable) |
| `R2_ACCOUNT_ID` | same Cloudflare account is OK |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | **separate token scoped only to the staging buckets** below |
| `R2_ENDPOINT` | account R2 S3 endpoint (same form as production) |
| `R2_BUCKET` | `cosmatic-images-staging` (new bucket — **never** the production `cosmatic-images`) |
| `R2_SLIP_BUCKET` | `cosmatic-slips-staging` (new **private** bucket, no public domain — slips must never get a public URL) |
| `R2_PUBLIC_BASE_URL` | staging bucket's public r2.dev/custom URL only |

Web (`cosmatic-web-staging`):

| Variable | Staging value |
|---|---|
| `VITE_API_BASE_URL` | `https://cosmatic-api-staging.onrender.com` (no trailing slash) |

No `FIREBASE_*` / `VITE_FIREBASE_*` / `VITE_DEV_AUTH_TOKEN` on
staging — first-party auth only, and a dev auth token must never be
set on a deployed service.

R2 buckets must be created first (Cloudflare dashboard): public
`cosmatic-images-staging` (product images) and private
`cosmatic-slips-staging` (payment slips). Staging must never read
or write the production buckets; a staging-scoped API token
enforces this even if a bucket name is mistyped.

### Smoke test after creation

1. `curl https://cosmatic-api-staging.onrender.com/health` → 200.
2. `curl https://cosmatic-api-staging.onrender.com/public/shops/moon`
   → 200 with the copied catalog (proves the staging DB is wired;
   check the count, not customer data).
3. Open `https://cosmatic-web-staging.onrender.com/s/moon` —
   storefront loads products from the staging API (no CORS errors).
4. Log in with a staging-only test account; confirm the session
   cookie is `Secure; HttpOnly; SameSite=None` and mutations pass
   CSRF/Origin checks from the staging origin only.
5. Upload a test product image (lands in
   `cosmatic-images-staging`) and place a COD test order with a
   fake slip (lands in private `cosmatic-slips-staging`).
6. Confirm production is untouched: prod `/health` and
   `/public/shops/moon` unchanged, no test order in production.

## Migrations and seed on staging

- The branch already contains schema + data through migration
  `0019`. **Do not** run `scripts/migrate.js` /
  `scripts/migrate-http.js` with `--force` against it — `--force`
  re-runs every file and is only for a known-empty database.
- New migrations: apply incrementally and reviewed, staging first
  (show SQL → apply that file via the staging **direct** URI →
  verification queries → record in `schema_migrations`), then
  production with separate owner approval. See
  `docs/DEPLOYMENT.md` and `docs/MIGRATION-MANIFEST.md`.
- Central-catalog seed (only if needed; staging already has the
  100-product central catalog). Dry-run first, `--apply` second,
  and verify the target host before applying:

```bash
# Guard: print ONLY the host and stop unless it is the staging endpoint
node -e "const h=new URL(process.env.DATABASE_MIGRATION_URL).host; console.log(h); if(!h.startsWith('ep-round-salad-biue77du.')){console.error('NOT STAGING - abort');process.exit(1)}"

DATABASE_MIGRATION_URL='<staging direct URI from Neon console>' \
  node scripts/seed-central-from-shop.js --shop-slug moon          # dry-run

DATABASE_MIGRATION_URL='<staging direct URI from Neon console>' \
  node scripts/seed-central-from-shop.js --shop-slug moon --apply  # write
```

The seed script is idempotent (brands/categories by slug, central
products by variant SKU) and reads `DATABASE_MIGRATION_URL` from
the environment before `.env` — always pass it inline as above so
a local production `.env` can never be picked up by accident.

## Teardown

1. Render: delete `cosmatic-web-staging` and
   `cosmatic-api-staging` (or suspend them to stop traffic first).
2. Cloudflare R2: empty and delete `cosmatic-images-staging` and
   `cosmatic-slips-staging`; revoke the staging-scoped API token.
3. Neon: delete the `staging` branch (`br-ancient-morning-bizkjmdb`)
   in the console or via
   `DELETE /projects/patient-bar-18176297/branches/br-ancient-morning-bizkjmdb`.
   This destroys the production-data copy — that is the point;
   confirm no staging-only work needs keeping first.
4. Remove any staging URLs from bookmarks/docs; production
   services, buckets and branch are unaffected by all of the above.

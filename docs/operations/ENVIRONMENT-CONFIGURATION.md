# COSMATIC Environment Configuration

Names only — never commit/log real values. Verified against Render env-name lists + code + `.env.example` on 2026-12-20. Legend: ✅ set on Render, ❌ missing, 🗑 stale.

## Backend (cosmatic-api)

| Name | Required | Render | Purpose / notes |
|---|---|---|---|
| NODE_ENV | yes | ✅ | `production` on Render (assumed value; name verified) |
| PORT | Render sets | — | API listen port |
| DATABASE_URL | yes | ✅ | Neon **pooled** URL; connecting user currently `neondb_owner` (BYPASSRLS) and must `SET LOCAL ROLE cosmatic_app`. Never expose to browser |
| DATABASE_MIGRATION_URL | migrations only | ❌ (correct) | Neon direct URL; local/operator only, keep off Render |
| CORS_ALLOWED_ORIGINS | yes prod | ✅ | Exact frontend origin(s); also CSRF Origin allowlist; never `*` |
| APP_PUBLIC_URL | yes prod | ✅ | Frontend base for verification/reset links |
| EMAIL_PROVIDER | blocked | ✅ | `none` until provider chosen; prod delivery blocked, tokens never logged |
| EMAIL_FROM | with provider | ❌ | Set when email provider lands |
| R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY | for uploads/slips | ✅ | Server-side only |
| R2_BUCKET / R2_PUBLIC_BASE_URL | for images | ✅ | Public image bucket + r2.dev/custom domain |
| R2_SLIP_BUCKET | **yes if image bucket public** | ✅ | Must be a **separate PRIVATE bucket** — set, privacy unverified (CLOUDFLARE-AUDIT.md) |
| R2_ENDPOINT | optional | ❌ | Override only |
| MFA_ENCRYPTION_KEY | **yes for prod MFA** | ❌ **gap** | 32-byte base64/64-hex; `src/services/totp.js` refuses prod enrollment without it. Back up in vault; loss = MFA re-enroll |
| AI_PROVIDER | disabled | ❌ (correct) | No runtime LLM by owner decision; deterministic assistant only |
| KEEPALIVE_URL / KEEPALIVE_INTERVAL_MS | optional | ✅ / ❌ | Self-ping `/health` (default 10 min) vs Render free sleep |
| FIREBASE_PROJECT_ID | no | 🗑 ✅ | Firebase removed from code; delete after owner approval |

Local `.env` names (audit tree): NODE_ENV, PORT, DATABASE_URL, DATABASE_MIGRATION_URL, FIREBASE_PROJECT_ID (stale), CORS_ALLOWED_ORIGINS. `.env.example` documents core + R2 + email names but **omits MFA_ENCRYPTION_KEY, KEEPALIVE_*, AI_PROVIDER** — update example when next approved.

## Frontend (cosmatic-web, build-time; all VITE_* ship in bundle)

| Name | Render | Notes |
|---|---|---|
| VITE_API_BASE_URL | ✅ | API origin, no trailing slash; only required var (`frontend/.env.example`) |
| VITE_FIREBASE_API_KEY / APP_ID / AUTH_DOMAIN / PROJECT_ID | 🗑 ✅ | Stale post-Firebase; remove + rebuild after approval |

## Rules

- Secrets live in Render/Neon/Cloudflare dashboards + owner vault; placeholders only in `.env.example`; never in Git/chat/logs/audit docs.
- Any env change on Render triggers redeploy — treat as a deploy (owner approval, smoke test).
- Rotation: Neon password → update DATABASE_URL (Render+local) and DATABASE_MIGRATION_URL (local); R2 key → update R2_ACCESS_KEY_ID/SECRET together; MFA_ENCRYPTION_KEY rotation requires MFA re-enrollment plan.

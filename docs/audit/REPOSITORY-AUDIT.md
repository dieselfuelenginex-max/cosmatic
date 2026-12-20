# COSMATIC Repository Audit — Part 2 (2026-12-20, local only)

Scope: `~/workspace/cosmetic-shop-platform`, stated HEAD 77267b5
(local tree has no `.git`; HEAD not independently verified).
No production changes, no deploy, no push. Prior docs read first:
`docs/reviews/CURRENT-*` and `P0-*` (P0 fixes already local,
baseline backend 247 / frontend 73). Findings below were
re-verified against current code, not assumed from those docs.

## Inventory (verified)
- Backend: 63 JS files under `src/`+`scripts/` (~12k LOC), Express 4,
  pg + Drizzle (schema/documentation; runtime is raw parameterized SQL),
  Zod, Argon2. JS ESM only; no TypeScript, no Firebase, no
  DeepSeek/LLM runtime (grep-verified; `src/ai/provider.js` is a
  disabled-provider stub, assistant is rule-based).
- Frontend: 29 non-test JS/JSX files, React 19 + Vite + Tailwind 4.
- Migrations: 19 SQL files after this audit (0019 added, NOT applied
  to production). Manifest regenerated (`docs/MIGRATION-MANIFEST.md`).
- TODO/FIXME/XXX/HACK: none in src/frontend/scripts (only `XXXXXX`
  format strings). Console logging: 7 sites, no structured logger.
- CI: `.github/workflows/ci.yml` exists locally; pushed/green status
  UNVERIFIED (no `.git`, workflow-push constraint documented in file).

## Dead code
- Export scan: many exports are unused externally but used internally
  or are schema/constants — not dead. `getDb`/`closeDb`
  (`src/db/client.js`) are unused but are the documented DB entry
  points; kept deliberately. No frontend lib/component file is
  unreferenced. **No dead code removed** — nothing met the
  "clearly unused" bar safely.
- `scripts/migrate.js` / `migrate-http.js`: deprecated in-header in
  favour of the ledger runner; kept for fresh-DB bootstrap reference.

## Architecture / business logic (verified good)
- Tenant isolation: whole shop handler in one tenant transaction,
  membership checked inside, non-member 404, composite FKs, RLS
  ENABLE+FORCE with fail-closed `NULLIF` context (platform flag
  bypass is BE-12, still open — any DB login can set it; accepted
  risk until roles are split, not fixable locally without prod role
  changes).
- Orders/inventory: `FOR UPDATE` balance rows, sorted variant
  locking, idempotent stock restore, SKIP LOCKED expiry sweep.
- Platform role matrix + MFA lockout/recovery: fixed in P0 round,
  present in code (re-verified by grep + test suite).

## Still open (not fixed here — need owner decision / prod / provider)
- P1 BE-03/FE-10 email provider absent: verification, password
  reset, invites dead in production; shop creation gated on
  verification. UI copy may still imply mail was sent.
- P1 BE-05 suspended/closed shop mutation policy undecided.
- P1 BE-06/BE-07 subscription limits/billing-period/overpayment.
- P1 BE-08 refund/re-payment cap; BE-09 safe-integer gaps outside
  orders/payments; BE-13 R2 inside DB tx; BE-14 public reservation
  abuse (scheduler now bounds duration; per-phone caps/CAPTCHA open).
- P1 FE-05 limit=100 truncation, FE-06 payment retry, FE-07 finance
  date, FE-09 auth-me failure handling, FE-12 a11y, FE-14 stale docs.
- Backup/restore drill, R2 slip private bucket, KBZPay/WavePay
  numbers, live E2E: unverified / owner steps.

## Fixes applied in Part 2 (local, with tests)
1. Migration ledger (BE-11): `migrations/0019_migration_ledger.sql`
   (additive, idempotent, RLS platform-only, no readonly grant) +
   `scripts/migrate-ledger.js` (advisory lock, checksum verify,
   pending-only, explicit `--baseline-through` for the existing
   hand-migrated DB, refuses non-empty DB with empty ledger).
   NOT applied to production. Owner runbook: approve, then
   `node scripts/migrate-ledger.js --baseline-through=0018`, then
   plain run applies 0019.
2. Reservation-expiry scheduler (BE-10): `src/jobs/reservation-expiry.js`
   wired in `src/index.js`; env-gated (default on in production),
   unref, overlap guard, error-tolerant, batch clamped.
3. Security headers (BE-27): `src/api/security-headers.js`.
4. Query caps: pagination `offset` max 10000 (3 route files);
   LIMIT caps on financial categories (500), customer addresses
   (100), platform variants (500), plans (100), pending invites
   (200); release-expired batch clamped 1..500 in service.
5. Validation (BE-18 partial): image URLs must be http(s)
   (routes + catalog-routes); invalid finance date now 400 not 500.
6. `.env.example` sync (BE-17/FE-13): MFA_ENCRYPTION_KEY,
   AI_PROVIDER, KEEPALIVE_*, RESERVATION_EXPIRY_*, VITE_API_BASE_URL
   note; R2_SLIP_BUCKET already present from P0 round.
7. `npm audit`: could not run — registry audit endpoint returned
   403 policy_denied (both backend and frontend). No dependency
   changes made. UNVERIFIED vulnerability status.

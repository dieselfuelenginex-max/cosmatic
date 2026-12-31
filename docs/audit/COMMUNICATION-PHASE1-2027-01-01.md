# GLOVERA Unified Communication — Phase 1 Report (2027-01-01)

LOCAL ONLY. Migration 0024 was NOT applied to prod/staging, nothing
deployed or pushed. No external provider calls. Backup branch was
created by the parent before this work (staging branch limit
exceeded; Neon untouched).

## Files

- `migrations/0024_communication_core.sql` — additive core tables.
- `src/communication/contracts.js` — channel/status constants,
  settings schema, normalized inbound message validation (strict:
  a payload `shopId` is rejected; shop is resolved server-side).
- `src/communication/crypto.js` — AES-256-GCM encrypt/decrypt with
  `COMMUNICATION_ENCRYPTION_KEY` (totp.js pattern, separate key,
  NO plaintext fallback: missing/invalid key fails closed always).
- `src/communication/service.js` — list/upsert channel settings,
  rotate deep-link code (128-bit random, base64url 22 chars),
  idempotent webhook-event recording, delivery outbox enqueue
  (dedupe-key idempotent), resolve shop by deep-link code / page_id
  in platform context then `downgradeToTenantContext`.
- `src/communication/index.js` — re-exports.
- `src/api/communication-routes.js` — mounted in `src/app.js`:
  - `GET /shops/:shopId/communication/channels` (member)
  - `PUT /shops/:shopId/communication/channels/:channel` (ownerOnly, mutation)
  - `POST /shops/:shopId/communication/channels/:channel/rotate-code` (ownerOnly, mutation)
  - Audit-logged (rotation event only, never the code).
- `src/db/schema/communication.js` — Drizzle schema, exported from
  `src/db/schema/index.js`.
- `tests/communication-phase1.test.js` — 11 tests.
- `tests/helpers/auth.js` — `ALL_MIGRATIONS` += 0024.
- `tests/db.test.js`, `tests/app.test.js` — table lists += 6 tables.
- `tests/db09.test.js` — migration list += 0024, table count
  49 → 55, sweep seeds communication rows; `webhook_events`
  excluded from the own-shop sweep (platform-only RLS) and covered
  by the Phase 1 test instead.
- `docs/MIGRATION-MANIFEST.md` — regenerated (`npm run db:manifest`,
  24 migrations).
- `.env.example` — `COMMUNICATION_ENCRYPTION_KEY` placeholder
  (commented, no value); `TELEGRAM_BOT_TOKEN` /
  `TELEGRAM_WEBHOOK_SECRET` / `TELEGRAM_BOT_USERNAME` commented as
  future Phase 2.

## DB / RLS decisions

- `shop_channels` — UNIQUE(shop_id, channel), UNIQUE(shop_id, id),
  `deep_link_code` UNIQUE (≥22 chars), `page_id` UNIQUE nullable,
  `page_token_encrypted` nullable (messenger only, CHECK),
  settings jsonb object, status disabled/enabled/disconnected/error.
- `channel_identities` — UNIQUE(shop_id, channel, external_user_id),
  composite FK (shop_id, channel) → shop_channels, role
  customer/owner (owner requires user_id).
- `conversations` — composite FK to identity, status
  open/handoff/closed, one active conversation per identity
  (partial unique), unread_count, last_message_at.
- `messages` — composite FK to conversation, direction/sender_type/
  status checks, body ≤ 10000, provider message id unique per
  (shop, channel) when present.
- `webhook_events` — platform-scoped: UNIQUE(provider,
  provider_event_id), shop_id nullable, `payload_hash` sha256 hex
  only (no raw payload/PII), status received/processed/failed/ignored.
- `communication_delivery_logs` — outbox: kind/status checks,
  attempts/max_attempts/next_retry_at, dedupe_key unique per shop
  when present, composite FKs to identity/conversation, queue index.
- RLS: five shop-owned tables FORCE RLS + tenant policy exactly as
  0023 (shop match OR platform admin). `webhook_events` FORCE RLS +
  platform-admin-only policy. Grants: cosmatic_app
  SELECT/INSERT/UPDATE/DELETE; PUBLIC and cosmatic_readonly revoked;
  cosmatic_migrator ALL (conditional on role existence, as 0023).
- Secret hygiene: API views never select/return
  `page_token_encrypted` (only owner-facing `hasPageToken` boolean);
  `deep_link_code` and `page_id` are owner-only in responses;
  members see status/settings only. GET synthesizes disabled
  defaults for unconfigured channels (no row created on read);
  first PUT/rotate creates the row and generates a deep-link code.

## Tests

New `tests/communication-phase1.test.js` (11): migration tables +
FORCE RLS; owner PUT/GET with code, no token leak (seeded ciphertext
absent from responses); manager GET status/settings only (no code/
page id/token); manager PUT/rotate 403, non-member 404, bad
channel/settings 400; rotate changes code at 128-bit length; RLS
cross-tenant denial (channel/conversation/identity reads, write
into other shop rejected, webhook_events invisible to tenant);
webhook idempotency duplicate returns original; deep-link
resolution downgrades to tenant context; delivery enqueue +
dedupe; crypto roundtrip + fail-closed missing/invalid key;
normalized-message validation rejects payload shopId.

Full backend suite (`npm test`): **27 test files, 333 tests, all
passed** (exit 0).

## Risks / not done

- Migration not applied anywhere; applying to staging/prod needs
  owner approval + backup branch first (staging branch limit was
  exceeded at backup time — resolve before staging apply).
- No webhook endpoints, provider adapters, delivery worker, or UI
  yet (Phases 2–4). `enqueueDelivery`/`recordWebhookEvent` are
  service-level only.
- Plan gating (autoreply by plan) not implemented; settings exist
  but nothing enforces them until Phase 2.
- `COMMUNICATION_ENCRYPTION_KEY` must be set (secure entry) before
  any Page token is stored in Phase 3; key rotation = re-encrypt.
- Message retention period still an open owner decision (Phase 0 §7).

## Next (owner approval per phase)

1. Approve applying 0024 to staging, then prod (backup first).
2. Phase 2 Telegram: BotFather bot + token via secure entry,
   webhook secret, deep-link /start, owner linking, order
   notifications via outbox, autoreply + handoff + kill switch.

# GLOVERA Unified Communication — Phase 0 Audit (2027-01-01)

Read-only audit. No code, DB, env, or deploy changes made. STOP after this report; Phase 1 needs owner approval.

## 1. Verified existing architecture

- Stack: JavaScript ESM (`"type":"module"`), Express 4, Drizzle ORM + raw SQL via `pg`, Zod, Vitest + PGlite + supertest. Deps are minimal (argon2, drizzle-orm, express, pg, zod) — no HTTP client lib; outbound calls use global `fetch` (Resend, R2 SigV4 hand-rolled). Telegram/Meta adapters can use `fetch`, no new dependency needed.
- Auth: first-party (Firebase removed 2026-12-19). Argon2id passwords, opaque hashed sessions (`src/auth/session.js`), HttpOnly cookie + CSRF/Origin (`src/auth/csrf.js`, `src/api/context.js`). No OAuth/social login exists yet.
- Tenancy: `src/db/tenant-context.js` `withTenantContext()` — one transaction, `SET LOCAL ROLE cosmatic_app` (NOBYPASSRLS), transaction-local `app.shop_id/app.user_id/app.is_platform_admin`, fail-closed. `downgradeToTenantContext()` pattern exists for verified-lookup-then-tenant-write (acceptInvite) — directly reusable for webhook shop resolution.
- Authorization: `src/api/context.js` verifies active shop membership (OWNER/MANAGER) inside the tenant transaction; non-member → 404. `ownerOnly` option exists. Platform admin is separate with permission matrix, default-deny.
- RLS: migrations 0001–0023, 49 `FORCE ROW LEVEL SECURITY` statements; new tables in 0022/0023 follow tenant policy + composite FK pattern.
- Assistant: `src/services/assistant.js` exports pure `buildAssistantReply(message, products, currencyCode)` (line 137) + `parseAssistantQuery/scoreProduct`. DB-grounded, Burmese, no LLM. `buildAssistantReplyWithProvider` falls back to rule-based; `AI_PROVIDER=none`. Ideal reuse: webhook handler loads shop products, calls pure function.
- Orders/payment: `src/services/storefront.js` (757 lines, public checkout, idempotency, rate limit), `orders.js`, `shop-payments.js` (full payment + COD, verify/reject/collect, ledger). Audit via `src/services/audit.js`. No event/outbox system exists — notifications must hook after commit at service call sites, or add a small outbox table.
- Subscriptions: `src/services/subscriptions.js`, plan `limits` jsonb (trial/basic/pro seeded in migration 0009: managers/products/orders_per_month). Feature gating can extend limits jsonb (e.g. `telegram_autoreply:true`) + server check helper `assertWithinLimit`-style. No entitlement table.
- Rate limiting: DB-backed `src/services/rate-limit.js` + auth rate limit. Idempotency: `src/services/idempotency.js` (checkout). Both reusable for webhooks.
- Encryption pattern: `src/services/totp.js` AES-256-GCM with env key (`MFA_ENCRYPTION_KEY`). Page tokens should use a separate `COMMUNICATION_ENCRYPTION_KEY`, same pattern, never returned to frontend.
- Jobs: `src/jobs/reservation-expiry.js` scheduler pattern (interval, kill switch) — reusable for delivery retry worker.
- Frontend: React pages incl. `StorefrontSettings.jsx`, `Members.jsx`, `Assistant.jsx`, `ShopLayout.jsx`; i18n EN/MM, dark theme. Unified Inbox = new page + nav entry; channel settings fit StorefrontSettings/More.
- Env: `.env.example` documents DATABASE_URL, CORS, Resend, R2, MFA key, AI_PROVIDER=none. New vars needed (Phase 2+): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, later `META_APP_ID/SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `COMMUNICATION_ENCRYPTION_KEY`. None set yet.
- Tests: 26 backend files (322 passing at last run), frontend 122. PGlite gives real RLS in tests — cross-tenant webhook tests feasible.

## 2. Reusable modules / integration points

| Need | Reuse |
|---|---|
| Tenant transaction | `withTenantContext`, `downgradeToTenantContext` |
| Membership/role check | `src/api/context.js` |
| Auto-reply | `buildAssistantReply` pure function |
| Webhook idempotency | `idempotency.js` pattern + unique provider event id |
| Rate limit | `rate-limit.js` DB buckets |
| Token encryption | `totp.js` AES-256-GCM pattern, new key |
| Audit | `audit.js` |
| Retry worker | `reservation-expiry.js` scheduler pattern |
| Plan gating | `subscriptions.js` limits jsonb |
| Outbound HTTP | global fetch (Resend/R2 precedent) |

## 3. Required DB changes (additive only, Phase 1 design)

Proposed migration 0024 (not created in Phase 0):
- `shop_channels` (shop_id, channel telegram/messenger, status, deep_link_code unique unguessable, page_id unique nullable, page_token_encrypted, settings jsonb: notifications on/off, autoreply kill switch, handoff) — FORCE RLS tenant policy.
- `channel_identities` (shop_id, channel, external_user_id, role customer/owner, user_id nullable FK, display name) unique (channel, external_user_id, shop_id).
- `conversations` (shop_id, channel, identity_id, status open/handoff/closed, unread_count, last_message_at).
- `messages` (shop_id, conversation_id composite FK, direction, sender_type customer/ai/human/system, body, provider_message_id unique per channel, created_at).
- `webhook_events` (provider, provider_event_id unique, shop_id nullable, processed_at, payload_hash — not raw PII payload) for idempotency; platform-scoped insert then downgrade to tenant.
- `communication_delivery_logs` / outbox (shop_id, kind, payload jsonb minimal, status, attempts, next_retry_at) for order notifications after commit.
All shop-owned: shop_id + FORCE RLS + composite FKs + indexes. Webhook entry: verify signature/secret first, resolve shop from deep-link code / page_id via platform-context lookup of mapping table only, then `downgradeToTenantContext` for all writes. Never trust payload shop_id.

## 4. Security risks / threat model outline

- Cross-tenant leakage via webhook routing → resolve shop only from server-side mapping (code/page_id); tenant RLS on every write; tests Tenant A cannot read/route B.
- Deep-link abuse (guessing/enumeration) → 128-bit random code, rotatable, rate-limited /start, code grants customer chat only, never owner rights. Owner linking requires separate authenticated dashboard flow (one-time code from logged-in session).
- Webhook spoofing/replay → Telegram secret token header check; Meta `X-Hub-Signature-256` HMAC with app secret; unique provider event id; timestamp window where available.
- Token leakage → Page tokens AES-256-GCM encrypted, separate key, never in API responses/logs; bot token env-only.
- OAuth takeover (Messenger connect) → connect flow only from authenticated owner session, state nonce, verify Page admin permission via Meta, audit log.
- Prompt injection → assistant is rule-based/DB-grounded, no LLM, so injection surface is minimal; never let message content trigger payment/order actions.
- PII exposure → notifications contain order number/total only; no slip images, no full phone/address in Telegram/Messenger.
- Rate-limit bypass / spam → per-identity + per-shop buckets, autoreply cooldown, kill switch.
- Downgrade abuse → config retained, autoreply gated server-side by plan at reply time.

## 5. Implementation plan

- Phase 1: communication core (`src/communication/` adapted to repo conventions: core, providers, webhooks, services), migration 0024, RLS, settings API (owner-only), tests. No external provider yet.
- Phase 2: Telegram single bot — webhook, deep links, owner linking, order notifications (outbox), customer auto-reply (Basic/Pro), handoff, kill switch.
- Phase 3: Messenger multi-Page — Meta OAuth connect, encrypted tokens, webhook signature, routing, 24h window handling, disconnect/rotation. Blocked on Meta App Review for public use.
- Phase 4: Unified Inbox UI in dashboard.
- Phase 5: Public API readiness docs only (versioning, payload spec), no endpoints exposed.
Each phase: files, DB/RLS changes, tests, risks, stop for owner review. No prod deploy without explicit approval; backup branch before prod migration.

## 6. Breaking changes

None expected: additive tables, new routes under `/communication/*` and `/webhooks/*`, checkout untouched (notifications via outbox after commit, failure never blocks order). Plan limits jsonb extended additively. Risk areas: webhook route must bypass cookie CSRF (signature-verified instead) — isolate middleware so existing CSRF is not weakened; raw body needed for Meta HMAC (express.json verify hook) — scope to webhook path only.

## 7. Owner decisions required

1. Create Telegram bot via BotFather (name/username e.g. GloveraBot) and provide token via secure entry — owner action.
2. Meta Developer App creation + business verification + App Review for Messenger permissions — owner action, timeline outside our control.
3. Plan gating confirm: notifications all plans, Telegram autoreply Basic/Pro, Messenger autoreply Pro.
4. Owner notification content: order number + total + link only (recommended), no customer phone.
5. Human handoff behavior: pause autoreply until owner resumes (recommended) vs timed resume.
6. Message retention period for conversations (privacy/storage).
7. Google/Facebook login is separate from this platform (social report D1–D5) — confirm order: communication first or login first.

## Verdict

Architecture is ready for Phase 1: tenant context, RLS, assistant, idempotency, rate limit, encryption and scheduler patterns all exist and are reusable. Main external blockers are owner-created Telegram bot and Meta app/review. STOP — waiting owner approval for Phase 1.

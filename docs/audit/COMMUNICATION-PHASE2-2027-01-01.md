# GLOVERA Communication Phase 2 — Telegram Single Bot (2027-01-01)

Migration 0024 applied staging -> prod (ledger 24, 6 tables FORCE RLS verified).
Phase 1 + Phase 2 pushed/deployed prod+staging.

## Implemented
- POST /webhooks/telegram: secret-token header verified timing-safe;
  fail-closed 503 without TELEGRAM_BOT_TOKEN + TELEGRAM_WEBHOOK_SECRET.
- Deep-link /start <code>: shop resolved server-side, customer identity
  + conversation created, Burmese welcome + storefront link.
- Customer messages: saved, unread count; auto-reply via existing
  buildAssistantReply (published products only, grounded) gated by
  settings.autoreplyEnabled kill switch AND plan Basic/Pro.
- Human handoff: "လူနဲ့ပြောမယ်"/human/agent -> conversation handoff,
  owner notified, AI stops until resolved (inbox Phase 4).
- Owner linking: POST .../channels/telegram/owner-link (owner-only,
  15-min one-time code, hash stored) -> identity role=owner.
- Owner notifications: new public order (post-commit, best effort,
  dedupe) + handoff/customer-message alerts, via delivery outbox.
- Delivery worker: immediate drain after webhook/order + 60s interval
  when token set; retry backoff, dead after max attempts.
- Idempotency: webhook_events unique (provider, update_id).
- Settings UI: Telegram section in shop settings (enable, notifications,
  auto-reply kill switch, customer deep link copy/rotate, owner connect).

## Tests
- Backend 342/342 (28 files; 9 new telegram tests).
- Frontend 137/137 (19 files; 15 new) + build pass.

## Owner steps to go live (BotFather)
1. Telegram app -> @BotFather -> /newbot -> name "GLOVERA", username e.g. GloveraBot (must end in bot).
2. Copy bot token; give it via secure entry (never chat) to set Render env TELEGRAM_BOT_TOKEN on cosmatic-api (+ staging if wanted).
3. Set TELEGRAM_BOT_USERNAME=<username without @> and TELEGRAM_WEBHOOK_SECRET=<random 32+ chars> in Render env.
4. Register webhook: POST https://api.telegram.org/bot<TOKEN>/setWebhook with url=https://api.glovera.app/webhooks/telegram and secret_token=<TELEGRAM_WEBHOOK_SECRET>.
5. In GLOVERA shop settings -> Telegram: enable, copy customer link, tap "Connect my Telegram (owner)" link once.

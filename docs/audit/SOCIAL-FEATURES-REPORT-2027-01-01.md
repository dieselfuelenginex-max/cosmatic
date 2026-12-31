# GLOVERA — Shop-Owner Social Features Feasibility Report

Date: 2027-01-01
Scope: Report only. No code, migration, production, or provider-console changes were made.

## Executive verdict

Yes — both feature families are feasible as shop-owner features without replacing GLOVERA's architecture:

1. **Social login for shop owners** — Google first, Facebook second, Apple only if iPhone-owner demand justifies the annual cost.
2. **Per-shop chat reply + order notifications** — Telegram first (free, no review), Messenger second (Meta app review), Viber/WhatsApp as link buttons first and bots later only with a commercial provider.

Recommended order: **Google login → Telegram order notifications → Telegram auto-reply → Facebook login → Messenger → WhatsApp/Viber bot (paid, optional).**

## 1. What exists today (verified in repo)

- **Own first-party auth, no Firebase/OAuth.** `src/auth/auth-service.js`: register/login with email + password, email verification and password-reset tokens, session rotation at login, indistinguishable invalid-login errors. `migrations/0014_first_party_auth.sql`: `users.email` (lowercase, unique index on `lower(email)`), nullable `password_hash` for legacy users, `email_verified_at`, `user_sessions`, `auth_tokens`.
- **Sessions are ready to reuse.** `src/auth/session.js`: opaque 32-byte token, only SHA-256 stored, HttpOnly cookie, idle 7 days / absolute 30 days, CSRF token derived per session. A social-login callback can end by calling the same `createSession()` — no second session system, no JWT needed.
- **No social code exists yet.** Search of `src/` and `frontend/src/` finds no Google/Facebook/Apple OAuth, Telegram, Messenger, Viber, WhatsApp, or webhook handling (only "Google Authenticator" copy for platform MFA). This is greenfield, additive work.
- **Assistant is reusable as-is.** `src/services/assistant.js` `buildAssistantReply(message, products, currencyCode)` is rule-based, grounded only in the shop's own products, Burmese replies, max 3 recommendations, no external AI key, no invented prices. Public route `POST /public/shops/:slug/assistant` and member route `POST /shops/:shopId/assistant` already feed it shop-scoped products. A chat channel only needs to supply (message, shop products) and send back `reply` (+ product links).
- **Per-shop settings pattern exists.** `frontend/src/pages/StorefrontSettings.jsx` + `GET/PUT /shops/:shopId/payment-methods` (owner-only PUT, migration `0023` `shop_payment_methods`) is the exact pattern to copy for a "Chat channels" settings card: owner-only config, shop-scoped rows, enable/disable toggles.
- **Plans exist.** `src/services/subscriptions.js` with trial/basic/pro plan codes and limits JSON — plan gating can be a limits flag, no new billing system.
- **Encryption-key precedent exists.** Platform MFA already uses a server-side encryption key in Render env (`MFA_ENCRYPTION_KEY`); per-shop bot tokens/page tokens should be encrypted at rest the same way, never returned to the frontend.

## 2. Social login for shop owners

### 2.1 How it fits

Add one table and two routes per provider; keep email/password login untouched.

Proposed `user_identities` (new migration, additive):

| Column | Notes |
|---|---|
| `id` uuid PK | |
| `user_id` FK → `users.id` | the GLOVERA account |
| `provider` text | `google` / `facebook` / `apple` |
| `provider_subject` text | provider's stable user id (`sub`); unique with provider |
| `email_at_link` text | email the provider reported when linked (audit only) |
| `created_at`, `last_login_at` | |

Unique `(provider, provider_subject)`. RLS: platform-context only, same as `user_sessions` (auth tables are not shop-tenant data).

Flow (authorization-code + PKCE where supported):

1. Login page buttons: "Google နဲ့ ဝင်မယ်" / "Facebook နဲ့ ဝင်မယ်".
2. `GET /auth/oauth/:provider/start` → redirect to provider with `state` (random, stored hashed, 10-min expiry) + `nonce` (OIDC).
3. `GET /auth/oauth/:provider/callback` on `api.glovera.app` → exchange code server-side, verify ID token signature/issuer/audience/expiry (Google/Apple) or call Graph `/me` (Facebook), read stable subject + email + email-verified flag.
4. Resolve account (rules in 2.2), then `createSession()` and redirect to `https://glovera.app/shops`. Same cookie, same CSRF, same everything downstream.

### 2.2 Account linking rules (the security-critical part)

- **Match by `(provider, subject)` first.** If linked, log that user in. Subject ids never change even if the person changes their Google/Facebook email.
- **Auto-link by email only when the provider says the email is verified** (Google `email_verified=true`; Apple verified; Facebook email is *not* guaranteed verified — treat as unverified) **and** the existing GLOVERA account's email is verified. Then insert the identity row and log in. This is how Bernard's existing `dieselfuel.enginex@gmail.com` account would link to Google with no duplicate account and shops preserved.
- **Never auto-link on an unverified email.** That is the classic account-takeover hole: attacker registers a Facebook account with the victim's email, logs in, owns the shop. If email matches but is unverified on either side: require the person to log in with password first, then link from Account settings ("Google ချိတ်မယ်") while authenticated.
- **New person, no match:** create `users` row with provider email, `email_verified_at` set only if provider verified it, `password_hash` NULL (already supported for legacy rows), identity row, session. They can set a password later via forgot-password flow.
- **Unlink** from Account settings, but block unlinking the last login method if no password is set (prevent lockout).
- Shop membership/roles are unchanged: identity proves *who*, `shop_members` still decides *which shops*. Platform-admin/MFA unchanged; social login must not bypass MFA where enrolled.

### 2.3 Provider comparison

| | Google | Facebook | Apple |
|---|---|---|---|
| Protocol | OIDC, best documented | OAuth 2.0 + Graph API | OIDC (Sign in with Apple) |
| Cost | Free | Free | Apple Developer Program **US$99/year** |
| Review | OAuth consent screen; basic scopes (openid/email/profile) need no verification review | App review required for public use beyond testers; business verification may be asked | No review, but paid membership + Services ID setup |
| Email trust | `email_verified` reliable | Email may be absent/unverified; users can decline email permission | Email may be a private relay address (`@privaterelay.appleid.com`) — linking by email often impossible, match by subject only |
| Myanmar owner fit | High (most owners have Google/Android) | High (Facebook is primary social) | Low (Android-first market) |
| Effort | Small | Medium (review wait is the risk) | Medium |

### 2.4 Setup steps only the owner (Bernard) can do

These need Bernard's own accounts; Muse can do the mechanics with him present via secure entry, but cannot create the developer accounts for him. Client secrets go straight into Render env / secure vault, never chat.

**Google (Google Cloud Console, dieselfuel account):**
1. Create/select a Google Cloud project (e.g. "GLOVERA").
2. OAuth consent screen: External, app name GLOVERA, logo, support email, homepage `https://glovera.app`, privacy-policy URL (page must exist — see risks).
3. Credentials → OAuth client ID (Web application): authorized redirect URI exactly `https://api.glovera.app/auth/oauth/google/callback` (+ staging URI for testing).
4. Put client ID/secret into Render env (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) via secure entry.

**Facebook (Meta for Developers, Bernard's Facebook account):**
1. Create app (type: Consumer / "Authenticate and request data from users with Facebook Login").
2. Add Facebook Login product; valid OAuth redirect URI `https://api.glovera.app/auth/oauth/facebook/callback`; app domains `glovera.app`.
3. Privacy policy URL + data-deletion instructions URL (required for review).
4. Test with app-role accounts first; submit for App Review (`email`, `public_profile`) before public owners can use it. Until approved, only admins/developers/testers can log in — plan launch messaging accordingly.
5. App ID/secret into Render env via secure entry.

**Apple (only if decided):** enrol in Apple Developer Program (US$99/yr, identity verification), create App ID + Services ID, key (.p8) for client-secret JWT, redirect URI registration. Private-relay email handling required.

### 2.5 Security checklist for implementation

- `state` + PKCE + `nonce`; exact redirect-URI match; codes exchanged server-side only; client secret never in frontend bundle.
- Verify ID-token signature against provider JWKS, `iss`, `aud`, `exp`; Facebook: verify access token belongs to our app (`debug_token`) before trusting `/me`.
- Rate-limit start/callback like login (existing `src/auth/rate-limit.js` pattern); audit-log link/unlink/login-via-provider.
- Do not store provider access/refresh tokens — GLOVERA needs identity only, not ongoing Google/Facebook API access. Less to leak, no token-refresh machinery.
- Session fixation: always fresh session at social login (existing rotation behaviour).
- Privacy policy + terms pages on glovera.app are prerequisites for Google consent screen and Meta review (also already a pre-public-launch gap).

## 3. Per-shop chat: reply + order notifications

Two different features share one channel connection:

- **Order notifications (owner-facing):** new order / slip submitted / payment verified → message to the shop owner's Telegram (or Messenger). One-way, low risk, immediate value: owner knows without opening the app.
- **Customer auto-reply (customer-facing):** customer messages the shop's bot/Page → rule-based assistant answers from that shop's products (price, stock, category, budget — same grounded replies as storefront), with storefront link to buy. Must include human handoff ("ဆိုင်ရှင်နဲ့ တိုက်ရိုက်ပြောမယ်" → notify owner / show phone) and must never confirm payment, promise delivery, or invent products — the current assistant already cannot invent prices/products, which is exactly why it is safe to reuse. No LLM in production runtime (standing constraint); DeepSeek stays development-only.

### 3.1 Channel comparison

| Channel | Per-shop setup | Review/cost | Auto-reply | Notifications | Verdict |
|---|---|---|---|---|---|
| **Telegram bot** | Owner creates bot via @BotFather (2 min), pastes token in Shop Settings; or one GLOVERA bot with per-shop deep-link code (simpler for owners, one token to protect) | Free, no review, generous limits | Yes, webhook | Yes, to owner chat/group | **First** |
| **Messenger (Facebook Page)** | Owner connects their Page (OAuth, `pages_messaging` etc.) | Free API, but Meta App Review + business verification; 24-hour messaging window rules | Yes, webhook | To Page inbox / owner via Page | Second; review is the long pole |
| **Viber** | Public account / bot via Viber partners | Commercial terms; bot API not freely self-serve like Telegram | Limited | Limited | Link button (`viber://chat?number=`) first |
| **WhatsApp** | WhatsApp Business Platform via Meta/BSP, dedicated number, template messages | Per-conversation pricing, business verification, template approval | Yes, paid | Template messages paid | Later, paid-plan feature only |

Interim zero-cost option for all channels: storefront "Messenger မှာ မေးမယ် / Viber / WhatsApp" deep-link buttons using shop-configured links in settings. No bot, no review, owner replies manually. This can ship with the settings card before any webhook work.

### 3.2 Architecture (fits existing patterns)

- **Config table** `shop_channels`: `shop_id` FK, `channel` (`telegram`/`messenger`/`viber_link`/`whatsapp_link`), `enabled`, encrypted credentials (`bot_token_encrypted`, page id/token), `owner_chat_id` (Telegram notification target), `auto_reply_enabled`, `notify_orders_enabled`, timestamps. Unique `(shop_id, channel)`. FORCE RLS + tenant policy like `shop_payment_methods`; credentials write-only from UI (show "connected ✓", never echo token).
- **Settings UI:** new "Chat channels" card in Storefront/Shop Settings next to Payment Settings — same owner-only PUT pattern, toggles per feature, test-message button, connection status.
- **Webhooks:** `POST /webhooks/telegram/:shopId` (verify Telegram `secret_token` header) and `POST /webhooks/messenger` (verify `X-Hub-Signature-256` with app secret; GET verify-token handshake). Webhooks are unauthenticated by nature → signature/secret check, shop lookup by channel config (never trust shop id in payload), idempotency on provider message id (dedupe table or unique constraint), fast 200 + process, rate limit per shop/chat.
- **Reply path:** webhook → resolve shop → load shop products (same query as public assistant) → `buildAssistantReply()` → send via channel API with storefront product link. Conversation state: keep stateless like the web assistant (each message answered alone); optional later: last-category context per chat id with short TTL.
- **Notification path:** order-created / slip-submitted / payment-verified events already write audit records; add a notifier call after commit (fire-and-forget with retry log, never block checkout). Message: order number, total, payment method, link to owner Orders page. No customer personal data beyond what owner already sees in dashboard; no slip images sent to chat (private evidence stays in R2/dashboard).
- **Abuse controls:** per-chat rate limit, ignore non-text/media gracefully, bot only answers product questions + greeting + handoff; owner can disable auto-reply instantly in settings; platform admin can disable a shop's channel.
- **Secrets:** bot/page tokens encrypted at rest (AES-GCM with server key, MFA-key pattern), decrypted only in webhook/notify code, redacted in logs, rotatable by owner re-pasting.

### 3.3 Owner setup per channel

- **Telegram (per-shop bot):** owner opens @BotFather → `/newbot` → name/username → copies token → pastes in GLOVERA settings → presses Start on their bot / sends `/start` so GLOVERA learns owner chat id → test message. Alternative single GLOVERA bot: owner taps deep link `t.me/GloveraBot?start=<shop-code>`; customers use same bot with shop code — simpler onboarding, but customer-facing branding is GLOVERA not the shop, and one token compromise affects all shops. Recommendation: per-shop bot for customer reply, either model works for owner notifications; decide before building (owner decision D3 below).
- **Messenger:** Bernard creates Meta app + submits review once for the platform; each owner then clicks "Connect Facebook Page", grants permissions, picks Page. Owners need a Facebook Page (not just profile).
- **Viber/WhatsApp links:** owner pastes number/link in settings. Bot versions need commercial accounts — defer.

## 4. Plan gating recommendation

Login and trust features should never be paywalled; automation that saves labour can be.

| Feature | Trial | Basic (15,000) | Pro (30,000) | Reason |
|---|---|---|---|---|
| Google/Facebook login | ✅ | ✅ | ✅ | Acquisition/trust; charging for login kills signup |
| Chat link buttons (Messenger/Viber/WhatsApp) | ✅ | ✅ | ✅ | Zero marginal cost |
| Telegram order notifications | ✅ | ✅ | ✅ | Core operations; keeps owners active (like free COD decision) |
| Telegram auto-reply | — | ✅ | ✅ | Labour-saving automation; clear upgrade reason |
| Messenger auto-reply | — | — | ✅ | Review/maintenance burden + highest owner value |
| WhatsApp bot | — | — | Paid add-on | Per-conversation provider cost must be passed through |

Enforce server-side from plan limits (existing subscriptions service), not just UI hiding; disabling on downgrade must not delete config (re-enable on upgrade), same principle as COD disable preserving orders.

## 5. Phases and effort (engineering estimates, excluding provider review waits)

| Phase | Scope | Effort |
|---|---|---|
| 0 | Privacy policy + terms pages (prerequisite for Google/Meta) | 0.5 day |
| 1 | Google login: `user_identities`, start/callback, linking rules, login buttons, Account link/unlink, tests (linking matrix incl. unverified-email takeover case) | 2–3 days |
| 2 | Chat settings card + link buttons (Messenger/Viber/WhatsApp deep links on storefront) | 1 day |
| 3 | Telegram: `shop_channels`, owner connect flow, order notifications, test message | 2 days |
| 4 | Telegram auto-reply webhook + assistant reuse + handoff + rate limits | 2 days |
| 5 | Facebook login (code 1–2 days; Meta review days–weeks, outside our control) | 1–2 days + review |
| 6 | Messenger Page connect + webhook auto-reply (code ~3 days; review outside our control) | 3 days + review |
| 7 | Apple login / WhatsApp bot | Only on demand |

Each phase: migration + RLS + tests + staging verification before prod, per standing gates; no phase depends on a later one.

## 6. Risks

- **Account takeover via email auto-link** — mitigated by verified-email-only rule (2.2); highest-severity risk in this feature set.
- **Meta review rejection/delay** — Facebook login and Messenger cannot launch publicly until approved; privacy policy, data-deletion endpoint/instructions, and a demo video are typically required. Start review early, ship Google/Telegram meanwhile.
- **Token leakage** — per-shop bot/page tokens are credentials; encryption at rest, write-only UI, log redaction, owner rotation.
- **Webhook spoofing** — signature/secret verification + idempotency; a forged "new order" or fake customer message must do nothing.
- **Auto-reply saying the wrong thing** — rule-based grounded assistant only; no payment confirmation, no delivery promises, human handoff always available; owner kill-switch.
- **Provider policy changes** — Messenger 24h window, WhatsApp pricing/templates; keep channel code isolated per provider so one channel can be disabled without touching others.
- **Support burden** — owners will paste wrong tokens / connect wrong Page; test-message button + clear Burmese setup steps in settings are part of the feature, not extras.
- **Apple private relay** — duplicate accounts if owner later uses email login with real address; subject-matching + Account linking mitigates.

## 7. Owner decisions required

- D1: Google login first — approve? (Needs Bernard to create Google Cloud OAuth client; Muse can guide/do mechanics with secure entry.)
- D2: Facebook login — start Meta app + review now (long wait) or after Google/Telegram?
- D3: Telegram model — per-shop bot (shop branding, owner pastes token) vs single GLOVERA bot (easier onboarding)?
- D4: Plan gating as in §4, or all chat features free during pilot?
- D5: Apple login — skip for now (recommended) or pay US$99/year?

## 8. Final verdict

Feasible with the current architecture; no rewrite, no Firebase, no production LLM. Google login + Telegram notifications/auto-reply are free, review-free, and reuse existing session/assistant/settings patterns — build those first. Facebook/Messenger value is real in Myanmar but gated by Meta review; start that paperwork early in parallel. Apple and WhatsApp/Viber bots are paid/commercial and should wait for owner demand.

# COSMATIC Remaining-Gaps Report — 2026-12-28

> Report first, no code changed. Method: repo/docs read, backend +
> frontend tests + build run locally, prod/staging HTTP checks,
> Neon read-only counts (HTTPS SQL), Render env-name listing
> (names only), DeepSeek Flash (`deepseek-chat`, 4 calls) review
> validated against code/live state. DeepSeek is development help
> only, never production runtime.

## Verdict

**LIMITED PILOT READY — unchanged.** One real shop, COD-first,
can start once the 4 pilot items below are closed. Public/paid
launch is **not** ready: email domain, transfer payments, platform
admin/MFA provisioning, legal pages and ops hardening remain.

## Verified state (2026-12-28)

- Tests: backend **300/300** (20 files), frontend **86/86**
  (11 files), frontend build pass with one warning: JS chunk
  555 kB (gzip 151 kB), no code-splitting.
- Live: prod API `/health` ok (~1 s), prod web + `/s/moon` 200,
  staging `/s/pilot-a` 200, staging API cold start **18 s**
  (no keepalive on staging, by design).
- Neon prod: 45 tables, RLS `FORCE` **45/45**, shops moon /
  moonb / cosmic active, 112 shop products, 51 shop product
  images, 3 orders total (all COD: 2 completed, 1 confirmed),
  2 users (1 email-verified), **0 platform admins**.
- Moon payment info live check: `kbzpay: null, wavepay: null`.
- Render env names: prod API has R2 (images + private slip
  bucket), Resend, keepalive — but **no `MFA_ENCRYPTION_KEY`**,
  and stale `FIREBASE_PROJECT_ID` remains; prod web still carries
  4 stale `VITE_FIREBASE_*` vars. No Firebase code remains in
  `src/` or `frontend/src/` (grep clean) — env residue only.
  Staging API has Resend but **no R2 env** (upload/slip storage
  off on staging).
- API security headers present (HSTS, nosniff, frame DENY,
  referrer, permissions); **no CSP** on API or frontend.
- No `LICENSE` file (public repo). CI workflow exists locally
  (`.github/workflows/ci.yml`) but is not pushed/green-verified
  (GitHub App cannot push workflow files).
- No Terms/Privacy pages, no data export/erasure flow in code
  (grep clean). Assistant remains rule-based, Burmese, stateless.

## A. Must fix before pilot (1 real shop)

| # | Gap | Evidence | Effort |
|---|---|---|---|
| A1 | Email only reaches Bernard. Resend sender `onboarding@resend.dev` delivers only to the Resend account owner until a domain is verified — a pilot shop owner's reset/verify/invite mail silently fails. | Resend behaviour + adapter default in `src/auth/email-service.js`; other-mail reset test did not arrive 2026-12-27 | S config, but needs a domain (owner decision/cost) |
| A2 | KBZPay/WavePay numbers unset; transfer + slip checkout never exercised live (0 slip orders). Either enter numbers + 1 live test order per rail, or keep pilot COD-only explicitly. | Live API paymentInfo null; orders all COD | S (owner provides numbers) |
| A3 | Owner acceptance tests still open: staging role test, visual UI confirmation (Dec 27 fixes), reset-email inbox confirmation. Pilot shop should not be first tester. | Standing context, no confirmation recorded | S (owner time) |
| A4 | Support/ops runbook for pilot: who confirms subscription payment, lapse handling, COD dispute contact channel + hours. Manual billing has no documented flow. | DeepSeek + docs check; onboarding guide exists, ops runbook partial | S |

## B. Must fix before public / paid launch

| # | Gap | Evidence | Effort |
|---|---|---|---|
| B1 | Platform admin + MFA dead in prod: `MFA_ENCRYPTION_KEY` missing, 0 platform admins — admin surface unreachable, MFA enrolment would fail. Provision key + first admin, verify. | Render env names; Neon admins=0 | S |
| B2 | Runtime DB connects as owner role, RLS depends on code `SET LOCAL ROLE`; readonly role broad SELECT (no login, latent risk). Move runtime to non-owner login role; scope/drop readonly. | Prior audits, unchanged | M |
| B3 | Remove stale Firebase env vars (prod API + web); rotate anything they exposed. | Env listing; code grep clean | S |
| B4 | Legal basics: Terms + Privacy pages (phone/address/slip data, retention, contact), data export + account/shop erasure flow, LICENSE choice for public repo. | Grep clean; no LICENSE file | S–M (owner/legal decision) |
| B5 | CI gate: push workflow via browser, green-verify, branch protection decision; dependency vuln scan (npm audit was registry-403-blocked). | Workflow local only | S |
| B6 | Frontend + API CSP headers; error monitoring/alerting beyond health hook (currently blind to prod exceptions). | Header checks | S |
| B7 | Free-tier risk: Render free sleep/bandwidth (5 GB) + Neon 6 h history. Paid tier or explicit accepted-risk + bandwidth/uptime alerts; scheduled restore drills. | Prior audits; staging 18 s cold start shows sleep cost | S monitor / cost decision |
| B8 | Staging parity: R2 staging buckets + scoped token so upload/slip flows are testable off-prod; staging keepalive if demos matter. | Staging env has no R2 | S |
| B9 | Public-order subscription-limit policy decision + concurrency/load verification (never load-tested). | Standing open items | S decision / M test |
| B10 | E2E browser smoke tests (login, checkout, slip, avatar menu, dark theme) — 386 unit/integration tests, zero real-browser E2E. | Test inventory | M |

## C. Nice to have / later

- Bulk image upload (filename→SKU into central catalog) — owner
  decision pending; 51 images / 112 products shows the pain. M.
- Bulk product import (CSV/Excel) for very large catalogs. M.
- Frontend code-splitting for 555 kB bundle. S–M.
- Dashboard summary-panel redesign — owner explicitly deferred
  2026-12-27; do not build without his word. M.
- Assistant upgrades: LLM provider choice, persona/message
  limit, vector search (pgvector installed, unused). L.
- Analytics (privacy-friendly), order analytics dashboard. S–M.
- Automated subscription billing (manual fine at pilot scale). L.
- A11y real-device pass (contrast/focus fixed Dec 27, unverified
  on device). S.

## DeepSeek Flash review — validation notes

4 chunks (product/payments/email, security/DB, UIUX/perf/ops,
pilot/legal). Accepted after code/live validation: A1, A2, A4,
B1–B8, bundle split, monitoring. Corrected/downgraded:
"slip storage policy confirm" — already private bucket +
signed links + fail-closed (Dec 20/27), not a gap; "rate-limit
audit" — email-only bucket added Dec 27 with tests; "RLS FORCE
confirm" — verified 45/45 live today; "repo secret audit" —
no evidence of secrets in repo, keep as S hygiene before public.

## Owner decisions needed (one at a time)

1. Domain for Resend verification (buy/use existing?) — unblocks A1.
2. KBZPay/WavePay numbers, or COD-only pilot confirmed — A2.
3. Bulk image upload: build or defer — C.
4. LICENSE choice + Terms/Privacy approval — B4.
5. Paid hosting vs accepted free-tier risk — B7.

## Suggested sequence

A2 numbers/test → A3 owner tests → A1 domain → A4 runbook →
pilot shop 1 (COD-first) → B1/B3/B5/B6 quick wins → B2/B4/B8 →
public-launch re-audit.

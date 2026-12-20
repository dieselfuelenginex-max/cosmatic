# Production Readiness (2026-12-20)

Verdict: **LIMITED PILOT READY**.

Ready: COD storefront pilot, tenant isolation (RLS 44/44 FORCE), first-party auth+MFA code, central/shop catalog, private slip design, keep-alive, tests 259/73 + build.

Not ready for public/paid launch: no email provider, payment numbers unset, slip e2e unexercised, MFA key/admin missing, readonly overexposure, owner-role runtime connection, no ledger in prod, backup restore undrilled, CI not green-verified, npm vulns unverified.

Unverified: load performance, real-browser E2E/a11y, Cloudflare bucket settings via API, Neon PITR.

# COSMATIC Remediation Roadmap

- Date: 2026-12-20 · Repo dieselfuelenginex-max/cosmatic · stated HEAD bfbc035 (local tree has no .git; HEAD not independently verified)
- Audit only: no fixes, no production changes, no push.


## Sequence (each step: regression test first, then fix, then verify per finding acceptance)
1. **P0 checkout/admin safety:** BE-01/FE-01 slip storage decoupling or private R2 slips; BE-02 enforce platform matrix; FE-02 members ID contract; FE-03 platform form payloads; FE-04 MFA challenge UI (or disable MFA enable until ready).
2. **P1 money/billing:** BE-06/07/08/09 subscription, billing, refund, safe-integer; FE payment duplicate-on-retry; limit=100 pagination.
3. **P1 operations:** email provider (BE-03), expiry/cleanup scheduler (BE-10), migration ledger (BE-11), readonly role narrowing (BE-12), suspended-shop gate (BE-05), reservation abuse (BE-14).
4. **P2 hardening/UX:** rate limits, validation strictness, audit completeness, a11y, docs reconciliation (FE-14), env.example completeness, security headers, code-splitting.
5. **Verification gates:** contract tests, browser E2E, real-Neon + R2 e2e, backup restore drill, CI pushed+green, then production-readiness re-audit.
Owner decisions: email provider, slip storage (private R2 vs base64 interim), MFA policy, reservation expiry/abuse limits.

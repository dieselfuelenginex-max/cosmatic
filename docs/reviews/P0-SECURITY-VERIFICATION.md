# P0 Security Verification (local)
- Slip: private prefix, no public URL in API, presigned 5min only via member-authed order detail, cross-tenant 404, anon 401; validation pre-upload; failure leaves no order; duplicate checkout one order/one upload. Caveat: R2_SLIP_BUCKET private bucket required in prod.
- Platform: role matrix table-driven test anon/owner/manager/support/catalog/super/inactive/forged; default-deny unknown permission.
- Members: last-owner, self-escalation, manager slot lock, audit.
- Forms: strict backend unchanged, invalid payloads rejected in contract tests.
- MFA: lockout DB-persisted (session recreation proof), recovery hashed/single-use, reset audited+self refused, no secret in status/audit, CORS/cookie prod shape tested.
Not verified: live R2, live browser cross-site MFA, prod Neon.

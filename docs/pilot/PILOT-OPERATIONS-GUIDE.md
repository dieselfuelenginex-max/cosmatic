# Pilot Operations Guide
Monitoring: keepalive hook checks /health every 10 min; Render logs (no secrets/PII); Neon dashboard storage/compute; R2 usage vs free tier (10GB); order failure = check API logs + audit_logs.
Daily: check pending_verification orders, low stock, subscription past_due, health.
Manual-assist workflows: email verification/reset/invite (no provider — owner-assisted), KBZ/Wave number setup, image upload help, subscription manual payment verification, platform admin provisioning + MFA_ENCRYPTION_KEY setup.
Incident: rollback per docs/operations/PRODUCTION-ROLLBACK-PLAN.md; Neon branch restore within 6h history only.
Support intake: shop slug, order number, screenshot; never ask passwords/codes.

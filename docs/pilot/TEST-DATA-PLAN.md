# Test Data Plan
Script: scripts/seed-pilot-test-data.js — dry-run default; --apply needs PILOT_ADMIN_PASSWORD, PILOT_OWNER_A_PASSWORD, PILOT_OWNER_B_PASSWORD, PILOT_STAFF_PASSWORD (12–128 chars) + --i-understand-staging + PILOT_STAGING_BRANCH=staging for any non-local host. Refuses moon/moonb/cosmic. Idempotent by natural keys; second run creates 0 rows.
Data (all TEST-marked): super_admin, owners A/B, managers A/B, shops pilot-a (Pro, paid invoice) / pilot-b (Basic, issued invoice), central product listed in both at different prices, 1 custom product each, variants/prices/history/inventory, 2 customers/shop + address, COD confirmed + completed paid + KBZPay pending slip order per shop.
Never seed prod. Staging branch currently holds prod copy — treat as sensitive until scrubbed.

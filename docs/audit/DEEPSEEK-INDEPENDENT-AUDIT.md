# DeepSeek Independent Audit
Model used: deepseek-chat (reasoner tried first on chunk 1)
Input: redacted source chunks only, no secrets/PII.

## Chunk 1

# Audit — `src/api/context.js` (chunk 1/5)

---

## HIGH — Authentication is a prefix *allowlist*; every other route is silently public

**SEVERITY** | **file** | **evidence** | **impact** | **fix**

HIGH | `src/api/context.js` | `const API_PREFIXES = ['/shops','/categories','/brands','/products','/platform'];` … `if (!API_PREFIXES.some(...)) { return next(); }` — the middleware **returns without authenticating** for anything not in that list. | This is default-*permit*, the inverse of what the comment ("Public storefront routes are not behind requireAuth") describes. Any authenticated route added outside these five prefixes — e.g. `/orders`, `/me`, `/invoices`, `/subscriptions`, `/audit`, `/auth/me` — ships with no session check, no user-status check and no CSRF check, and fails **silently** (no error, no log). The identity used downstream in `shopRoute` (`req.user.id`) is then `undefined`, which surfaces as a 500 at best and as an unauthenticated write/read in any handler written defensively with `req.user?.id`. | Invert the logic: authenticate every request by default and require an **explicit** public-route predicate (method + exact path) to skip, e.g. `if (isPublicRoute(req)) return next();`. Add a unit test that asserts an unknown route is rejected, not passed through.

---

## HIGH — Path comparisons are string-exact while Express routing is non-strict and case-insensitive

**SEVERITY** | **file** | **evidence** | **impact** | **fix**

HIGH | `src/api/context.js` | Gate: `req.method === 'POST' && req.path === '/shops' && nodeEnv === 'production' && !resolved.user.emailVerified`. Allowlist: `req.path === p \|\| req.path.startsWith(\`${p}/\`)`. | Two concrete bypasses, because Express defaults to `strict routing = false` (trailing slash matches) and `case sensitive routing = false`:

1. **Shop-creation gate bypass** — `POST /shops/` → `'/shops/'.startsWith('/shops/')` is true so auth runs, but `req.path === '/shops'` is false so the email-verification gate is skipped, and Express still routes it to `POST /shops`. An unverified production user creates a shop, defeating the stated owner decision.
2. **Auth skip via case** — `POST /Shops/1/products` matches the route case-insensitively, but `'/Shops/1/products'.startsWith('/shops/')` is false, so `requireAuth` calls `next()` **before** session resolution, user-status check and `assertCsrf`. Same for `req.path` when the middleware is mounted under a prefix (`/api/shops` matches nothing → whole app unauthenticated). |

Fix: do not string-compare `req.path`. Add `app.set('case sensitive routing', true); app.set('strict routing', true);`, canonicalize (lowercase + strip trailing slash) before any comparison, or better, attach the gate to the route definition (`router.post('/shops', requireVerifiedEmail, ...)`) instead of a global path check. Also compare against `req.baseUrl + req.path` if mounted under a prefix.

---

## MEDIUM — `withPlatformFlag` unconditionally resets to `false`, corrupting platform context mid-transaction

**SEVERITY** | **file** | **evidence** | **impact** | **fix**

MEDIUM | `src/api/context.js` | `await client.query("SELECT set_config('app.is_platform_admin','true',true)"); try { return await fn(); } finally { await client.query("SELECT set_config('app.is_platform_admin','false',true)"); }` | `platformRoute` opens the transaction with `{ isPlatformAdmin: true }`. If any platform handler uses `beginIdempotency`, the `finally` sets the flag to `'false'` for the **remainder of the same transaction**, silently dropping platform privileges for all subsequent queries in that handler — partial writes, spurious RLS denials, or a half-applied mutation that then commits. The helper assumes the flag started as `false` and never restores the prior value. | Save and restore: `const prev = (await client.query("SELECT current_setting('app.is_platform_admin', true) AS v")).rows[0].v;` … `finally { set_config(..., prev ?? 'false', true) }`. Even better: move the claim/complete into a `SECURITY DEFINER` function or a separate short-lived connection so the tenant transaction never carries platform privilege at all.

---

## MEDIUM — Idempotency is opt-in and its request hash is not canonical

**SEVERITY** | **file** | **evidence** | **impact** | **fix**

MEDIUM | `src/api/context.js` | `const key = req.get('idempotency-key'); if (!key) return { replay: null, complete: async () => {} };` and `const requestHash = createHash('sha256').update(JSON.stringify(req.body ?? {})).digest('hex');` | (a) A client that omits the header gets no dedup at all — retries after a timeout double-create orders/products. For a create endpoint this is a duplicate-charge/duplicate-record risk, not just convenience. (b) `JSON.stringify` is key-order-sensitive: `{"a":1,"b":2}` and `{"b":2,"a":1}` hash differently, so a legitimately retried request can be classified as a key-reuse conflict (`claimIdempotencyKey` behavior not visible here) and the client is told its own retry is an attack. | Require `Idempotency-Key` on create/mutating routes (fail `VALIDATION` if absent) rather than no-op. Hash a canonical form: stable key sort at every nesting level, and exclude server-derived/volatile fields. Also enforce a charset/length check (`/^[\x21-\x7e]{1,200}$/`) before the key reaches SQL.

---

## MEDIUM — MFA enforcement for platform routes is per-handler opt-in; the wrapper only records failures

**SEVERITY** | **file** | **evidence** | **impact** | **fix**

MEDIUM | `src/api/context.js` | `platformRoute(fn, permission)` checks only `platform_admins.status='active'` + `hasPlatformPermission(adminRole, permission)`, then `return fn(client, {...})`. The only MFA-related code is `catch (err) { if (err?.mfaFailureReason) await recordMfaFailure(...) }`. | MFA is enforced *inside each handler* (a handler must throw an error tagged `mfaFailureReason`). A newly added privileged `platformRoute` that forgets this code path is fully accessible with a password-only session, and nothing in the wrapper fails closed. Default-deny is claimed for `permission` but not for MFA. | Add an `options` argument (`platformRoute(fn, permission, { requireMfa: true })`) and make `requireMfa` the default for any permission above read-only, or enforce step-up inside the wrapper by inspecting a session MFA claim. Add a test that a platform route without the MFA tag is rejected.

---

## MEDIUM — Membership check accepts *any* role, contradicting the documented OWNER/MANAGER model

**SEVERITY** | **file** | **evidence** | **impact** | **fix**

MEDIUM | `src/api/context.js` | Doc: "Membership (active OWNER/MANAGER) is verified first". Code: `SELECT role FROM shop_members WHERE shop_id = $1 AND user_id = $2 AND status = 'active'` — no role predicate; the only role enforcement is `if (options.ownerOnly && role !== 'OWNER')`. | If any non-privileged membership role exists in the schema (STAFF, VIEWER, etc.), it passes `shopRoute` and can perform **every** mutation except those explicitly flagged `ownerOnly`. Authorization therefore depends on every route author remembering `ownerOnly`, with read-only members implicitly authorized for writes. | Change the query to `AND role IN ('OWNER','MANAGER')` or add an explicit `options.roles = [...]` allowlist defaulting to the least-privileged set, and treat `ownerOnly` as a special case of it. Add a test for each role against a representative mutation route.

---

## LOW — `skipReadOnlyCheck` and `mutation` are developer-supplied flags with no cross-check

**SEVERITY** | **file** | **evidence** | **impact** | **fix**

LOW | `src/api/context.js` | `if (options.mutation) { subscription = await getSubscriptionStatus(...); if (!options.skipReadOnlyCheck && subscription.readOnly) throw ... }` and `return fn(client, { ..., subscription, req })`. | A route that writes but forgets `mutation: true` bypasses the read-only subscription gate entirely and also receives `subscription: null` (any handler reading `ctx.subscription.readOnly` throws). Conversely `skipReadOnlyCheck: true` is safe only if the handler actually calls `assertWithinLimit` — nothing enforces that. | Make `mutation` required (throw if `fn` writes without it, or derive from `req.method`), and register the `skipReadOnlyCheck` routes in a small explicit map so the exemption list is reviewable. Add a test asserting `POST/PATCH/DELETE` on a `past_due` shop returns `SUBSCRIPTION_READ_ONLY`.

---

## LOW — Unvalidated `shopId` reaches the tenant context and the idempotency scope string

**SEVERITY** | **file** | **evidence** | **impact** | **fix**

LOW | `src/api/context.js` | `const shopId = req.params.shopId;` passed straight into `withTenantContext(pool, { shopId, userId: req.user.id }, ...)`, and `const scope = \`shop:${shopId}:user:${userId}:${operation}\`;` | A non-UUID `shopId` produces a Postgres cast error from `set_config`/RLS rather than a 404 (500 instead of 404, contradicting the "shop existence is not leaked" goal and polluting logs). The colon-delimited scope is an ambiguous composite key: `shopId="s1:user:u1", userId="u2"` and `shopId="s1", userId="u1"` are only distinguishable because `userId` is a server-side UUID — a format change would silently create key collisions between scopes. | Validate `shopId` with a UUID regex/pg type check before `withTenantContext` and return `NOT_FOUND` on failure (preserves the no-leak property). Encode scope as a structured value (`JSON.stringify(['shop',shopId,'user',userId,operation])` or store columns `(shop_id, user_id, operation, key)` with a composite unique index).

---

## LOW — `recordMfaFailure` failure masks the original error

**SEVERITY** | **file** | **evidence** | **impact** | **fix**

LOW | `src/api/context.js` | `catch (err) { if (err?.mfaFailureReason) { await recordMfaFailure(pool, req.user.id, err.mfaFailureReason); } throw err; }` | If the post-rollback write throws (DB unavailable, lock contention), the original tagged error is discarded and the caller gets an unrelated 500. The counter increment is also the only durable record of the attempt, so the lockout can silently not increment. | Wrap in its own try/catch and rethrow the original: `try { await recordMfaFailure(...) } catch (e) { /* log */ } throw err;`. Ensure the counter increment is atomic (`UPDATE ... SET failures = failures + 1`) so concurrent attempts cannot be lost.

---

## LOW — Session/status validated outside the transaction that performs the work (TOCTOU)

**SEVERITY** | **file** | **evidence** | **impact** | **fix**

LOW | `src/api/context.js` | Session lookup: `await withPlatformContext(pool, (client) => resolveSession(client, rawToken))` — a **separate connection/transaction** from the later `withTenantContext(...)` in `shopRoute`/`userRoute`/`platformRoute`. | A session revoked or a user suspended between the two transactions is still authorized for the remainder of the request. Also means two round-trips across two connections per request. | Re-validate `user_sessions.revoked_at IS NULL` and `users.status = 'active'` inside the tenant transaction (one extra indexed read), or carry the session id in the tenant context and let an RLS policy/guard re-check it.

---

## LOW — `audit()` writes `afterData` verbatim with no redaction

**SEVERITY** | **file** | **evidence** | **impact** | **fix**

LOW | `src/api/context.js` | `export async function audit(client, ctx, action, entityType, entityId, afterData = null)` → `writeAuditLog(client, { ..., afterData })`. | Because the helper is a pass-through, any handler that hands it a full entity row writes `password_hash`, session tokens, invite tokens, emails or other PII into `audit_log`, which is typically retained longer and read by more roles than the source table. | Add a redaction layer in `writeAuditLog` (drop keys matching `/password|token|secret|hash/i`, truncate long blobs) or require callers to pass an explicit allowlisted projection. Add a test that auditing a user row does not emit credential columns.

---

## LOW — Idempotency replay is the handler's responsibility; ignoring it re-executes side effects

**SEVERITY** | **file** | **evidence** | **impact** | **fix**

LOW | `src/api/context.js` | `beginIdempotency` returns `{ replay: {status, body} }` or `{ complete }`; nothing in the helper prevents `fn` from running after a replay is detected. | A route that calls `beginIdempotency` but forgets `if (r.replay) return send(r.replay)` performs the mutation a second time while still returning the idempotency conflict/first response path. The safety property lives in every call site rather than in one place. | Provide a wrapper, e.g. `idempotent(shopRoute(...))`, that owns the replay short-circuit and the `complete(status, body)` call so a route cannot forget. Add a test that replays a key and asserts the mutation ran exactly once.

---

## Missing tests (no test files in this chunk)

- `requireAuth` path matching: trailing slash (`POST /shops/`), upper/mixed case (`POST /Shops`), double slash, percent-encoded path, and requests when the middleware is mounted under a prefix. Assert the email-verified gate and the auth bypasses above cannot occur.
- Unknown/未registered route prefix (e.g. `/orders/1`) is rejected as unauthenticated rather than passed through.
- CSRF: state-changing request without `x-csrf-token` rejected; non-state-changing allowed; check `isStateChanging` method coverage (POST/PUT/PATCH/DELETE) and that a failing CSRF does not leak whether the session was valid.
- `shopRoute`: non-member → 404 (not 403, no shop-existence leak); every membership role against a mutation route; `ownerOnly` routes for non-OWNER; `past_due`/`expired`/`none` subscription → `SUBSCRIPTION_READ_ONLY` on mutation routes; read routes still work when read-only; every `skipReadOnlyCheck` route actually calls `assertWithinLimit`.
- `platformRoute`: no admin row → 403; inactive admin row → 403; role without the permission → 403; **omitted** `permission` → denied for every role including `super_admin`; client-supplied role headers/body ignored; MFA failure row is committed in its own transaction **and** the original error is still returned; `recordMfaFailure` throwing does not mask the error.
- `withPlatformFlag`: platform transaction that calls `beginIdempotency` still has `app.is_platform_admin = 'true'` afterwards (currently would fail); nested/repeated calls; flag restored on throw.
- `beginIdempotency`: replay returns byte-identical status/body; same key + different body → conflict; semantically-equal bodies with different key order → same hash (currently fails); key > 200 chars rejected; key with non-ASCII/control characters; omitted header behavior documented by test; rollback of the handler leaves no stale claim row; concurrent same-key requests.
- `audit`: row is written in the same transaction and rolls back with it; `afterData` redaction; `shopId` null in `userRoute`/`platformRoute` contexts.

## Chunk 2

## Findings

**HIGH | src/api/promo-routes.js | `POST /public/shops/:slug/promo-preview` returns `loyalty_points` for any `customerPhone` supplied, gated only by `assertPublicRateLimit(pool, req, 'publicOrders')` | Unauthenticated phone-number enumeration: an attacker can probe arbitrary phone numbers against a shop and learn (a) whether the number is a registered customer and (b) their loyalty balance. Rate limiting is the only control and is keyed to the `publicOrders` bucket, not to this endpoint, so it is shared with order traffic and likely generous. | Require proof of ownership (OTP / signed token) before returning loyalty balance; or drop `loyaltyPoints` from this endpoint entirely and expose it only on an authenticated customer route. If kept, use a dedicated, tight rate-limit bucket and return a uniform response for unknown numbers (currently `0` vs. actual balance leaks existence).**

**MEDIUM | src/api/promo-routes.js | `promoBody` refine: `(b.kind === 'percent') === (b.percent != null) && (b.kind === 'fixed') === (b.fixedMinor != null)` — but `percent`/`fixedMinor` are `.optional()` and the refine does not forbid the *other* field being set | A `percent` promo can also carry `fixedMinor` (and vice versa); both are persisted (`b.percent ?? null, b.fixedMinor ?? null`). Downstream `previewPromoCode` behavior is not shown, so a row with both set may be applied inconsistently or double-counted. | Add `.refine(b => b.kind === 'percent' ? b.fixedMinor == null : b.percent == null)` or strip the irrelevant field before insert.**

**MEDIUM | src/api/promo-routes.js | `PATCH /shops/:shopId/variants/:variantId/meta` uses `'expiryDate' in b` / `'barcode' in b` as the "was provided" flags, but zod `.optional()` on a key that is present with value `undefined` still yields `'expiryDate' in b === true` | If a client sends `{ "expiryDate": undefined }` (or a JSON body where the key is present but null-ish), the CASE branch fires with `$4 = null`, silently clearing `expiry_date` instead of leaving it unchanged. Same for `barcode`. This is a data-integrity/logic bug, not just cosmetic. | Use `b.expiryDate !== undefined` (and `b.barcode !== undefined`) as the flag, or `.strict()` + explicit null handling. Note `.nullable().optional()` means explicit `null` *should* clear — distinguish `undefined` (absent) from `null` (clear).**

**MEDIUM | src/api/promo-routes.js | `PATCH /shops/:shopId/variants/:variantId/meta` is registered with `{ mutation: true }` only — no `ownerOnly` — while all promo mutations use `{ mutation: true, ownerOnly: true }` | If `shopRoute`'s `ownerOnly` gates write access to shop owners, any non-owner staff role with shop access can rewrite variant expiry dates and barcodes. Whether that is intended depends on role model not shown; flagging the inconsistency. | Confirm intended role; if expiry/barcode edits are owner-level, add `ownerOnly: true`. If staff-level is intended, document it and ensure the role check is explicit rather than implicit.**

**MEDIUM | src/api/promo-routes.js | `GET /shops/:shopId/expiry-alerts` joins `inventory_balances ib ON ib.shop_id=spv.shop_id AND ib.shop_product_variant_id=spv.id` and selects `COALESCE(ib.quantity_on_hand,0)` — if a variant has multiple inventory balance rows (e.g., per location) this produces duplicate variant rows and inflated/duplicated alerts | Duplicate alerts per variant and potentially wrong stock figures; also `ORDER BY spv.expiry_date` with duplicates. | Aggregate: `SUM(ib.quantity_on_hand)` with `GROUP BY`, or join a single canonical balance row. Verify schema for uniqueness of `(shop_id, shop_product_variant_id)`.**

**LOW | src/api/promo-routes.js | `GET /public/marketplace` runs under `withTenantContext(pool, { isPlatformAdmin: true }, ...)` and queries `shops` directly with no tenant filter | This is intentional for a public directory, but it means the query bypasses RLS via platform-admin context. Any future column added to the SELECT (e.g., owner email, billing fields) would be exposed publicly with no RLS backstop. | Keep the SELECT column list minimal and add a comment/test asserting only public columns are returned; consider a dedicated read-only DB role instead of `isPlatformAdmin` for public endpoints.**

**LOW | src/api/promo-routes.js | `GET /public/marketplace` `search` escapes `%`/`_`/`\` for ILIKE but the `ESCAPE '\'` clause is applied — correct — however `q.search` is not trimmed and an empty-string search yields `pattern = '%%'` matching everything | Minor: empty `search=` behaves as no filter; not a vuln but a logic quirk. | Treat empty string as `null` before building `pattern`.**

**LOW | src/api/promo-routes.js | `POST /public/shops/:slug/promo-preview` accepts `subtotalMinor` from the client and returns the computed discount via `previewPromoCode` | Client-controlled subtotal means the preview can be gamed to probe discount rules (e.g., find the minimum subtotal that unlocks a promo, or max discount caps). Low impact since it's a preview, but it is an oracle. | Acceptable for UX; ensure the actual order path recomputes discount server-side from trusted line items (not shown here — verify).**

**LOW | src/api/promo-routes.js | `promoView` returns `usedCount` and `usageLimit` on the owner listing, and `previewPromoCode` result is returned to public callers — if `previewPromoCode` includes `usedCount`/`usageLimit`/`active` internals, that leaks promo configuration to unauthenticated users | Information disclosure of promo internals (remaining uses, caps). | Confirm `previewPromoCode` returns only `{ valid, discountMinor, reason }`-style fields; strip internal counters from the public response.**

**LOW | src/api/promo-routes.js | `DELETE /shops/:shopId/promo-codes/:id` hard-deletes; if `promo_codes` is referenced by past orders (FK) this either fails with an unhandled 23503 or cascades and destroys audit history | Unhandled FK error surfaces as 500; or loss of redemption history. | Soft-delete (`active=false` / `deleted_at`) or catch `23503` and return a clear `CONFLICT` error.**

**LOW | src/api/promo-routes.js | `PATCH /shops/:shopId/promo-codes/:id` only allows toggling `active`; cannot edit `validUntil`, `usageLimit`, `percent`, etc. | Functional gap, not security. Noted for completeness. | —**

**INFO | src/api/promo-routes.js | `validUntil` is accepted as `z.string().datetime()` and inserted directly; `expiryState(r.expiry_date)` in expiry-alerts receives a `Date` or string depending on pg driver config | Timezone/type handling inconsistency between `valid_until` (timestamptz?) and `expiry_date` (date). Could cause off-by-one-day expiry alerts. | Normalize to UTC and test with a fixed clock.**

## Missing tests (not shown in this chunk)
- No test that `promo-preview` does not leak loyalty balance for unknown phones / rate-limit behavior.
- No test for the `percent`+`fixedMinor` both-set case.
- No test for `PATCH variant meta` with explicit `null` vs. absent key (the `in` bug above).
- No test for duplicate barcode within shop (23505 path) and cross-shop barcode reuse (should be allowed — verify unique index is per-shop).
- No test for `expiry-alerts` boundary dates (`CURRENT_DATE`, `+7`, `+30`) and duplicate inventory rows.
- No test for `marketplace` search escaping (`%`, `_`, `\`) and pagination bounds.
- No test for `DELETE` promo referenced by an order (FK behavior).

## Chunk 3

# Security Audit — Chunk 3/5

---

**HIGH | src/services/promotions.js | `claimPromoCode` increments `used_count` before the order is committed; `reverseOrderPromotions` decrements it on cancel, but there is no idempotency guard on the decrement path and no check that the order actually used the promo (it only checks `o.promo_code` is non-null).** | A cancelled order that never actually consumed a promo slot (e.g., promo applied then order failed validation before commit, or double-cancel) can decrement `used_count` below the true usage, allowing the promo to be over-redeemed beyond `usage_limit`. Conversely, if `reverseOrderPromotions` runs twice (retry, admin re-cancel), `used_count` is decremented twice for one claim. | Make reversal idempotent: gate on a `promo_released_at`/`promo_claimed` flag on the order, or use a `promo_redemptions` table with unique `(order_id)` and delete-once semantics. Only decrement when a matching redemption row exists.

---

**HIGH | src/services/promotions.js | `reverseOrderPromotions` computes `net = redeemed - earned` and applies it to `customers.loyalty_points` with `GREATEST(..., 0)`, then zeroes both fields on the order — but it does not check whether the order was already reversed (no flag), and `writeLoyaltyLedger` uses `ON CONFLICT DO NOTHING` with no unique constraint shown that would actually dedupe a second reversal.** | Double-cancel / retry inflates customer points (net applied twice) or, if `earned > redeemed`, silently clamps at 0 and loses the ledger truth. Ledger `balance_after` can diverge from actual balance. | Add a `promotions_reversed_at` timestamp on `orders`; `SELECT ... FOR UPDATE` and bail if already set. Add a unique index on `loyalty_ledger (order_id, kind)` so `ON CONFLICT DO NOTHING` is meaningful, and assert `upd.rows.length > 0` before writing the ledger.

---

**HIGH | src/services/promotions.js | `awardLoyaltyOnComplete` guards idempotency with `if (rows[0].loyalty_points_earned > 0) return ...` — but a legitimate earn of 0 points (total < 100,000 minor) leaves the flag at 0, so a retry re-runs the whole path. More importantly, the guard is a read-then-write under `FOR UPDATE` on `orders`, but the `UPDATE customers ... loyalty_points + $3` is not conditional on the order flag, so two concurrent completions of the same order (different transactions, both seeing `loyalty_points_earned = 0` before either commits) can both award.** | Double-award of loyalty points on concurrent order-completion retries. | Use a single conditional `UPDATE orders SET loyalty_points_earned = $3 WHERE shop_id=$1 AND id=$2 AND loyalty_points_earned = 0 RETURNING id` as the gate; only credit customers if that returns a row. Rely on the unique earn index mentioned in the comment (verify it exists) rather than the flag read.

---

**MEDIUM | src/services/promotions.js | `redeemLoyaltyPoints` clamps `requestedPoints` to `maxPointsByCap` and balance, but the 20% cap is computed from `capBaseMinor` supplied by the caller — the function does not verify `capBaseMinor` equals the post-promo subtotal.** | A caller (or a bug in the checkout flow) passing an inflated `capBaseMinor` lets a customer redeem more than 20% of the actual subtotal, eroding margin and violating the documented policy. | Compute `capBaseMinor` inside the service from the order's post-promo subtotal (re-read the order row under lock), or assert the passed value against the order row.

---

**MEDIUM | src/services/promotions.js | `promoDiscountMinor` uses `promo.percent` and `promo.fixed_minor` without validating they are finite/non-negative; `Number(promo.fixed_minor)` on a null/undefined yields `NaN`, and `Math.min(NaN, ...)` propagates `NaN`, then `Math.max(0, Math.min(NaN, subtotal))` returns `NaN`.** | A malformed promo row (missing `fixed_minor` for a `fixed` kind, or `percent` null) produces `NaN` discount, which can flow into order totals and corrupt money math or bypass caps. | Validate `promo.kind` and required fields; coerce with `toSafeMinor` and reject non-finite values with `ServiceError('PROMO_INVALID')`.

---

**MEDIUM | src/services/promotions.js | `claimPromoCode` and `previewPromoCode` filter on `min_subtotal_minor <= $3` but do not check `max_subtotal_minor` (if the schema has one) or per-customer usage limits; also `lower(code) = lower($2)` prevents index use on `code` unless a functional index exists.** | Promos intended for a subtotal band or one-per-customer can be over-applied; performance degradation on large promo tables. | Add the missing predicates; add a unique/functional index on `(shop_id, lower(code))` and a `promo_redemptions(shop_id, promo_id, customer_id)` uniqueness if per-customer limits are intended.

---

**MEDIUM | src/services/promotions.js | `writeLoyaltyLedger` inserts `balance_after` from the caller but `ON CONFLICT DO NOTHING` with no shown unique constraint means duplicate ledger rows are silently allowed; `balance_after` is not derived from the DB.** | Ledger can contain duplicate or inconsistent entries; audit trail unreliable. | Add unique constraint `(shop_id, order_id, kind)` (or a `ledger_key`), and derive `balance_after` from the `RETURNING` of the balance update (already done in most callers — enforce it).

---

**MEDIUM | src/services/promotions.js | `expiryState` parses `expiryDate` with `String(expiryDate).slice(0,10)` and constructs `new Date(\`${iso}T00:00:00Z\`)`; if `expiryDate` is an invalid string, `exp` is `Invalid Date`, `days` is `NaN`, and all comparisons fall through to `{ state: 'ok', days: NaN }`.** | Expired/invalid expiry dates are reported as `ok`, so UI never warns and expired stock/promos may be treated as valid. | Guard `Number.isNaN(exp.getTime())` and return `{ state: 'invalid' }` or throw; validate ISO format.

---

**MEDIUM | src/auth/csrf.js | `isCsrfExemptPath` uses `path.startsWith('/public/')` — a path like `/public/../admin/orders` (if not normalized before this check) would be treated as exempt.** | If the router normalizes after this check, an attacker could reach a state-changing authenticated endpoint via a `/public/..` path and bypass CSRF. | Normalize the path (`path.posix.normalize`) before the prefix check, and match on the resolved route, not the raw URL. Also consider exact-match for `/public` routes rather than prefix.

---

**MEDIUM | src/auth/csrf.js | `assertOriginAllowed` returns silently when `Origin` header is absent. For state-changing cookie-auth requests, a missing `Origin` (e.g., older browsers, some same-site form posts, or attacker-controlled non-browser clients) skips the origin check entirely and relies solely on the CSRF token.** | Defense-in-depth lost; if the CSRF token is leaked or the synchronizer derivation is weak, a missing-Origin request bypasses the origin gate. Also, `Origin: null` (sandboxed iframes, `file://`) is not in `allowedOrigins` and will be rejected — good — but absence is allowed. | For state-changing authenticated requests, require `Origin` (or `Referer` fallback) to be present and allowlisted; treat missing Origin as forbidden for cookie-auth mutations.

---

**LOW | src/auth/csrf.js | `assertCsrf` calls `assertOriginAllowed` then `verifyCsrfToken`; the exempt auth endpoints (`/auth/login`, etc.) are documented to still get the Origin check, but `assertCsrf` is the only exported guard and it also requires a CSRF token — there is no exported "origin-only" guard for the exempt auth paths.** | If the router wires exempt paths to skip `assertCsrf` entirely, login-CSRF defense is lost; if it wires them to `assertCsrf`, they fail because no session/CSRF token exists yet. | Export `assertOriginOnly(req, allowedOrigins)` and document that exempt auth routes must call it; add a test asserting login with a foreign Origin is rejected.

---

**LOW | src/auth/csrf.js | `CSRF_EXEMPT_PATHS` is a `Set` matched by exact string; trailing slashes (`/auth/login/`) or query strings (`/auth/login?x=1`) will not match and fall through to the CSRF-required path.** | Inconsistent behavior: legitimate login with trailing slash gets 403; or if the router strips differently, an attacker could probe. Not a bypass, but a correctness/UX bug and a test gap. | Normalize path (strip query, trailing slash) before lookup; add tests for both forms.

---

**LOW | src/services/promotions.js | `redeemLoyaltyPoints` returns `balanceAfter` but `writeLoyaltyLedger` is not called inside this function — callers must remember to write the ledger. `reverseOrderPromotions` and `awardLoyaltyOnComplete` do write it. Inconsistent contract.** | A caller that forgets to write the ledger after redeem produces a points debit with no audit row; reconciliation breaks. | Either write the ledger inside `redeemLoyaltyPoints` (it already has `balanceAfter`) or return a ledger-write closure; enforce via test.

---

**LOW | src/services/promotions.js | `awardLoyaltyOnComplete` reads `total_minor::bigint` and passes through `toSafeMinor`, but `loyalty_points_earned` is compared with `> 0` — an order with `loyalty_points_earned` set to a negative value (corrupt data) would re-award.** | Corrupt flag causes re-award. | Compare `!== 0` or use a dedicated boolean `loyalty_awarded` column.

---

**LOW | src/services/promotions.js | `reverseOrderPromotions` decrements `promo_codes.used_count` by matching `lower(code) = lower(o.promo_code)` but does not verify the promo still exists or that the order's promo was actually claimed (no `promo_claimed` flag).** | If the promo row was deleted/renamed, the decrement silently no-ops; if the order's `promo_code` was set without a claim (e.g., manual edit), `used_count` is decremented for a promo that was never incremented. | Track claim via a `promo_redemptions` row keyed by `order_id`; reverse only that row.

---

## Missing tests (code shows no test files in this chunk)

- **Concurrency:** two parallel `claimPromoCode` at `usage_limit - 1` → exactly one succeeds.
- **Concurrency:** two parallel `awardLoyaltyOnComplete` on same order → points credited once.
- **Idempotency:** `reverseOrderPromotions` called twice → `used_count` and customer points unchanged on second call.
- **Cap:** `redeemLoyaltyPoints` with `requestedPoints` above 20% cap and above balance → clamped correctly; `capBaseMinor` mismatch rejected.
- **NaN/malformed promo:** `promoDiscountMinor` with missing `fixed_minor` / null `percent` → throws, not `NaN`.
- **`expiryState`:** invalid date string → not `ok`; boundary days 0, 7, 8, 30, 31.
- **CSRF:** state-changing request with valid token but foreign `Origin` → 403; missing `Origin` on cookie-auth mutation → 403 (per fix); `/public/../admin` path → not exempt; exempt auth path with foreign Origin → 403.
- **Ledger:** every points mutation produces exactly one ledger row with correct `balance_after`; duplicate insert is rejected by unique constraint.
- **Tenant isolation:** `claimPromoCode`/`redeemLoyaltyPoints`/`awardLoyaltyOnComplete` with `shopId` of tenant A and `customerId`/`orderId` of tenant B → no rows affected / `NOT_FOUND` (relies on RLS + explicit `shop_id=$1` predicates — verify RLS policies exist for `promo_codes`, `customers`, `orders`, `loyalty_ledger`).

## Chunk 4

# Security Audit — Chunk 4/5 (session.js, rate-limit.js)

---

**MEDIUM | src/auth/session.js | `resolveSession` returns suspended/deleted users with `status` and callers "can 403" — but the function itself does not reject them, and `revokeSessionByRawToken`/`revokeUserSessions` do not check `u.status` | A suspended user's existing session remains valid until each caller remembers to check `user.status`; any route that forgets (or any future route) authenticates a suspended account. Also, `resolveSession` does not revoke the session row when the user is suspended/deleted, so the row lingers and is re-resolved on every request | Fix: either (a) reject in `resolveSession` when `u.status !== 'active'` (and revoke the row), or (b) make the returned object carry an explicit `authenticated: false` flag and require callers to opt in. Add a test asserting suspended users cannot reach any authenticated route. |

---

**MEDIUM | src/auth/session.js | `verifyCsrfToken` derives the expected token from the raw cookie and compares against `session.csrfTokenHash` — but the hash check is redundant with the HMAC check and, more importantly, the function does not bind the CSRF token to the HTTP method or a per-request nonce | A leaked CSRF token (e.g., via XSS or a logged URL) is valid for the entire session lifetime (up to 30 days) and for every state-changing endpoint. There is no rotation on privilege change (login, password change, email change) | Fix: rotate the CSRF token (and ideally the session) on privilege transitions; consider binding the token to a short-lived window or requiring re-derivation after sensitive actions. Document that CSRF tokens are session-scoped. |

---

**MEDIUM | src/auth/session.js | `cookieAttributes` defaults `sameSite` to `'None'` in production and `secure` to `true`, but `serializeSessionCookie`/`serializeClearedSessionCookie` accept `config` from callers — if any caller passes `{ nodeEnv: 'production', sameSite: 'Lax' }` or `{ secure: false }`, the cookie silently downgrades | A misconfigured caller can produce a session cookie without `Secure` or with `SameSite=Lax` in a cross-site production deployment, breaking CSRF protections or leaking the cookie over HTTP | Fix: in production, ignore caller overrides for `secure`/`sameSite` (or throw). Add a unit test asserting production always emits `Secure; SameSite=None`. |

---

**MEDIUM | src/auth/session.js | `parseSessionCookie` returns the first matching cookie value without validating base64url charset or length; `resolveSession` only checks `length > 200` | A crafted cookie with control characters or non-base64url bytes is hashed and looked up — harmless for lookup, but the raw value is later used as an HMAC key in `deriveCsrfToken`. If any code path logs or reflects the raw token, log injection / header injection is possible | Fix: validate `^[A-Za-z0-9_-]{43}$` (32 bytes base64url) in `parseSessionCookie` and reject otherwise. Add a test for malformed cookies. |

---

**LOW | src/auth/session.js | `resolveSession` performs an `UPDATE user_sessions SET last_seen_at` on every request older than 1 hour, but does not use `RETURNING` or a conditional `WHERE last_seen_at < $2` — concurrent requests can race and both update | Minor write amplification; not a security issue, but under load the hourly touch becomes a hot row. Also, the idle-expiry check uses the pre-update `last_seen_at`, so a request arriving exactly at the 7-day boundary may be rejected even though a concurrent request just touched it | Fix: use `UPDATE ... WHERE id = $1 AND last_seen_at < $2` and treat the row as valid if either the read or the conditional update succeeded. |

---

**LOW | src/auth/session.js | `revokeUserSessions` uses `$3::uuid IS NULL OR id <> $3::uuid` — if `exceptSessionId` is passed as a non-UUID string, Postgres throws a cast error; if passed as `undefined`, the parameter is `NULL` and all sessions are revoked (correct), but there is no validation | A caller passing a malformed `exceptSessionId` (e.g., from a header) causes a 500; a caller passing `''` (empty string) causes a cast error rather than "revoke all" | Fix: normalize `exceptSessionId` to `null` when falsy and validate UUID format before query. Add tests for `null`, `undefined`, `''`, and malformed values. |

---

**LOW | src/auth/session.js | `createSession` truncates `userAgent` to 255 chars but does not strip control characters or newlines | If `user_agent` is ever rendered in an admin UI without escaping, stored XSS is possible; also log injection if logged | Fix: strip `[\x00-\x1f\x7f]` before storing. Add a test with a UA containing `\r\n`. |

---

**MEDIUM | src/services/rate-limit.js | `assertPublicRateLimit` uses `req.ip` — behind a reverse proxy, `req.ip` is the proxy's IP unless `trust proxy` is configured; if `trust proxy` is set to `true` (not a specific hop count), `X-Forwarded-For` is attacker-controlled and the limiter is trivially bypassed by rotating the header | Rate limiting is ineffective against an attacker who can spoof `X-Forwarded-For`; all clients behind the proxy share one bucket if `trust proxy` is off | Fix: document required `trust proxy` configuration (specific hop count, not `true`); add a startup assertion or config check. Add a test that verifies `X-Forwarded-For` is ignored when `trust proxy` is false. |

---

**MEDIUM | src/services/rate-limit.js | `checkPostgres` runs `DELETE FROM rate_limit_buckets WHERE expires_at <= $1 LIMIT 100` on **every** hit, inside the same transaction as the upsert, under `isPlatformAdmin: true` | Every public request performs a platform-admin-context DELETE — this is a cross-tenant write path executed on unauthenticated traffic. A flood of requests amplifies DB write load and, if the RLS policy on `rate_limit_buckets` is ever misconfigured, could delete rows belonging to other scopes. Also, `LIMIT 100` without `ORDER BY` is non-deterministic | Fix: move cleanup to a periodic job (cron/pg_cron) or run it probabilistically (e.g., 1% of requests). At minimum, add `ORDER BY expires_at` and scope the delete to the current `bucket_key` prefix. Add a test asserting cleanup does not delete non-expired rows. |

---

**MEDIUM | src/services/rate-limit.js | The in-memory fallback (`checkInMemory`) is used whenever `rate_limit_buckets` is missing (`42P01`), and the fallback is **per-process** — in a multi-instance deployment, each instance has its own counter, so the effective limit is `limit × instance_count` | An attacker can bypass rate limits by hitting different instances (or by causing the table to be missing via a migration failure). The code warns once but continues serving | Fix: in production (`NODE_ENV=production`), fail closed (throw 503) if the table is missing rather than falling back. Add a test asserting production does not use the in-memory fallback. |

---

**LOW | src/services/rate-limit.js | `checkInMemory` eviction loop iterates the entire `fallbackBuckets` map when `size > MAX_FALLBACK_BUCKETS` (10,000) — O(n) on every request once the cap is exceeded, and it only evicts buckets with zero fresh hits; if all buckets are fresh, the map grows unbounded | Memory exhaustion under sustained attack from many IPs; also a CPU DoS vector | Fix: use an LRU (e.g., `Map` insertion order with `delete`+`set` on access) and evict oldest entries regardless of freshness. Add a test that inserts > MAX buckets and asserts bounded size. |

---

**LOW | src/services/rate-limit.js | `checkPostgres` hashes `scope:identifier` with SHA-256 but does not include a server-side secret (pepper) — IPs are hashed, but the hash is deterministic and reversible by brute force over the IPv4 space (~4 billion) | An attacker with read access to `rate_limit_buckets` can recover client IPs by hashing candidate IPs | Fix: HMAC with a server-side secret (`HMAC-SHA256(secret, scope:identifier)`) instead of plain SHA-256. Add a test asserting the bucket key changes when the secret changes. |

---

**LOW | src/services/rate-limit.js | `resetPublicRateLimits(pool)` deletes **all** rows from `rate_limit_buckets` when a pool is passed — the docstring says "test fixtures only, never production" but there is no guard | If accidentally called in production (e.g., via a debug route or a misconfigured test), all rate-limit state is wiped, allowing an immediate bypass | Fix: guard with `if (process.env.NODE_ENV === 'production') throw new Error(...)`. Add a test asserting the guard. |

---

**LOW | src/services/rate-limit.js | `checkPublicRateLimit` throws `ServiceError('RATE_LIMITED', ...)` but does not set a `Retry-After` header or return the window reset time | Clients cannot back off intelligently; also, the error message is generic and does not distinguish scopes | Fix: include `retryAfterSeconds` in the error payload and set `Retry-After` in the route handler. Add a test asserting the header is present. |

---

**LOW | src/services/rate-limit.js | `PUBLIC_RATE_LIMIT_POLICIES` is `Object.freeze`d but the values are plain objects — `Object.freeze` is shallow, so `PUBLIC_RATE_LIMIT_POLICIES.publicOrders.limit = 9999` succeeds at runtime | A bug or malicious import could mutate the policy | Fix: deep-freeze (`Object.freeze` each policy object) or use `Object.freeze` on each entry. Add a test asserting mutation throws in strict mode. |

---

**LOW | src/services/rate-limit.js | `checkPostgres` uses `now()` (DB clock) for `updated_at` but `now.toISOString()` (app clock) for `window_start`/`expires_at` — clock skew between app and DB can cause buckets to be created with `expires_at` in the past or future | Under clock skew, buckets may be immediately eligible for cleanup or persist longer than intended | Fix: use a single clock source (pass `now()` from DB or use app time consistently). Add a test with a mocked clock. |

---

**INFO | src/auth/session.js | `constantTimeEqual` returns `false` when `ba.length === 0` — this means an empty presented CSRF token is rejected, which is correct, but the length check `ba.length !== bb.length` short-circuits before `timingSafeEqual`, leaking length via timing | Length of the CSRF token is not secret (it's fixed-length base64url), so this is not exploitable, but it is a deviation from constant-time comparison best practice | Fix: pad both buffers to a fixed length before `timingSafeEqual`, or document that length is not secret. |

---

**INFO | src/auth/session.js | `deriveCsrfToken` uses the raw session token as the HMAC key — if the raw token is ever logged (e.g., in an error handler that dumps `req.cookies`), the CSRF token is derivable | Defense-in-depth concern; the raw token is already the session secret, so its leakage is catastrophic regardless | Fix: ensure no logging middleware dumps cookies; add a test that asserts `req.cookies` is not logged. |

---

**INFO | src/services/rate-limit.js | The module comment says "if A adds publicOrders/publicAssistant to RATE_LIMIT_POLICIES, replace checkPublicRateLimit's body with a checkRateLimit call" — this is a manual integration point with no test enforcing it | Drift risk: the two limiters can diverge in behavior (e.g., different window semantics) | Fix: add a test that asserts `PUBLIC_RATE_LIMIT_POLICIES` scopes are a subset of `RATE_LIMIT_POLICIES` once integrated, or a TODO lint rule. |

---

## Missing tests (summary)

- Suspended/deleted user cannot authenticate via `resolveSession`.
- Production cookie attributes cannot be downgraded by caller config.
- Malformed session cookie rejected by `parseSessionCookie`.
- `revokeUserSessions` with `null`/`undefined`/`''`/malformed `exceptSessionId`.
- `userAgent` control-character stripping.
- `trust proxy` configuration: `X-Forwarded-For` ignored when not trusted.
- Rate-limit cleanup does not delete non-expired rows.
- Production fails closed when `rate_limit_buckets` is missing.
- In-memory fallback bounded size under > MAX buckets.
- Bucket key changes when pepper secret changes.
- `resetPublicRateLimits` throws in production.
- `Retry-After` header present on `RATE_LIMITED`.
- `PUBLIC_RATE_LIMIT_POLICIES` deep-frozen.
- Clock-skew behavior for `window_start`/`expires_at`.
- CSRF token rotation on privilege change (if implemented).

## Chunk 5

# Security Audit — GLOVERA chunk 5/5

---

**HIGH | migrations/0022_competitor_features.sql | `promo_codes` has no `CHECK` tying `percent`/`fixed_minor` to `kind` at the row level beyond the XOR constraint, but `usage_limit`/`used_count` race is unguarded at DB level (only `used_count <= usage_limit` CHECK). Combined with `claimPromoCode` (not shown) this permits oversell under concurrency unless the claim uses `UPDATE ... WHERE used_count < usage_limit RETURNING`. | Promo codes can be redeemed beyond `usage_limit` if claim logic is read-then-write. | Enforce atomic claim: `UPDATE promo_codes SET used_count = used_count + 1 WHERE shop_id=$1 AND lower(code)=lower($2) AND active AND (usage_limit IS NULL OR used_count < usage_limit) AND (valid_from IS NULL OR valid_from <= now()) AND (valid_until IS NULL OR valid_until > now()) RETURNING *`. Add test for concurrent claims.**

**HIGH | src/services/storefront.js:561-680 | Loyalty `redeem` ledger row is written *after* the order INSERT, but `loyalty_points_redeemed` is stored on the order in the same INSERT. If the process crashes between order INSERT and `writeLoyaltyLedger`, the order records points redeemed but no ledger entry exists — customer balance is not debited. Conversely the unique index `loyalty_ledger_redeem_once` only protects against double-write, not missing-write. | Points can be redeemed without debit (free discount) on partial failure; reconciliation drift. | Write the ledger row inside the same transaction *before* or atomically with the order, or add a reconciliation job + assert ledger row exists for every order with `loyalty_points_redeemed > 0`. Add test simulating failure between INSERT and ledger write.**

**HIGH | src/services/storefront.js:561-680 | `loyalty_points_earned` column exists on `orders` but is never populated in this INSERT (only `loyalty_points_redeemed` is passed). No `earn` ledger write occurs here either. | Earned points are silently lost; `loyalty_points_earned` always 0; customers never accrue loyalty. | Either compute and persist `loyalty_points_earned` + write `earn` ledger row in this transaction, or document that earning happens post-fulfilment and ensure that path exists. Add test asserting earn ledger row created on order completion.**

**HIGH | src/services/storefront.js:561-680 | Customer find-or-create uses `status = 'active'` filter. If a customer was soft-deleted/blocked (`status != 'active'`), a new customer row is created for the same phone. The advisory lock key is `shopId:customerPhone` — fine — but the `customers` table has no unique constraint on `(shop_id, phone)` shown, so duplicate active rows are possible if status flips. Also a blocked customer can re-register with the same phone and bypass any block. | Blocked/fraudulent customers bypass block by re-ordering; duplicate customer records fragment loyalty balances. | Add partial unique index `UNIQUE (shop_id, phone) WHERE status='active'`; explicitly reject orders from blocked phones rather than silently creating a new customer. Add test for blocked-phone re-order.**

**MEDIUM | src/services/storefront.js:561-680 | `discountMinor = Math.min(subtotal, promoDiscount + loyalty.discountMinor)` — the `Math.min` clamp means if promo+loyalty exceed subtotal, the excess is silently dropped, but `loyalty.points` (the points debited) is still the full requested amount. Customer loses points for discount they never received. | Customer over-charged in loyalty points; `loyalty_points_redeemed` on order exceeds actual discount applied. | Cap `requestedPoints` before calling `redeemLoyaltyPoints` based on `capBaseMinor`, or recompute `loyalty.points` after clamping and only debit the effective amount. Add test where promo + loyalty > subtotal.**

**MEDIUM | src/services/storefront.js:561-680 | `redeemLoyaltyPoints` is called with `capBaseMinor: subtotal - promoDiscount`, but the final `discountMinor` clamps at `subtotal` (not `subtotal - promoDiscount`). If `promoDiscount > subtotal` (possible if `claimPromoCode` doesn't clamp), `capBaseMinor` is negative — behavior of `redeemLoyaltyPoints` with negative cap is undefined in shown code. | Negative cap could allow negative points redemption or throw; discount math inconsistent. | Clamp `promoDiscount = Math.min(promoDiscount, subtotal)` before computing `capBaseMinor`; assert `capBaseMinor >= 0`. Add test with fixed promo > subtotal.**

**MEDIUM | src/services/storefront.js:561-680 | Order number retry loop catches `err.code !== '23505'` — but `23505` is *any* unique violation, not just order_number. A unique violation on `loyalty_ledger_redeem_once` or `promo_codes` or `order_items` would be misclassified as an order-number collision and retried 5 times, then rethrown with a misleading path. Worse: the savepoint only wraps the order INSERT, so a `23505` from a later statement isn't in this loop — but if the order INSERT itself trips a different unique constraint (e.g. a future `(shop_id, customer_id, idempotency_key)`), it retries pointlessly. | Masked errors, wasted retries, confusing diagnostics. | Check `err.constraint === 'orders_shop_id_order_number_key'` (or the actual constraint name) instead of bare `23505`. Add test for non-order-number unique violation.**

**MEDIUM | src/services/storefront.js:561-680 | `promo_code` stored on order is `claimed.promo.code` (the DB-stored code), but `claimPromoCode` was called with `body.promoCode` (user input). If `claimPromoCode` does case-insensitive lookup (`lower(code)` per the unique index), the stored value is canonical — good — but `used_count` increment location is not shown. If `claimPromoCode` increments `used_count` and the order INSERT later fails and rolls back, the increment rolls back too (same tx) — OK. But if `claimPromoCode` runs in a *separate* connection/tx, `used_count` leaks. | Cannot verify from shown code; flag for review. | Confirm `claimPromoCode` uses the same `client` (it does — passed `client`) and increments within the tx. Add test: failed order INSERT does not consume promo usage.**

**MEDIUM | migrations/0022_competitor_features.sql | `loyalty_ledger.balance_after` is nullable and not constrained to match running balance. No trigger/constraint ensures `balance_after` equals `customers.loyalty_points` after the ledger write. | Ledger and customer balance can drift; audit trail unreliable. | Either make `balance_after` NOT NULL and enforce via trigger, or drop it and compute from ledger. Add test asserting `customers.loyalty_points == last ledger balance_after`.**

**MEDIUM | migrations/0022_competitor_features.sql | `loyalty_ledger` has no `CHECK` that `delta` sign matches `kind` (e.g. `earn` should be `delta > 0`, `redeem` should be `delta < 0`). A buggy caller could write `kind='redeem', delta=+100`. | Ledger integrity relies entirely on app code; a single bug inflates balances. | Add `CHECK ((kind IN ('earn','adjust') AND delta <> 0) OR (kind='redeem' AND delta < 0) OR (kind='refund' AND delta > 0))` (adjust may be either sign — document). Add test.**

**MEDIUM | migrations/0022_competitor_features.sql | `promo_codes.percent` CHECK is `BETWEEN 1 AND 100` but the XOR constraint allows `kind='percent'` with `percent=100` — a 100% discount. Combined with `max_discount_minor` being nullable, a 100% promo with no cap gives free orders. | Business-logic risk; possibly intended but worth explicit cap. | Consider `percent BETWEEN 1 AND 99` or require `max_discount_minor` when `percent = 100`. Confirm with product.**

**LOW | migrations/0022_competitor_features.sql | `promo_codes` has `updated_at` but no trigger to maintain it; app must set it. Not shown whether app does. | Stale `updated_at`. | Add `BEFORE UPDATE` trigger or set in app. Add test.**

**LOW | migrations/0022_competitor_features.sql | `loyalty_ledger` unique indexes `loyalty_ledger_earn_once` and `loyalty_ledger_redeem_once` are on `(order_id)` alone, not `(shop_id, order_id)`. Since `order_id` is a UUID PK of `orders`, globally unique — fine. But `order_id` is nullable and the partial index excludes NULLs — correct. No issue, but note: `adjust` and `refund` kinds have no uniqueness, so multiple adjusts per order are allowed (likely intended). | None. | Document intent.**

**LOW | migrations/0022_competitor_features.sql | `promo_codes` RLS policy uses `current_setting('app.is_platform_admin', true) = 'true'` — if the setting is unset, `current_setting(..., true)` returns NULL, and `NULL = 'true'` is NULL (falsy) — safe. But if any role can `SET app.is_platform_admin = 'true'` (e.g. via `SET LOCAL` in a query), RLS is bypassed. This depends on role grants not shown. | Potential RLS bypass if app role can set the GUC. | Ensure `cosmatic_app` cannot `SET app.is_platform_admin` (it can — GUCs are settable by any role unless restricted). Mitigate by using a SECURITY DEFINER function or checking `current_user`/role membership instead of a settable GUC. Add test: app role setting `app.is_platform_admin='true'` cannot read other tenants.**

**LOW | migrations/0022_competitor_features.sql | `REVOKE ALL ON promo_codes FROM PUBLIC` and grants to `cosmatic_app` — but `cosmatic_app` gets `DELETE` on `promo_codes` and `loyalty_ledger`. Deleting ledger rows destroys audit trail. | Audit trail can be erased by app bugs/compromise. | Revoke `DELETE` on `loyalty_ledger` from `cosmatic_app`; use `adjust` entries instead. Add test.**

**LOW | src/services/storefront.js:561-680 | `customerName` and `customerPhone` are inserted into `customers` on first order without validation shown in this chunk (may be validated earlier). `customerPhone` is used in the advisory lock key — if phone format varies (spaces, +country), the same human gets different lock keys and duplicate customers. | Duplicate customers under concurrent first orders with differently-formatted phones. | Normalize phone (E.164) before lock and lookup. Add test with `+1 555...` vs `+1555...`.**

**LOW | src/services/storefront.js:561-680 | `reservedUntil.toISOString()` passed as `$6` to a `timestamptz` column — fine. But `confirmed_at` uses `CASE WHEN $4 = 'confirmed' THEN now() ELSE NULL END` where `$4` is `fulfillmentStatus`. If `fulfillmentStatus` is `'confirmed'` but `paymentStatus` is unpaid, `confirmed_at` is set — possibly intended, but worth confirming. | Semantics of `confirmed_at` ambiguous. | Document; add test.**

**LOW | src/services/storefront.js:561-680 | `order_items.discount_minor` is hardcoded `0` per line, while order-level `discount_minor` is set. Line-level discount is never allocated. | Reporting/refund math per line is wrong (line totals don't sum to order total after discount). | Allocate order discount across lines proportionally, or document that line `discount_minor` is always 0 and order-level is authoritative. Add test asserting `sum(line_total) - order.discount == order.total`.**

**LOW | src/services/storefront.js:561-680 | `slipInline` and `slipStorageKey` are both passed; `payment_slip_url` gets `slipInline` and `payment_slip_storage_key` gets `slipStorageKey`. If both are set, storage duplication. Not a security issue per se, but `payment_slip_url` may contain a data URL — check size limits. | Potential large row / PII in URL column. | Enforce one-of; validate size. Add test.**

**LOW | src/services/storefront.js:561-680 | No idempotency key on order creation. A client retry (network timeout) creates a duplicate order, double-debits loyalty, double-consumes promo. | Duplicate orders, double loyalty debit. | Add `idempotency_key` column + unique index `(shop_id, idempotency_key)`; return existing order on replay. Add test.**

**LOW | migrations/0022_competitor_features.sql | `promo_codes.valid_from`/`valid_until` have no CHECK that `valid_until > valid_from`. | Nonsensical windows allowed; claim logic must handle. | Add `CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until > valid_from)`. Add test.**

**LOW | migrations/0022_competitor_features.sql | `shop_product_variants_barcode_unique` is `(shop_id, barcode)` — barcodes are typically global (EAN/UPC). Scoping per shop allows the same barcode in multiple shops (fine for multi-tenant) but prevents cross-shop barcode lookup. Not a vuln; note for product. | None. | Confirm intent.**

**LOW | migrations/0022_competitor_features.sql | `customers_loyalty_points_check` and `orders_loyalty_points_check` are added via `DO` block checking `pg_constraint WHERE conname=...` — `conname` is not schema-qualified and not filtered by table, so a constraint with the same name on another table would skip creation. | Constraint silently not created if name collides. | Filter by `conrelid = 'customers'::regclass`. Add migration test.**

**LOW | migrations/0022_competitor_features.sql | `loyalty_ledger` FK `(shop_id, order_id) REFERENCES orders(shop_id, id) ON DELETE SET NULL` — but `shop_id` is `NOT NULL`, so `ON DELETE SET NULL` would try to set `shop_id` NULL and fail (or only `order_id` is set null? Postgres sets all FK columns to NULL). This will error on order delete. | Order deletion fails or ledger orphaned. | Use `ON DELETE SET NULL (order_id)` (PG 15+) or `ON DELETE CASCADE` / keep order. Add test deleting an order with ledger rows.**

**LOW | migrations/0022_competitor_features.sql | `loyalty_ledger` FK `(shop_id, customer_id) REFERENCES customers(shop_id, id) ON DELETE CASCADE` — deleting a customer wipes their ledger (audit trail). | Audit loss. | Consider `ON DELETE RESTRICT` or soft-delete customers. Add test.**

**LOW | src/services/storefront.js:561-680 | `existing` query orders by `created_at` and takes first — if duplicates exist (see above), picks oldest. No `FOR UPDATE` on the customer row; the advisory lock serializes creation but not concurrent loyalty redemption on the same customer from different orders (different phones? no — same phone serialized). Different customers can't collide. OK, but note: advisory lock is per-phone, so two orders for the same customer from different phones (if customer has multiple phones) would not serialize loyalty redemption. | Loyalty balance race if customer has multiple phones. | Lock on `customerId` after lookup, not just phone. Add test.**

**LOW | src/services/storefront.js:561-680 | `generateOrderNumber()` collision retry uses savepoint but the `order_items` and `loyalty_ledger` inserts happen *after* the loop — if the order INSERT succeeds but a later `order_items` INSERT fails (e.g. FK violation), the whole tx rolls back (good), but the retry loop already released the savepoint. Fine. However, if `order_items` fails with `23505` (unlikely, no unique shown), it's not retried. | None material. | Note.**

**LOW | migrations/0022_competitor_features.sql | No index on `loyalty_ledger(order_id)` for the unique partial indexes — the partial unique indexes serve as indexes. OK. No index on `promo_codes(shop_id, lower(code))` beyond the unique — OK.**

**LOW | migrations/0022_competitor_features.sql | `promo_codes` and `loyalty_ledger` RLS policies are identical to other tables — consistent. But `FORCE ROW LEVEL SECURITY` means even table owner is subject; `cosmatic_migrator` has `ALL` grants but RLS still applies unless it's superuser or has `BYPASSRLS`. Migrations that need to backfill may fail. | Migration/backfill friction. | Ensure migrator role has `BYPASSRLS` or set `app.is_platform_admin` during migrations. Add migration test.**

---

## Missing tests (summary)
- Concurrent promo claim at `usage_limit` boundary.
- Concurrent first-order customer creation (same phone, different formatting).
- Loyalty redeem + order INSERT partial failure (ledger missing).
- Promo + loyalty exceeding subtotal (points over-debit).
- Order number collision retry with non-order-number `23505`.
- Blocked customer re-order.
- RLS: app role setting `app.is_platform_admin='true'` cannot cross tenants.
- `loyalty_ledger` FK `ON DELETE SET NULL` on order delete.
- Idempotent order creation (duplicate submit).
- `balance_after` matches `customers.loyalty_points` after each ledger write.
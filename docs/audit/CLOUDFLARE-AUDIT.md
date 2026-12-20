# COSMATIC Cloudflare R2 Audit (Part 1, read-only)

Date: 2026-12-20. No Cloudflare API credentials used; evidence = public HTTP checks, Render env-var **names**, and code review.

## Verified

- Public image bucket domain `https://pub-1ee6cd80e05f48c997427ec1861a8f66.r2.dev/` is reachable: root `GET /` returns Cloudflare 404 page (expected — no index object; proves the public r2.dev endpoint is live). 0.91s.
- Render `cosmatic-api` env names include the full R2 set: `R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_BASE_URL, R2_SLIP_BUCKET`. **`R2_SLIP_BUCKET` is now set in prod** — this supersedes the P0 doc blocker "create PRIVATE slip bucket + set env" at the env level (see unverified below).
- DB: `shop_product_images` has 9 rows (image upload has been used in prod), `product_images` 0. Orders: 2, with 0 slip URLs and 0 slip storage keys — **no transfer-slip order has exercised the new private-slip path in prod yet.**

## Code storage adapter review (local, HEAD 77267b5 shape)

- `src/storage/product-images.js` (366 lines): server-side upload (no browser presigned PUT), magic-byte/size (5 MB)/dimension (12000px) validation, max 8/product, AWS SigV4 via `node:crypto` only (no SDK dependency), stores public URL = `R2_PUBLIC_BASE_URL/<key>`. `presignR2GetUrl` (default 300s) is the single presign implementation, reused by slips.
- `src/storage/slip-storage.js` (292 lines): slips PUT to `private/payment-slips/{shopId}/{uuid}.{ext}` in `R2_SLIP_BUCKET || R2_BUCKET`; no public URL built; owner read = 5-min presigned GET via member-authed order detail (raw key not exposed, `src/api/routes.js`); inline base64 fallback only when R2 unconfigured; validation (mime/signature/2 MB) pre-upload. This matches the P0 remediation report.
- **Residual risk (by design, documented in code + `.env.example`):** if `R2_SLIP_BUCKET` points at the same public bucket as images, the `private/` prefix is still publicly fetchable by anyone who learns a key. Code cannot detect bucket publicness.

## Unverified / blocked

- **Whether `R2_SLIP_BUCKET` is a separate, private bucket** (no public r2.dev/custom domain): cannot verify without Cloudflare API/dashboard access or the env value (values intentionally not read). This is the single most important R2 follow-up: owner to confirm in Cloudflare dashboard that the slip bucket has public access disabled and differs from the image bucket.
- Bucket settings generally: CORS, lifecycle rules, versioning, token scope (account-wide vs bucket-scoped R2 token), usage vs free tier — unverified.
- Live slip upload → presigned read → cross-tenant denial in prod: unverified (0 slip orders; local mocked tests only per P0 report).
- Image object actually served from r2.dev for the 9 DB rows: not fetched (URLs not extracted from DB in this audit).
- No Cloudflare DNS/WAF/Workers in front of Render (onrender.com domains used directly) — assumed from URLs, not verified in a Cloudflare account.

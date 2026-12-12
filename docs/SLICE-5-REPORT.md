# COSMATIC Slice 5 Report — Frontend

Date: 2026-12-12 · Authorized by Bernard (local only)
Status: DONE locally. Not pushed, not deployed, no Firebase/Neon/
Cloudflare account created. Backend code untouched.

## Stack (OD-10)

- React 19 + Vite 6 + Tailwind CSS 4 (`@tailwindcss/vite`),
  JavaScript ESM only, react-router-dom 7 (real routing, deep links
  to `/shops/:shopId/orders/:orderId`).
- Mobile-first: bottom nav on phone, top nav on desktop.
  Burmese-first labels, English where natural.
- `frontend/` is its own npm package (own `package.json`/lockfile).

## Auth modes (fail closed, never fake success)

1. **firebase** — `VITE_FIREBASE_API_KEY` + `VITE_FIREBASE_PROJECT_ID`
   set: Firebase client SDK email/password sign-in, ID token sent as
   `Authorization: Bearer …`, 401 returns to login.
2. **dev** — only `VITE_DEV_AUTH_TOKEN` set: that token is sent as
   Bearer; login page labels it dev-only. For a local backend running
   a fake verifier (Slice 4 test pattern). Never for production.
3. **none** — neither set: login page shows an "auth not configured"
   state with setup instructions; no way in.

Config template: `frontend/.env.example`
(`VITE_API_BASE_URL`, `VITE_FIREBASE_*`, `VITE_DEV_AUTH_TOKEN`).

## Pages

| Page | Route |
|---|---|
| Login | `/login` |
| My Shops + Create Shop (name, slug auto, currency MMK default) | `/shops` |
| Dashboard (shop, subscription, product/low-stock summary) | `/shops/:shopId` |
| Products (list, set price, add from central catalog, custom create) | `…/products` |
| Inventory (quantities, movement in/out/adjust) | `…/inventory` |
| Customers (list + create) | `…/customers` |
| Orders (create draft; list placeholder — see below) | `…/orders` |
| Order detail (confirm/complete/cancel, payment, refund) | `…/orders/:orderId` |
| Finance (categories + transactions, totals) | `…/finance` |
| Subscription (plan, status, limit usage bars) | `…/subscription` |

Money inputs are major units (e.g. `15000`) converted to integer
minor units per currency exponent (MMK 2, JPY 0); display like
`15,000 MMK`. Idempotency-Key generated for order-create and
payment-allocate. Loading / empty / error-with-retry states on every
page. When subscription `readOnly` is true, a banner shows and all
mutation buttons/inputs are disabled (backend also enforces 403).
Refund form is OWNER-only in UI (managers see an explanation);
backend enforces it too.

## API coverage (Slice 4 routes → frontend)

| Backend route | Used by |
|---|---|
| POST/GET `/shops`, GET `/shops/:id` | Shops, layout, dashboard |
| GET `/products` (central) | Products → add from catalog |
| GET `/categories`, `/brands` | not used yet (no filter UI) |
| POST/GET `/shops/:id/products` | Products, Inventory, Orders, Dashboard |
| PUT `…/variants/:id/price` | Products |
| POST `…/variants/:id/movements` | Inventory |
| GET `…/variants/:id/quantity` | not called (quantity comes with products list) |
| POST/GET `…/customers` | Customers, Orders |
| POST `…/orders` (+Idempotency-Key) | Orders |
| POST `…/orders/:id/confirm|complete|cancel` | Order detail |
| GET `…/orders/:id` | Order detail |
| POST `…/payments`, POST `…/payments/:id/allocate` (+key) | Order detail (one form, two calls) |
| POST `…/orders/:id/refunds` | Order detail (OWNER) |
| POST/GET `…/finance/categories|transactions` | Finance |
| GET `…/subscription` | Layout banner, Dashboard, Subscription |
| POST `/platform/*` | not used (no platform-admin UI in this slice) |

## Missing-route placeholders (backend not modified)

- **Order list**: no `GET /shops/:id/orders` in Slice 4 → Orders page
  shows a clear placeholder + Order-ID lookup; creating an order
  navigates straight to its detail page.
- **Subscription billing/plan change**: no API routes → Subscription
  page is read-only display with plan prices noted (Trial 14 days
  free, Basic 15,000 MMK/mo, Pro 30,000 MMK/mo).
- **Member management, product/customer edit/archive**: no routes →
  no UI.

## Verification (actual runs, 2026-12-12)

```
frontend: npm install   → added 203 packages
frontend: npm test      → 1 file, 7/7 passed
  (money minor<->major incl. JPY exponent 0, invalid input,
   API error-envelope -> Burmese message mapping)
frontend: npm run build → ✓ built in 2.61s
  dist/index.html 0.46 kB, CSS 13.87 kB, JS 304.51 kB (gzip 93.66 kB)
backend:  npm test      → 6 files, 96/96 passed (unchanged)
```

`node_modules/` and `dist/` are gitignored (root + `frontend/.gitignore`).

## Limitations (honest)

- **No real Firebase login has been tested** — no Firebase project
  exists. The Firebase path is code-complete only; dev-token mode is
  the only locally exercisable path, and it needs a backend that
  accepts that token (the production verifier fails closed without
  Firebase credentials, by design).
- **Backend has no CORS configuration** (Slice 4 limitation): the
  Vite dev server (localhost:5173) calling the API (localhost:3000)
  will be blocked by the browser until CORS is added to the backend
  or a Vite proxy is configured. Flagged for the next backend slice;
  not silently worked around here.
- No deploy (Cloudflare Pages per OD-11 needs Bernard's account +
  authorization), no PWA/offline, no image upload (R2 not wired),
  no platform-admin UI, bundle is a single 304 kB JS chunk
  (code-splitting later if needed).

## Run locally

```bash
# backend (needs DATABASE_URL + Firebase creds, or a fake verifier)
npm install && npm start          # repo root, port per .env

# frontend
cd frontend
cp .env.example .env              # set VITE_API_BASE_URL,
                                  # VITE_FIREBASE_* or VITE_DEV_AUTH_TOKEN
npm install
npm run dev                       # http://localhost:5173
npm test                          # unit tests
npm run build                     # production build to dist/
```

## Next steps (each needs Bernard's authorization)

1. Push Slices 4–5 to GitHub `cosmatic` main.
2. Backend CORS + order-list route (small backend slice).
3. Firebase project → real login test end to end.
4. Neon database → pooled RLS verification, deploy API + frontend.

# GLOVERA Mobile-First Redesign — Phase 1 Audit (2027-01-01)

Backup before changes: `~/workspace/backups/cosmatic-ui-2027-01-01-pre-mobile-redesign/` (58 files).

## Verified existing architecture
- React 19 + Vite + Tailwind 4, JavaScript ESM. Routes in `frontend/src/App.jsx`:
  login/register/forgot/reset/verify, account, `/s/:slug` storefront, shops/marketplace,
  platform (overview/shops/catalog/plans/subscriptions/invoices/audit/mfa),
  shop (dashboard, products, inventory, customers, orders/:id, finance, subscription,
  assistant, members, promotions, storefront-settings, more).
- Auth is first-party (Firebase removed 2026-12-19); tenant isolation/RLS is backend-side.
- Pink premium tokens already in `frontend/src/index.css` (light + dark), Myanmar
  type scale (`:root[lang="my"]`), focus-visible ring, overflow-x clip.
- ShopLayout: mobile 5-tab floating bottom nav + safe-area padding, tablet 76px rail,
  desktop 248px sidebar. More page groups inventory/customers/finance/promotions/
  storefront/subscription/members/account/platform.
- Shared UI in `components/ui.jsx` (cards, chips, KPI, empty/loading/error, profile/plan),
  icons in `components/icons.jsx`, catalog pieces in `components/catalog-ui.jsx`.

## Findings
1. Mobile nav order is Home/Products/Orders/AI/More — spec wants
   Home/Orders/Products/Finance/More; AI must move into More + dashboard entry.
   Finance currently only reachable via More/sidebar/rail.
2. More page lacks AI Assistant entry (it was a bottom tab).
3. Tokens lack explicit info color, spacing scale, breakpoint tokens, safe-area vars;
   some components hardcode pink hex/gradients (ShopLayout, charts) instead of tokens.
4. Duplicate local class strings (pill buttons, panels, setting rows) across pages;
   no single StatusBadge/SearchInput/ConfirmDialog component (StatusChip is local
   to ShopLayout; confirm() still used in places per v4 mockup audit).
5. Large page files: Storefront 1704, Orders 1456, Platform 1301, ShopLayout 1230 lines —
   desktop-style tables/grids need mobile card fallbacks verified at 360px.
6. Touch targets mostly >=44px; some icon-only buttons/chips need audit at 360–430px.
7. States exist (loading/empty/error) but skeleton/aria-live/reduced-motion incomplete.
8. Security: `frontend/.env.local` exists locally; root `.gitignore` covers `.env` and
   `.env.*` (except `.env.example`) and `.staging-credentials.txt`. Local tree is not a
   git repo (snapshot push route), so tracked-status verified via ignore rules +
   push manifest exclusion, not `git ls-files`. No secret values printed.

## Plan
Tokens + safe-area vars → nav reorder + More AI entry + dashboard AI entry →
reusable components (StatusBadge, SearchInput, ConfirmDialog, MetricCard) →
screen polish (dashboard/products/orders/payment/AI/storefront/platform) →
responsive tests 360/375/390/414/430/768/1024/1280 (CSS/DOM assertions; no browser
visual capture in this environment — screenshots not claimed).

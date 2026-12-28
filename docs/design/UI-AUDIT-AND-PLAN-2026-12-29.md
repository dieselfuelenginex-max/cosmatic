# GLOVERA UI Audit & Prioritized Plan — 2026-12-29

Status: AUDIT ONLY. No UI/code changes, no deploy. Waiting Bernard approval.
Backup: `~/workspace/backups/cosmatic-ui-2026-12-29/` (43 files, live commit 8316528).
Brief: `docs/design/GLOVERA-UIUX-BRIEF-2026-12-29.md`.
References: Bernard UI/UX KB `~/workspace/ui-ux-reference-kb/UI-UX-DESIGN-GUIDELINES.md`
(10 categories from Krug, Yablonski, Norman, Schoger & Wathan, Tidwell + official docs).

## 1. UX analysis (current state)
- Product: cosmetic-shop SaaS (owner dashboard) + public storefront `/s/:slug`, EN/MM, dark theme.
- Screens (15 pages): Login, Shops, Dashboard(ShopLayout), Products, CentralCatalog,
  ShopProductItem, Orders, Customers, Finance, Assistant, Members, Account,
  StorefrontSettings, Platform, Storefront. Components: ui.jsx (177 lines),
  catalog-ui.jsx, icons.jsx. Largest: Platform 1191, Storefront 1067, ShopLayout 747 lines.
- Strengths: real-data KPIs, 5-tab mobile nav, avatar menu, i18n, dark theme,
  loading/empty/error present in most pages, focus-visible ring, AA muted text (Dec 27 fixes).

## 2. Information architecture
- Owner: Overview / Products / Inventory / Orders / Customers / AI Assistant / Manage
  (settings, subscription, members). Customer: storefront browse→cart→checkout.
- Gap: Inventory/Finance/Subscription live under "More" on mobile — findability weak
  (Krug: don't make me think; Tidwell: clear navigation patterns).

## 3. User flows audited
Owner login→shop→dashboard→product add/image→order confirm; customer storefront→cart→
COD/slip checkout; forgot-password email. Friction: image upload one-by-one (bulk pending),
KBZ/Wave numbers unset, dashboard KPI cards generic (summary-panel mockup deferred by Bernard).

## 4. Design system current state
- Tokens in index.css: dark green #1F382E, off-white #F6F5F2, lime accent, dark theme.
- Measured drift: padding p-2×105 / p-3×89 / p-5×20 / p-4×13; space-y-3×48 vs space-y-4×26;
  button h-11 standard but h-8/h-10 still present (Refactoring UI: consistent spacing scale;
  KB §2/§5). No documented token scale file; components partly duplicated per page
  (Platform/Storefront monoliths) (KB §5 Design Systems, shadcn/ui pattern).

## 5. Prioritized improvements
P0 (usability, small):
1. Spacing/padding token sweep to 3 tiers everywhere (KB §2; Refactoring UI).
2. Button/input height single standard 44px tap target (KB §7/§9; Apple HIG).
3. States audit: success/disabled/skeleton on every async action (KB §8 Interaction States; NN/g visibility of status).
P1 (structure):
4. Extract shared Table/List, FormField, Modal, Toast from ui.jsx; split Platform/Storefront.
5. Mobile IA: surface Orders badge + Finance/Inventory shortcuts (Tidwell patterns).
6. Typography scale tokens incl. Burmese line-height (KB gap: no Burmese typography source — flag).
P2 (polish):
7. Dashboard summary-panel redesign (mockup exists, Bernard deferred — needs re-approval).
8. Storefront product-card hierarchy + gallery (KB §10; Laws of UX: Von Restorff).
9. Motion/micro-interactions, empty-state illustration system.

## 6. Responsive / a11y / states gaps
- Tablet breakpoint largely untested (mobile+desktop only) (KB §6).
- aria attributes in only 10 files; icon-only buttons need labels audit (KB §7; WCAG — KB gap, no WCAG source).
- Success toast pattern inconsistent; disabled states not uniform.

## 7. Proposed workflow (brief steps 1–9)
1 UX analysis ✓ (this doc) → 2 IA proposal → 3 flows → 4 wireframes (mockup first) →
5 design-system tokens doc → 6 high-fidelity per screen → 7 implementation slices →
8 responsive testing 360/768/1280 → 9 visual QA screenshots with Bernard.
Each step gated by Bernard approval. No stack change, no business-logic change.

## Decision needed
Approve P0 slice first, or IA/wireframe step first?

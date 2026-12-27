# COSMATIC UI/UX Audit — 2026-12-27

> Report first, no code changed. Method: class-value inventory across
> `frontend/src` (22 JSX files, tests excluded) + manual read of
> `components/ui.jsx`, `index.css`, `ShopLayout.jsx`, `Account.jsx`,
> `Shops.jsx`, `Storefront.jsx`, `Orders.jsx` + DeepSeek Flash
> (`deepseek-chat`, 2 calls) recommendations validated against code.
> Owner complaint: boxes/components still uneven, spacing/margin gaps,
> profile section existence/need.

## Verdict

The 2026-12-20 responsive pass fixed overflow and equal-height cards,
but there is **no enforced spacing/type/control token scale** — every
page hand-picks values, so adjacent boxes differ by 2–4px everywhere.
That is the unevenness the owner sees. A profile page **already
exists** (`/account`); the real gaps are discoverability and logout
placement, not a missing section.

## Evidence inventory (actual class counts)

| Area | Values in use |
|---|---|
| Card padding | `p-5`×20, `p-3`×14, `p-4`×8, `p-3.5`×3, `p-2.5`×2 |
| Horizontal pad | `px-4`×23, `px-5`×20, `px-3`×19, `px-3.5`×10, `px-10`×4 |
| Vertical pad | `py-3`×21, `py-2.5`×20, `py-2`×14, `py-6`×8, `py-4`×7 |
| Margin | `mt-3`×40, `mb-3`×32, `mt-2`×23, `mt-1`×20, `mt-4`×14, `mt-1.5`×8 |
| Gap | `gap-2`×69, `gap-3`×64, `gap-1.5`×25, `gap-2.5`×13, `gap-1`×11, `gap-4`×2 |
| Page stack | `space-y-3`×51, `space-y-4`×23, `space-y-2`×5 |
| Control height | `h-11`×34 standard; `h-9` button overrides ×8; LangToggle `h-8`; chips `py-0.5`; filter pills `min-h-11`; range pills `py-1` |
| Type | `text-sm`×155, `text-[13px]`×35, eyebrow 11px, section 17px, title 24/28px, KPI 22/26px, nav 11px |
| Radius | `rounded-card` 16 / `rounded-control` 10 tokens, plus `rounded-2xl` bubbles, `rounded-[12px]` assistant panel, `rounded-[16px]` plan card |
| Containers | shop `max-w-6xl px-4 sm:px-5 lg:px-10`; Shops/Account `max-w-2xl px-4 sm:px-5 py-6 lg:px-10`; storefront `px-5` (no mobile `px-4` step) |
| Contrast | muted `#7a857c` = 3.52:1 on bg, 3.83:1 on surface; warning chip 3.74:1; danger chip 4.45:1 (WCAG AA body = 4.5:1) |
| Focus | 1 `focus:` style in codebase (input border); no `focus-visible` anywhere |

## Findings

| # | Severity | Page/component | Evidence |
|---|---|---|---|
| U1 | High | All cards | 4 padding tiers for same visual weight: mini `p-2.5` (Assistant/Storefront mini-card), `p-3` (CentralCatalog card, warnings), `p-4` (`cardCls`, KPI mobile), `p-5` (auth, KPI sm+). Column edges never align. |
| U2 | High | Page roots | Most pages `space-y-4`; More + CentralCatalog `space-y-3`; Shops/Account `py-6` + `mb-6` header; storefront gutter `px-5` vs app `px-4`. Section rhythm changes per page. |
| U3 | High | Buttons/controls | `h-11` standard broken by 8 `h-9 min-h-9` overrides (ShopProductItem ×4, Storefront ×4), LangToggle `h-8`, chip/pill heights all differ → mixed rows don't baseline-align; `h-9`/`h-8` also below 44px tap target. |
| U4 | High | Header avatar | Lime 40px initial in ShopLayout header is a plain `<span>` — looks tappable, does nothing. No logout anywhere inside shop layout. |
| U5 | High (a11y) | Global | Muted text 3.52:1 and warning chip 3.74:1 fail AA; no `focus-visible` ring — keyboard/tap focus invisible. |
| U6 | Medium | KPI grids | Dashboard/Products/Platform `grid-cols-2 lg:grid-cols-4`; Orders/Finance `2 + [&>*:last-child]:col-span-2 min-[560px]:grid-cols-3` hack; Customers `grid-cols-2` with **no lg breakpoint** (cards stretch full width on desktop). KPI width/count differs per page. |
| U7 | Medium | Typography | `text-[13px]`×35 vs `text-sm` (14px)×155 mixed in same stacks (Platform ×10, Storefront ×13); label 13px, meta 13px, body 14px with no token names. |
| U8 | Medium | Radius/shadow | Token radius bypassed (`rounded-2xl`, `rounded-[12px]`, `rounded-[16px]`); flat design but `shadow-xl/lg/sm` on modals/FAB/badge only — inconsistent elevation language. |
| U9 | Medium | List rows | Row vertical padding `py-2`/`py-2.5`/`py-3` all in use (34/20/22) — list density shifts between pages. |
| U10 | Low | Bottom nav | `min-h-16` nav + magic `pb-28` content clearance; breaks if nav height/safe-area changes. Storefront FAB `bottom-[max(1.25rem,…)]` is the better pattern already in code. |
| U11 | Low | Gap scale | `gap-1/1.5/2/2.5/3/4` six values; 2px differences read as misalignment, not hierarchy. |

Not problems (verified, keep): storefront equal-height fixed-slot
cards; `h-11` primary controls; bottom-nav height; `max-w-6xl` vs
`max-w-2xl` density split; dark-green/off-white palette; Burmese
line-height (do not tighten).

## Spacing token proposal (DeepSeek Flash, validated)

4px base, few steps only — define in `index.css @theme`, then sweep:

- **Space:** 4 (icon↔label) · 8 (chip gap) · 12 (control/list gap) ·
  16 (card pad default, section gap) · 20 (card pad large, gutter sm) ·
  24 · 40 (gutter lg). Kill `p-2.5`, `p-3.5`, `gap-1.5/2.5`, `mt-1.5`.
- **Card padding 3 tiers:** mini `p-3` · default `p-4` · large `p-5`
  (sm+ KPI/auth only).
- **Page root:** `space-y-4` everywhere; container
  `px-4 sm:px-5 lg:px-10` incl. storefront.
- **Control heights 3:** `h-8` compact chip/toggle · `h-10` secondary ·
  `h-11` primary/input. Remove all `h-9` overrides (qty steppers keep
  44px hit area via padding if visual must stay small).
- **Type 6 steps as tokens:** 11 eyebrow/nav/chip · 13 meta/label ·
  14 body/control · 17 section · 22/26 KPI · 24/28 title.
- **Radius 2:** card 16, control 10 — replace arbitrary/2xl variants.
- **KPI grid one rule:** `grid-cols-2 lg:grid-cols-4 gap-3`; Orders/
  Finance keep 3 KPIs as 2+1 full-width last card on mobile (current
  behaviour, but expressed once as a shared `KpiGrid` component, not
  copy-pasted arbitrary variants ×3); Customers gains lg breakpoint.
- **Color:** muted → `#5f6b62` (≥4.5:1), warning chip text darker to
  ≥4.5:1; brand hues unchanged. Global `focus-visible` ring.

## Profile section — exists, needs surfacing

`/account` already has: display-name edit, email + verified chip +
resend verification, change password, sessions list + revoke,
language toggle, logout, platform-admin link. **No new profile
section needed** (DeepSeek + code agree, ~80% pilot-grade).

Gaps vs typical SaaS, pilot stage:

| Gap | Verdict |
|---|---|
| Clickable avatar menu + logout inside shop | **Must** — currently mobile path is More → Account only; desktop sidebar link only |
| Phone number field | Should — COD contact value, cheap |
| Shop switcher sheet | Should — today logo tap → `/shops` list; fine for 1 shop, clunky for 2+ |
| MFA self-service | Could — platform MFA exists; defer |
| Change email, notification prefs | Could — defer |
| Avatar upload | Skip pilot — storage/moderation/validation cost, zero COD value; initials fine |
| Delete account | Skip pilot — needs retention/ownership-transfer policy first; "contact support" instead |

Placement: make header avatar tappable → mobile bottom sheet /
desktop dropdown: **Account · Switch shop · Language · Logout**.
Keep More → Account card and `/shops` header buttons as secondary
paths. Logout must never live only inside `/account`.

## Fix plan slices (each needs owner go-ahead)

1. **Tokens + sweep** — `@theme` spacing/type/control tokens, card
   padding tiers, page-root `space-y-4`, storefront gutter, radius
   cleanup, `h-9` removal. Mechanical, biggest visual payoff.
2. **Header avatar menu** — tappable avatar, sheet/dropdown with
   Account/Switch shop/Language/Logout; i18n strings.
3. **KPI grid unification** — shared `KpiGrid`, Customers lg fix.
4. **A11y pass** — muted/warning contrast, `focus-visible` ring,
   LangToggle/chip hit areas.
5. **Profile additions** — phone field (needs API + migration
   decision), shop-switcher sheet.

DeepSeek Flash usage: 2 calls, ~3,700 tokens. Its recommendations
were checked against code; two adjustments: Orders/Finance 2+1 KPI
layout is intentional mobile behaviour (keep, componentise — not
force 4-col), and LangToggle `h-8` visual can stay if hit area grows
to 44px.

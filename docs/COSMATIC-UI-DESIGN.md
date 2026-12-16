# COSMATIC UI Design

Figma file: **COSMATIC — Shop Management Dashboard** —
https://www.figma.com/design/QoPKZRD6tu9VcWdcVuLoDu
(fileKey `QoPKZRD6tu9VcWdcVuLoDu`, Bernard's design, inspected 2026-12-16)

> Status: the web app was re-skinned to this design on 2026-12-16
> (tokens in `frontend/src/index.css` `@theme`). App copy is bilingual EN/MM (toggle in top bar/sidebar/login,
> persisted `cosmatic-lang`, default MM; EN copy follows this design).
> Icons: inline SVG set `frontend/src/components/icons.jsx` in nav,
> KPI cards, buttons, search, section headings.
> An earlier soft-rose spec/file ("COSMATIC UI",
> `ZyMMpXhPIARMBEAcTX29Av`) is superseded by this design.

## Frames in the Figma file

1. `01 · COSMATIC … Dashboard - Desktop`
2. `02 · COSMATIC … Dashboard - Mobile` (narrow frame)
3. Screen Products
4. Screen Inventory
5. Screen Orders
6. Screen Customers
7. `07 · AI Assistant`
8. `08 · Shop Settings`
9. `09 · Subscription`

## Design tokens

| Token | Value | Use |
|---|---|---|
| background | `#F6F5F2` | warm off-white app background |
| surface | `#FFFFFB` | cards, sidebar, nav, inputs |
| primary | `#1F382E` | primary buttons, headings, active nav text |
| brand | `#2E5A44` | brand-green accents, progress bars |
| tint / primary-soft | `#E8F0E0` | active nav pill, assistant bubble, prompt rows |
| lime | `#C7E08C` | avatar circle, plan-card accents |
| chart | `#E0EBE1` | sales chart area fill |
| ink | `#1C2B23` | primary text |
| muted | `#7A857C` | secondary text, eyebrow labels |
| line | `#E7E5DC` | hairline borders |
| warning-soft | `#F5E3CE` | low-stock / draft chips |
| danger-soft | `#F3DDD8` | out-of-stock / cancelled chips |
| pending-soft | `#E3EAF2` | confirmed / partial-payment chips |
| success-soft | `#E1E8DC` | active / paid / completed chips |
| radius-card | 16px | cards (flat, hairline border, NO shadow) |
| radius-control | 10px | buttons (h-40), inputs (h-44) |

Type: page title 28 semibold, section 17–18 semibold, KPI value
24–26 semibold, body 13–14, eyebrow labels 10–11 uppercase
tracking-wide muted, chips pill 11px medium.

## Layout

- **Desktop (lg+)**: left sidebar 240px white — COSMATIC bold green
  20 + `SHOP MANAGEMENT` 9px uppercase; WORKSPACE section
  (ပင်မ / ပစ္စည်း / Stock / အော်ဒါ / ဝယ်သူ / AI အကူ), MANAGE
  (ဆိုင် setting / Subscription); icon+label nav rows 44px, active =
  `#E8F0E0` rounded pill, dark-green semibold. Bottom dark-green
  plan card: plan name lime uppercase, "သင့်ဆိုင် တိုးတက်လာနေပါတယ်။",
  manage link lime. Header: title/subtitle left (per page), lime
  avatar circle with shop initial + shop name/role right.
- **Mobile**: top bar COSMATIC green bold left + lime avatar right;
  bottom nav white, hairline top, icon+label 5 tabs
  (ပင်မ / ပစ္စည်း / အော်ဒါ / AI အကူ / နောက်ထပ် — design shows 4,
  app keeps the AI tab), active dark-green semibold, inactive
  muted, no pill background.

## Screens (as implemented)

- **Dashboard**: greeting + shop name; KPI 2×2 mobile / 4-col
  desktop (Total sales compact e.g. 4.85M, Orders, Avg order,
  Low stock — all computed from real API data, no fake numbers);
  sales overview SVG area chart (dark-green line, `#E0EBE1` fill)
  with 7D/30D/90D/12M range tabs aggregating real order totals;
  order-status card with real-count progress bars; recent orders;
  inventory alerts when low-stock items exist; demo-seed button
  when the shop has no products.
- **Products**: title/subtitle, KPI row (total/active/low/custom,
  real counts), search + category filter, + Add primary button,
  rows with image, category chip, price, stock, status chip
  (Active / Low stock / Stock ကုန် with text). Create form and
  demo-seed button kept.
- **Orders**: KPI 3 (new/processing/completed, real), status pill
  tabs, search, rows with order number/customer/date/amount and
  status + payment chips in design colors.
- **AI Assistant**: suggested prompts as stacked pale-tint rows;
  chat panel on pale tint, customer bubble white right, assistant
  bubble `#E8F0E0` left, product cards inside; input + မေးမယ်
  dark-green button. No fake usage stats.
- **Customers / Finance / Inventory / Subscription / More /
  Shops / Login**: same palette/components; KPI cards from real
  data where available; subscription plan card + usage progress
  bars from real API limits; settings-style forms.

## Code alignment (done 2026-12-16)

- `frontend/src/index.css` — tokens above as Tailwind v4 `@theme`
  (token names kept, values changed; tint/lime/chart/chip colors
  added); rose shadows and pink removed everywhere.
- `frontend/src/components/ui.jsx` — flat cards, h-40 primary
  buttons, h-44 inputs, plus `PageHeader`, `KpiCard`, eyebrow /
  chip / title class helpers.
- `frontend/src/pages/ShopLayout.jsx` — desktop sidebar + mobile
  top/bottom nav, dashboard KPIs/chart/status/recent/alerts,
  subscription usage bars.
- `Products.jsx`, `Orders.jsx`, `Assistant.jsx`, `Customers.jsx`,
  `Finance.jsx`, `Login.jsx`, `Shops.jsx` — re-skinned per above;
  all routes, API calls and Burmese labels unchanged.

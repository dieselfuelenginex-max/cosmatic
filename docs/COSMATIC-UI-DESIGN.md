# COSMATIC UI Design

Figma file: **COSMATIC UI** — https://www.figma.com/design/ZyMMpXhPIARMBEAcTX29Av
(fileKey `ZyMMpXhPIARMBEAcTX29Av`, team LiquidHeart, created 2026-12-16)

> Status: file created, but screen frames could NOT be built on 2026-12-16 —
> the Figma MCP Starter-plan tool-call limit was reached right after file
> creation. Build the frames below in Figma (manually or via MCP after the
> limit resets / plan upgrade) using these tokens; the web app already uses
> the same tokens via `frontend/src/index.css` `@theme`.

## Design tokens

| Token | Value | Use |
|---|---|---|
| primary | `#DB2777` | primary buttons, active accents |
| primary-dark | `#9D174D` | active nav text, pressed state |
| primary-soft | `#FCE7F1` | chips, active-tab background |
| background | `#FFF7F9` | app background (warm rose tint) |
| surface | `#FFFFFF` | cards, nav, inputs |
| ink | `#1F2430` | primary text |
| muted | `#6B7280` | secondary text |
| line | `#F3D9E2` | card/nav/input borders |
| success | `#059669` | in-stock, paid, completed |
| warning | `#D97706` | low stock, pending |
| radius-card | 16px | cards |
| radius-control | 12px | buttons, inputs |
| spacing | 4 / 8 / 12 / 16 / 24 | layout rhythm, 16px screen padding |
| nav height | 56px + safe-area | 5 tabs, min 48px touch target |

Feel: soft rose cosmetic, clean white cards, gentle shadows
(`shadow-rose-100`), Burmese-first labels, mobile-first 390×844.

## Screens to build in Figma (390×844, auto layout, 5-tab bottom nav)

Bottom nav on every app screen: ပင်မ · ပစ္စည်း · အော်ဒါ · AI အကူ · နောက်ထပ်
(active tab: primary-soft background + primary-dark bold label).

1. **Login / Register** — COSMATIC wordmark (primary), ဆိုင်စီမံခန့်ခွဲမှု စနစ်,
   white card: Email, Password, primary button ဝင်မယ်,
   toggle link "အကောင့် မရှိသေးဘူးလား? အကောင့်ဖွင့်မယ်".
2. **Dashboard (ပင်မ)** — shop name header, stat cards (ပစ္စည်း / အော်ဒါ /
   ယနေ့ ဝင်ငွေ), "နမူနာပစ္စည်းများ ထည့်မယ်" button when empty,
   quick links. Active tab: ပင်မ.
3. **Products (ပစ္စည်း)** — search + add button, product cards: image,
   name, category chip, price (MMK), stock, "Stock ကုန်" badge (warning)
   on out-of-stock item. Active tab: ပစ္စည်း.
4. **AI Assistant (AI အကူ)** — quick chips (အဆီပြန်အသားအရေအတွက် /
   ဝက်ခြံအတွက် ၃ သောင်းအောက် / နေကာခရင်မ်), user bubble (primary),
   assistant bubble (surface), recommended product card, input row + send.
   Active tab: AI အကူ.
5. **Orders (အော်ဒါ)** — status filter chips (အားလုံး / မူကြမ်း /
   အတည်ပြုပြီး / ပြီးဆုံး), order cards: order number, customer, total,
   payment status chip. Active tab: အော်ဒါ.

## Code alignment (done 2026-12-16, completed same day)

- All screens audited: hardcoded pink/slate/amber/green palette classes
  replaced with tokens (primary/primary-dark/primary-soft/background/
  surface/ink/muted/line/success/warning); red kept for errors/cancel.
- Dashboard: stat cards ပစ္စည်း / အော်ဒါ / ယနေ့ ဝင်ငွေ (real API data).
- Products: client search, + ထည့်မယ် anchor, category chip, price
  primary-dark, Stock ကုန် warning badge.
- Orders: status chips (primary / primary-soft), order cards with
  status + payment chips (paid = success, unpaid/partial = warning).
- Assistant: primary-soft quick chips, primary user bubble, surface
  assistant bubble, product cards.
- Login wordmark primary; headings ink, secondary text muted.

- `frontend/src/index.css` — tokens as Tailwind v4 `@theme` colors/radii,
  body uses background/ink.
- `frontend/src/components/ui.jsx` — buttons/inputs `rounded-control`,
  primary button `bg-primary` + soft shadow + `active:bg-primary-dark`,
  cards `rounded-card border-line bg-surface` + rose shadow.
- `frontend/src/pages/ShopLayout.jsx` — nav `border-line bg-surface/95
  backdrop-blur`, active tab `bg-primary-soft text-primary-dark`.

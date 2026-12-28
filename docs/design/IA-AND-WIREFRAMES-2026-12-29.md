# GLOVERA IA + Wireframes — 2026-12-29

Status: PROPOSAL ONLY. No code changes, no deploy. Waiting Bernard approval.
Sources: `UI-AUDIT-AND-PLAN-2026-12-29.md`, KB `UI-UX-DESIGN-GUIDELINES.md`
(BOOK-01 Krug, BOOK-02 Yablonski, BOOK-03 Norman, BOOK-04 Schoger & Wathan,
BOOK-05 Tidwell; UIUX-001 Material 3, UIUX-002 Apple HIG, UIUX-003 Atlassian,
UIUX-004 shadcn/ui, UIUX-005 NN/g). Visual: `wireframe-mockup.html` (same folder).

## 1. Current IA map

### Owner (login required)
```
/login /register /forgot-password /reset-password /verify-email /accept-invite
/shops                         ဆိုင်ရွေးရန် / ဆိုင်ဖွင့်ရန်
/account                       profile, password, sessions
/shops/:shopId                 ပင်မ Dashboard (KPI, chart, recent orders, alerts)
  /products                    ပစ္စည်း (+ central catalog, custom, image)
  /inventory                   Stock
  /orders  /orders/:id         အော်ဒါ + detail (slip, status)
  /customers                   ဖောက်သည်
  /finance                     ငွေစာရင်း
  /assistant                   AI အကူ
  /members                     အဖွဲ့ဝင်
  /storefront-settings         ဆိုင် link, KBZ/Wave နံပါတ်
  /subscription                Plan
  /more                        (mobile) ကျန်တာ စုထားတဲ့နေရာ
```
Nav today: desktop 240px sidebar (Workspace / Manage), mobile 5-tab bottom nav
(ပင်မ/ပစ္စည်း/အော်ဒါ/AI အကူ/နောက်ထပ်). Gap (audit §2): Inventory, Finance,
Subscription hide under နောက်ထပ် on mobile — findability weak
(KB §4: persistent nav + "you are here", BOOK-01 Ch.6 p.54; BOOK-05 Ch.3 p.193).

### Customer (no login)
```
/s/:slug   browse (search/category) → product detail → cart drawer
           → checkout (COD / KBZPay / WavePay + slip) → confirmation
           + AI advisor floating button
```

### Platform admin
```
/platform  overview / shops / catalog / plans / subscriptions /
           invoices / audit / mfa
```

## 2. Proposed IA (small change, no route break)

Keep all routes. Change only grouping + surfacing:

```
OWNER — ၃ အုပ်စု (chunking, KB §1 Miller's Law BOOK-02 Ch.3 p.29)
  နေ့စဉ်အလုပ်   ပင်မ · အော်ဒါ (badge: စောင့်ဆိုင်းနေတဲ့ အရေအတွက်) · ပစ္စည်း
  ဆိုင်စီမံ      Stock · ဖောက်သည် · ငွေစာရင်း · AI အကူ
  ဆက်တင်       ဆိုင် link/ငွေလက်ခံ · အဖွဲ့ဝင် · Plan · အကောင့်
MOBILE bottom nav (၅ ခု ဆက်ထား — Hick's Law KB §1 BOOK-02 Ch.4 p.39)
  ပင်မ · အော်ဒါ(badge) · ပစ္စည်း · ငွေစာရင်း · နောက်ထပ်
  (AI အကူ → ပင်မမှာ card + နောက်ထပ်ထဲ; ငွေစာရင်း နေ့တိုင်းသုံးလို့ တင်တယ်)
  ⚠️ ဆုံးဖြတ်ရန်: AI အကူ tab ထားမလား၊ ငွေစာရင်း တင်မလား — Bernard ရွေးရန်
CUSTOMER — မပြောင်း (Feature/Search/Browse KB §10 BOOK-05 Ch.2 p.39)
PLATFORM — မပြောင်း (Settings Editor tab ခွဲ KB §8 BOOK-05 Ch.2 p.90)
```
Decisions: (a) no new routes — business logic untouched; (b) badge = knowledge
in the world, မမှတ်မိစရာ မလို (KB §1 BOOK-03 Ch.3 pp.86,109); (c) one primary
action per screen (KB §11 conflict 4, Von Restorff BOOK-02 Ch.8 p.93).

## 3. User flows

### Owner daily (microbreak-friendly, KB §9 BOOK-05 Ch.1 p.19)
```
Login → ဆိုင်ရွေး → ပင်မ (ဒီနေ့ အရောင်း + စောင့်နေတဲ့ အော်ဒါ badge)
  → အော်ဒါ → slip ကြည့် → အတည်ပြု → ပို့ဆောင်နေ → ပြီးဆုံး
  → Stock နည်း alert → ပစ္စည်း → stock ဖြည့်
```

### Customer buy (checkout KB §10 BOOK-05 Ch.3 pp.171,189)
```
glovera.app/s/moon → ရှာ/အမျိုးအစား → ပစ္စည်း detail → ခြင်းထဲထည့်
  → checkout (အမည်/ဖုန်း/လိပ်စာ) → COD သို့မဟုတ် KBZ/Wave + slip
  → အတည်ပြု screen (အော်ဒါနံပါတ် ထင်ရှား — Peak–End KB §3 BOOK-02 Ch.6 p.65)
  Escape hatch: ခြင်းမှ ပြန်ထွက်လို့ရ အမြဲ (BOOK-05 Ch.3 p.171)
```

### Onboarding (Deferred Choices KB §9 BOOK-05 Ch.1 p.16)
```
Register → email verify → ဆိုင်ဖွင့် (နာမည်/slug auto) → central catalog က ရွေး
  → ဈေး+stock ထည့် → KBZ/Wave နံပါတ် (skip လို့ရ၊ COD အရင်)
  → ဆိုင် link မျှဝေ → ပထမ အော်ဒါ
  Wizard မသုံးဘူး — အဆင့်တိုင်း skip/နောက်မှလုပ်လို့ရ (KB §4 BOOK-05 Ch.2 p.86)
```

## 4. Wireframes (low-fi; HTML version in wireframe-mockup.html)

### Dashboard — mobile
```
┌────────────────────────┐
│ GLOVERA        [EN|MM]◐│  header တသမတ်တည်း (KB §8 Visual Framework)
│ မင်္ဂလာပါ, Moon ဆိုင်   │
│ ┌────────────────────┐ │
│ │ ဒီနေ့ အရောင်း       │ │  summary panel (defer ထားတဲ့ mockup —
│ │ 371,000 ကျပ်       │ │  ပြန်ခွင့်ပြုမှ လုပ်မယ်)
│ │ အော်ဒါ 2 · ပျမ်းမျှ …│ │
│ └────────────────────┘ │
│ ⚠ Stock နည်းနေတယ် ၁ ခု│  alert = လုပ်စရာ (KB §8 dashboard)
│ နောက်ဆုံး အော်ဒါများ    │
│ [အော်ဒါ row] [row]     │
├────────────────────────┤
│ ပင်မ အော်ဒါ• ပစ္စည်း … │  bottom nav 48px target (KB §11.5)
└────────────────────────┘
```
### Dashboard — desktop
```
┌──────────┬─────────────────────────────────┐
│ GLOVERA  │ မင်္ဂလာပါ        [avatar ▾]      │
│ နေ့စဉ်   │ [KPI][KPI][KPI][KPI]  Grid of   │
│  ပင်မ    │ [အရောင်း chart    ][အော်ဒါ အခြေ]│  Equals (KB §4)
│  အော်ဒါ• │ [နောက်ဆုံး အော်ဒါ ][Stock alert]│
│  ပစ္စည်း │                                 │
│ ဆိုင်စီမံ │  Titled Sections (KB §8)        │
│ ဆက်တင်  │                                 │
└──────────┴─────────────────────────────────┘
```

### Products — mobile / desktop
```
Mobile: [ရှာရန်____] [+ ပစ္စည်း]   Desktop: sidebar + table
        [အမျိုးအစား chips →]        [ရှာ][filter][+ ပစ္စည်း]
        ┌────┐┌────┐  card grid     ┌──────────────────────┐
        │ပုံ ││ပုံ │  (Grid of       │ပုံ နာမည် ဈေး stock ●│
        │နာမည်││နာမည်│  Equals)     │ပုံ နာမည် ဈေး stock ●│
        │ဈေး ●││ဈေး ●│               └──────────────────────┘
        └────┘└────┘  ●=stock အခြေအနေ (အရောင်တည်း မဟုတ်၊ စာပါ KB §7)
Empty: "ပစ္စည်း မရှိသေးဘူး — central catalog က ရွေးပါ [+]" (KB §2 p.234)
```

### Orders — mobile / desktop
```
[စောင့်ဆိုင်း•][အတည်ပြု][ပို့ဆောင်နေ][ပြီးဆုံး]  status tabs
┌──────────────────────────────────┐
│ ORD-…  ဖောက်သည်အမည်  45,000 ကျပ်│
│ KBZPay · slip ပါတယ်   [ကြည့်မယ်]  │  primary action တစ်ခု
└──────────────────────────────────┘
Detail: ပစ္စည်း list · slip ပုံ · [အတည်ပြုမယ်] [ပယ်ဖျက်မယ်]
        confirm မတိုင်ခင် preview (KB §3 BOOK-05 Ch.8 p.396)
```

### Storefront — mobile / desktop
```
Mobile: ဆိုင်နာမည်      [ခြင်း•]   Desktop: header + 4-col grid
        [ရှာရန်________]           [ရှာ] [အမျိုးအစား chips]
        [chips →]                  ┌──┐┌──┐┌──┐┌──┐
        ┌────┐┌────┐               │ပုံ││ပုံ││ပုံ││ပုံ│
        │ပုံ ││ပုံ │  2-col         │ဈေး││ဈေး││ဈေး││ဈေး│
        │ဈေး [+]││ဈေး [+]│           └──┘└──┘└──┘└──┘
        └────┘└────┘               footer: ဆိုင်အကြောင်း/ဖုန်း
        (AI အကူ) floating         (KB §10 sitemap footer p.179)
Trunk test: ဆိုင်နာမည် + ခြင်း အမြဲမြင်ရ (KB §10 BOOK-01 Ch.6 p.54)
```

### Login — mobile / desktop
```
        GLOVERA            [EN|MM]◐  ← အပေါ်ထောင့် (Dec 27 fix ဆက်ထား)
   ┌──────────────────┐
   │ အကောင့် ဝင်ရန်    │
   │ Email [________] │  label အပေါ် (KB §6 BOOK-05 Ch.10 p.472)
   │ Password [_____] │  error က field နား (KB §8 p.524)
   │ [    ဝင်မယ်     ]│  48px, primary တစ်ခု
   │ password မေ့သွားလား│
   │ အကောင့် မရှိသေးဘူးလား│
   └──────────────────┘
Desktop: card အလယ်၊ max-w-md (responsive fix ဆက်ထား)
```

## 5. States checklist (screen တိုင်း — audit P0-3)
Loading skeleton · Empty + next action · Error + ပြင်နည်း ·
Success toast · Disabled (ပို့နေတုန်း double-tap ကာ)
(KB §8 Interaction States; NN/g visibility of status; Doherty ~400ms
feedback KB §3 BOOK-02 Ch.10 p.119.)

## 6. Approval gates
1. IA grouping + mobile tab အပြောင်း (AI အကူ vs ငွေစာရင်း) — ဆုံးဖြတ်ရန်
2. Dashboard summary panel (defer ထားတာ) — ပြန်ခွင့်ပြုရန်/မပြုရန်
3. ပြီးမှ P0 token sweep → high-fi per screen → implementation slices

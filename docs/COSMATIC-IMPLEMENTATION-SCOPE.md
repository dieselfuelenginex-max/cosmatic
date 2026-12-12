# COSMATIC — Implementation Scope Proposal

> **Date:** 2026-12-12  
> **Design package + Group B:** APPROVED  
> **Status:** Slice 1 (DB-01..DB-03) AUTHORIZED by Bernard
> on 2026-12-12 — local implementation သာ။
> GitHub repo / Neon production / deploy / frontend /
> DB-04..DB-09 မပါသေး။

## အကြံပြု� scope: Slice 1 (DB-01 … DB-03)

အဆင့်လိုက် သွားပြီး gate တိုင်းမှာ report ပြန်ပေးမယ်။

### ပါဝင်မယ့်အရာ
1. Local project structure ဆောက်
   (`~/workspace/cosmetic-shop-platform/` ထဲမှာ app code)
2. Node.js ESM + Express + Drizzle + Zod + Vitest setup
3. DB-01 Foundation: currencies + seed (MMK exponent 2)
4. DB-02 Auth/tenancy: users, identities, shops, members,
   settings, platform_admins + RLS policy
5. DB-03 Central catalog: categories, brands, products,
   variants, ingredients, product_images
6. Tenant isolation test များ (local PostgreSQL မှာ)
7. အဆင့်တိုင်း ပြီးရင် report + နောက်အဆင့် မေးမယ်

### မပါသေးတာ
- GitHub repo ဆောက်ခြင်း (သီးသန့် ခွင့်ပြုချက်)
- Neon production database ဆောက်ခြင်း
- Deploy လုပ်ခြင်း
- Frontend UI
- DB-04 … DB-09

### လိုအပ်ချက်
- Local PostgreSQL test environment
  (VM မှာ ရမရ implementation စမှ စစ်မယ်၊
  မရရင် Neon dev branch သုံးဖို့ မေးမယ်)
- Firebase project က DB-02 auth integration အတွက်
  နောက်မှ လိုမယ် (schema/test အရင် လုပ်နိုင်တယ်)

## တခြား ရွေးစရာ

- **Full DB-01…DB-09 တစ်ခါတည်း:** မြန်ပေမဲ့ review အဆင့်
  နည်းသွားတယ်၊ အမှားပြင်ရ ကြီးနိုင်တယ်
- **နောက်မှ စမယ်:** design package က သိမ်းထားပြီး၊
  အချိန်မရွေး ပြန်စနိုင်တယ်

အကြံပြုချက်: Slice 1 ကနေ စပါ။
Gate report ကြည့်ပြီးမှ နောက် slice ကို authorize လုပ်ပါ။

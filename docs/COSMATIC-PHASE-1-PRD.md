# COSMATIC — Phase 1 Product Requirements Document (PRD)

> **Status:** APPROVED v1.0 — Bernard approved on 2026-12-12  
> **Date:** 2026-12-12  
> **Owner:** Bernard  
> **Note:** အရင် ရည်ညွှန်းခဲ့တဲ့ PRD v0.7 file က ဒီ workspace မှာ
> မရှိလို့ Bernard ဆုံးဖြတ်ချက်အရ PRD အသစ် ရေးထားတာ ဖြစ်တယ်။  
> **Implementation:** NOT authorized — PRD approval က
> implementation authorization မဟုတ်ပါ။ Open decisions နဲ့
> DB design artifacts တွေ ပြီးမှ သီးသန့် ခွင့်ပြုချက် လိုတယ်။

## 1. Product အကျဉ်းချုပ်

**COSMATIC** က cosmetic ဆိုင်တွေအတွက်
multi-tenant SaaS platform ဖြစ်တယ်။

အဓိက အချက် ၃ ချက်:

1. **Central Product Catalog** — product အချက်အလက်ကို
   တစ်နေရာတည်းမှာ ထားပြီး ဆိုင်အများကြီး မျှသုံးတယ်။
2. **Shop-owned operations** — ဆိုင်တိုင်းက ကိုယ်ပိုင် ဈေး၊
   stock၊ customer၊ order ကို သီးသန့် စီမံတယ်။
3. **Marketplace-ready foundation** — နောင်မှာ Global
   Marketplace အထိ တိုးချဲ့နိုင်အောင် အစကတည်းက design လုပ်ထားတယ်။

Phase 1 က ဆိုင်စီမံမှု SaaS အဓိက ဖြစ်တယ်။
Customer ကိုယ်တိုင် ဝယ်နိုင်တဲ့ marketplace storefront က
နောက်အဆင့်မှာ လာမယ်။

## 2. ပြဿနာ (Problem)

Cosmetic ဆိုင်ငယ်တွေမှာ လက်ရှိ အခက်အခဲများ:

- Product စာရင်းကို ဆိုင်တိုင်း သီးခြား ပြန်ထည့်နေရတယ်
- ဈေးနဲ့ stock ကို စာအုပ် / chat / spreadsheet မှာ ခွဲထားရတယ်
- Stock အဝင်/အထွက် မှတ်တမ်း မရှင်းလို့ လက်ကျန် မှားတတ်တယ်
- Order နဲ့ payment မှတ်တမ်း ချိတ်ဆက်မှု အားနည်းတယ်
- ဆိုင်ကြီးလာရင် staff role နဲ့ audit မရှိလို့ ထိန်းရခက်တယ်

## 3. ရည်မှန်းချက် (Goals)

- ဆိုင်တစ်ဆိုင် စတင်သုံးဖို့ အချိန် တိုစေရမယ်
  (central catalog က product ရွေးရုံပဲ)
- ဈေး၊ stock၊ order၊ payment ကို တစ်နေရာတည်း စီမံနိုင်ရမယ်
- Shop data ကို တခြားဆိုင်က လုံးဝ မမြင်ရ / မပြင်ရ
- Currency အမျိုးမျိုး (MMK, USD, THB စသည်) ကိုင်တွယ်နိုင်ရမယ်
- Burmese-first, mobile-first ဖြစ်ရမယ်
- နောင် marketplace အတွက် data foundation အဆင်သင့် ဖြစ်ရမယ်

## 4. Non-goals (Phase 1 မှာ မလုပ်သေး)

- Global Marketplace storefront (customer ကိုယ်တိုင် ဝယ်တာ)
- Payment gateway integration / automated payment verification
- Automated subscription billing
- Runtime AI recommendation (DeepSeek က development အတွက်သာ)
- Delivery / logistics integration
- Accounting system အပြည့်အစုံ
- Multi-branch / multi-location inventory
- Mobile native app

## 5. Target users

| User | လိုအပ်ချက် |
|---|---|
| Shop Owner | ဆိုင်တစ်ခုလုံး စီမံ၊ ဈေး/stock/order ကြည့်၊ staff ထည့် |
| Shop Manager | နေ့စဉ် operation: product, stock, order, payment မှတ် |
| Platform Admin | Central catalog စီမံ၊ shop/subscription စီမံ |
| Customer (Phase 1) | ဆိုင်က မှတ်ထားတဲ့ customer record သာ၊ login မပါ |

## 6. အတည်ယူထားတဲ့ technology stack

| Component | Technology |
|---|---|
| Database | Neon PostgreSQL |
| ORM / Migration | Drizzle ORM + Drizzle Kit |
| Backend | Node.js + Express, JavaScript ESM |
| Validation | Zod |
| Authentication | Firebase Auth |
| File storage | Cloudflare R2 |
| Testing | Vitest |
| DeepSeek | Development assistance သာ၊ runtime AI မဟုတ် |

မဆုံးဖြတ်ရသေးတာ: Frontend framework၊ hosting။
(Open decisions မှာ ကြည့်ပါ။)

## 7. Phase 1 scope

### ပါဝင်မယ် (In scope)

- User authentication (Firebase Auth) + internal user record
- Shop creation + shop members (OWNER, MANAGER)
- Central catalog: categories, brands, products, variants, ingredients
- Shop catalog: central product ယူသုံး + shop custom product
- Pricing: shop ဈေး + price history
- Inventory: ledger-based balances + movements
- Customers + addresses (shop record အဖြစ်)
- Orders + order items (price snapshot)
- Recorded payments (KBZPay, WavePay, CB Pay, Cash စသည်)
- Basic financial records (income/expense categories)
- SaaS subscription (manual billing)
- Audit logs (append-only)
- Platform admin operations
- Idempotency protection

### မပါသေး (Out of scope)

Section 4 Non-goals မှာ ဖော်ပြထားတဲ့အတိုင်း။

## 8. Functional requirements

### FR-AUTH — Authentication

- FR-AUTH-01: User က Firebase Auth နဲ့ login ဝင်နိုင်ရမယ်။
- FR-AUTH-02: PostgreSQL မှာ internal `users` record ရှိရမယ်။
  Password ကို PostgreSQL မှာ မသိမ်းရ။
- FR-AUTH-03: Firebase UID ကို `user_identities` မှာ ချိတ်ထားရမယ်။
- FR-AUTH-04: Firebase UID ကိုပဲ ယုံပြီး tenant permission မပေးရ။
  Internal user → shop membership ကို အမြဲ စစ်ရမယ်။

### FR-TEN — Shop / Tenant

- FR-TEN-01: User က shop အသစ် ဆောက်နိုင်ရမယ်။ ဆောက်သူက OWNER ဖြစ်မယ်။
- FR-TEN-02: Shop slug က unique ဖြစ်ရမယ်။
- FR-TEN-03: Shop တစ်ခုမှာ currency တစ်မျိုးပဲ သုံးရမယ် (ISO-4217)။
- FR-TEN-04: OWNER က MANAGER ထည့်/ဖယ်နိုင်ရမယ်။
- FR-TEN-05: Shop settings ကို OWNER/MANAGER က ပြင်နိုင်ရမယ်
  (permission အသေးစိတ် open decision)။

### FR-CAT — Central Catalog

- FR-CAT-01: Platform admin က category, brand, product,
  variant, ingredient ကို စီမံနိုင်ရမယ်။
- FR-CAT-02: Product တစ်ခုမှာ variant အများကြီး ရှိနိုင်ရမယ်
  (size / shade / volume)။
- FR-CAT-03: Product နဲ့ ingredient ဆက်စပ်မှု မှတ်နိုင်ရမယ်။
- FR-CAT-04: Shop user တွေက central catalog ကို ဖတ်နိုင်ပေမဲ့
  တိုက်ရိုက် ပြင်လို့ မရရ။
- FR-CAT-05: Central product ပြင်ရင် shop ဘက်မှာ ဘယ်လို
  ပြောင်းမလဲ ဆိုတာ open decision မှာ ဆုံးဖြတ်ရမယ်။

### FR-SCAT — Shop Catalog

- FR-SCAT-01: Shop က central product variant ကို ရွေးပြီး
  ကိုယ့်ဆိုင်မှာ ရောင်းနိုင်ရမယ်။
- FR-SCAT-02: Shop က ကိုယ်ပိုင် custom product ထည့်နိုင်ရမယ်။
- FR-SCAT-03: Shop product ကို active/inactive လုပ်နိုင်ရမယ်။
- FR-SCAT-04: တခြားဆိုင်ရဲ့ shop catalog ကို မမြင်ရ / မပြင်ရ။

### FR-PRICE — Pricing

- FR-PRICE-01: Shop တိုင်းက ကိုယ်ပိုင် ဈေး သတ်မှတ်နိုင်ရမယ်။
- FR-PRICE-02: ဈေးကို integer minor units နဲ့ သိမ်းရမယ်။
  (MMK 15,000 → 15000၊ USD 15.99 → 1599)
- FR-PRICE-03: ဈေး ပြောင်းတိုင်း `price_history` မှာ မှတ်ရမယ်။
- FR-PRICE-04: ဈေးက shop currency နဲ့ပဲ ဖြစ်ရမယ်။

### FR-INV — Inventory

- FR-INV-01: Stock ကို ledger ပုံစံနဲ့ ထိန်းရမယ်
  (`inventory_movements` + `inventory_balances`)။
- FR-INV-02: Movement အမျိုးအစားများ: opening, purchase,
  sale, return, damaged, adjustment။
- FR-INV-03: Movement ကို ပြင်/ဖျက်လို့ မရရ။
  မှားရင် reversal movement အသစ် ထည့်ရမယ်။
- FR-INV-04: Balance က movements စုစုပေါင်းနဲ့ အမြဲ ကိုက်ရမယ်။
- FR-INV-05: Negative stock policy က open decision။

### FR-ORD — Customers & Orders

- FR-ORD-01: Shop က customer record နဲ့ address မှတ်နိုင်ရမယ်။
- FR-ORD-02: Order ဆောက်ရင် product name, variant, ဈေးကို
  snapshot သိမ်းရမယ်။ နောင် ဈေးပြောင်းလည်း order မပြောင်းရ။
- FR-ORD-03: Order total ကို item snapshot တွေကနေ
  ပြန်တွက်လို့ ရရမယ်။
- FR-ORD-04: Order status ပြောင်းတိုင်း မှတ်တမ်း ထားရမယ်။
  (Status စာရင်း အတိအကျ open decision)
- FR-ORD-05: Order က ကိုယ့် shop ရဲ့ product ကိုပဲ ချိတ်ရမယ်။
  တခြားဆိုင် product ချိတ်လို့ မရရ။

### FR-PAY — Payments (recorded-only)

- FR-PAY-01: Payment ကို မှတ်တမ်းအဖြစ် တင်နိုင်ရမယ်
  (KBZPay, WavePay, CB Pay, Cash, bank transfer)။
- FR-PAY-02: Payment တစ်ခုကို order တစ်ခုထက်ပိုပြီး
  ခွဲချိတ်နိုင်ရမယ် (`payment_allocations`)။
- FR-PAY-03: Allocation စုစုပေါင်းက order total ထက် မကျော်ရ။
- FR-PAY-04: Payment gateway / auto-verify Phase 1 မှာ မပါ။
- FR-PAY-05: Refund မှတ်ပုံ open decision။

### FR-MONEY — Financial records

- FR-MONEY-01: Income/expense ကို category အလိုက် မှတ်နိုင်ရမယ်။
- FR-MONEY-02: Order payment နဲ့ financial record ကို မရောရ။
- FR-MONEY-03: Accounting အပြည့်အစုံ မဟုတ်ဘူး။
  Scope ကို ရှင်းရှင်း ကန့်သတ်ထားရမယ်။

### FR-SUB — SaaS subscription

- FR-SUB-01: Subscription plan တွေ သတ်မှတ်နိုင်ရမယ်။
- FR-SUB-02: Shop တိုင်းမှာ subscription တစ်ခု ရှိရမယ်။
- FR-SUB-03: Invoice ကို manual billing နဲ့ ထုတ်နိုင်ရမယ်။
- FR-SUB-04: Subscription payment ကို မှတ်တမ်းတင်နိုင်ရမယ်။
- FR-SUB-05: Plan limit (member အရေအတွက်, product အရေအတွက် စသည်)
  open decision။
- FR-SUB-06: Automated billing Phase 1 မှာ မပါ။

### FR-AUD — Audit

- FR-AUD-01: အရေးကြီး action တိုင်း audit log ရေးရမယ်
  (product, price, stock, order, payment, role change)။
- FR-AUD-02: Audit log က append-only ဖြစ်ရမယ်။
  ပြင်/ဖျက်လို့ မရအောင် DB permission နဲ့ပါ ကာကွယ်ရမယ်။
- FR-AUD-03: Audit မှာ actor, shop, action, အချိန် ပါရမယ်။

### FR-OPS — Platform admin / operations

- FR-OPS-01: Platform admin က central catalog နဲ့
  shop/subscription ကို စီမံနိုင်ရမယ်။
- FR-OPS-02: Duplicate request ကာကွယ်ဖို့ idempotency key သုံးရမယ်။
- FR-OPS-03: System event တွေ မှတ်ထားရမယ်။

## 9. Business rules

| ID | စည်းမျဉ်း |
|---|---|
| BR-01 | Shop A data ကို Shop B က မမြင်ရ / မပြင်ရ |
| BR-02 | Shop တစ်ခု = currency တစ်မျိုး (ISO-4217) |
| BR-03 | ငွေပမာဏ အားလုံး integer minor units |
| BR-04 | Central product ကို shop က တိုက်ရိုက် မပြင်ရ |
| BR-05 | ဈေး ပြောင်းတိုင်း price history မှတ်ရ |
| BR-06 | Inventory movement ပြင်/ဖျက် မရရ၊ reversal ပဲ ထည့်ရ |
| BR-07 | Order မှာ price snapshot မဖြစ်မနေ သိမ်းရ |
| BR-08 | Payment allocation စုစုပေါင်း ≤ order total |
| BR-09 | Audit log append-only |
| BR-10 | Password ကို PostgreSQL မှာ မသိမ်းရ |
| BR-11 | Firebase UID ကို tenant authorization အဖြစ် တိုက်ရိုက် မယုံရ |

## 10. အဓိက user flows

### Flow 1 — ဆိုင်အသစ် စတင်ခြင်း
```text
Login (Firebase) → Shop ဆောက် → Currency ရွေး
→ Central catalog က product ရွေး → ဈေးသတ်မှတ်
→ Opening stock ထည့် → ရောင်းဖို့ အဆင်သင့်
```

### Flow 2 — Order + payment မှတ်ခြင်း
```text
Customer ရွေး/အသစ်ထည့် → Product ရွေး → Order ဆောက် (snapshot)
→ Stock movement (sale) → Payment မှတ် → Order နဲ့ ချိတ်
```

### Flow 3 — Custom product ထည့်ခြင်း
```text
Central catalog မှာ မရှိတဲ့ product → Shop custom product ဆောက်
→ Variant + ဈေး + stock သတ်မှတ် → ကိုယ့်ဆိုင်မှာပဲ မြင်ရ
```

## 11. Non-functional requirements

### Security
- Tenant isolation: application scope + PostgreSQL RLS + constraints
- App DB role က RLS bypass မလုပ်နိုင်ရ
- Secret တွေကို code/Git ထဲ မထည့်ရ
- Rate limit: login နဲ့ အရေးကြီး endpoint များ

### Performance (proposed targets, owner confirm လိုတယ်)
- ပုံမှန် list/search API: p95 < 500ms (ခန့်မှန်း target)
- Index design ကို အစကတည်းက လုပ်ထားရမယ်

### Reliability
- Neon backup / point-in-time restore စီစဉ်ထားရမယ်
  (retention ကာလ open decision)
- Migration က version-controlled ဖြစ်ရမယ်

### Language / UX
- Burmese-first, English fallback
- Mobile-first responsive
- ငွေပမာဏ ပြတဲ့အခါ currency exponent အတိုင်း format လုပ်ရမယ်

### Testing
- Tenant isolation test က အရေးကြီးဆုံး
- RLS integration test မဖြစ်မနေ ပါရမယ်
- Migration test + FK/constraint test ပါရမယ်

## 12. Database domains (13)

```text
AUTH / ISO / TEN / CAT / SCAT / PRICE / INV /
ORD / PAY / MONEY / SUB / AUD / PADM-OPS
```

- PostgreSQL `public` schema တစ်ခုတည်း သုံးမယ်
- Drizzle source code ထဲမှာ domain အလိုက် ခွဲထားမယ်
- အသေးစိတ်: DB Architecture v1.0 proposal + review document

## 13. Delivery phases

| Phase | အလုပ် |
|---|---|
| DB-01 | Foundation: extensions, UUID, ISO currency, enums |
| DB-02 | Auth & Tenancy + RLS |
| DB-03 | Central Catalog |
| DB-04 | Shop Catalog & Pricing |
| DB-05 | Inventory |
| DB-06 | Orders & Payments |
| DB-07 | Financial & Subscription |
| DB-08 | Audit & Operations |
| DB-09 | Verification: RLS, FK, tenant isolation, migration, performance tests |

Phase တိုင်းမှာ owner review gate ရှိတယ်။
PRD approve မဖြစ်ခင် DB-01 ကို မစရပါ။

## 14. Success metrics (proposed)

အောက်ပါတွေက အကြံပြုချက်သာ ဖြစ်တယ်။ Owner က အတည်ပြုရမယ်။

- ဆိုင်အသစ် တစ်ဆိုင် product ၂၀ ခု ထည့်ပြီး
  ရောင်းဖို့ အဆင်သင့် ဖြစ်ချိန်
- Tenant isolation test pass rate 100%
- Stock balance မကိုက်ညီမှု ဖြစ်စဉ် 0
- Order snapshot မှားယွင်းမှု 0

## 15. Risks

| Risk | သက်ရောက်မှု | ကာကွယ်ပုံ |
|---|---|---|
| Tenant data leak | အလွန် ကြီး | RLS + app scope + isolation tests |
| Central product ပြင်တာကြောင့် shop data ရှုပ် | ကြီး | Update propagation စည်းမျဉ်း အရင် ဆုံးဖြတ် |
| Scope ကြီးလွန်းတာ (domain ၁၃ ခု) | ကြီး | DB-01..09 အဆင့်ခွဲ၊ gate တိုင်း review |
| Currency/money တွက်ချက် မှား | ကြီး | Minor units + exponent table + tests |
| Inventory balance မကိုက် | အလယ် | Ledger + transaction + reconciliation test |
| Hosting cost / card မရှိတာ | အလယ် | Hosting ဆုံးဖြတ်ချက်မှာ ထည့်စဉ်းစား |
| Firebase / Neon / R2 vendor lock-in | အလယ် | Identity mapping + standard Postgres သုံး |

## 16. Open decisions (Owner ဆုံးဖြတ်ရန်)

| ID | ဆုံးဖြတ်ရန် | အကြံပြုချက် |
|---|---|---|
| OD-01 | Shop custom product model | Central FK nullable + custom fields, XOR constraint |
| OD-02 | Central product update propagation | Live link + shop override field, order snapshot |
| OD-03 | Customer identity scope | Phase 1: shop အလိုက် သီးသန့်၊ marketplace မှာ ပြန်စဉ်းစား |
| OD-04 | Shop currency ပြောင်းခွင့် | မပေးသင့် (history ရှုပ်မယ်) |
| OD-05 | Negative stock / reservation | Negative မပေး၊ reservation Phase 1 မှာ မပါ |
| OD-06 | Subscription plan / limit / ဈေး | Owner သတ်မှတ်ရန် |
| OD-07 | Owner အရေအတွက် / Manager limit | Owner သတ်မှတ်ရန် |
| OD-08 | Order status စာရင်း အတိအကျ | draft → confirmed → completed / cancelled (အကြံပြု) |
| OD-09 | Refund မှတ်ပုံ | Payment အသစ် (negative allocation) အဖြစ် မှတ် |
| OD-10 | Frontend framework | မဆုံးဖြတ်ရသေး |
| OD-11 | Hosting | Card မရှိတာ ထည့်စဉ်းစားပြီး ရွေးရန် |
| OD-12 | Backup retention ကာလ | Owner သတ်မှတ်ရန် |
| OD-13 | Financial records scope အတိအကျ | Income/expense မှတ်တမ်းသာ၊ accounting မဟုတ် |

## 17. Approval gate

ဒီ PRD ကို approve လုပ်တယ်ဆိုတာ အောက်ပါတွေကို
လက်ခံတာ ဖြစ်တယ်:

- [x] Phase 1 scope (Section 7)
- [x] Non-goals (Section 4)
- [x] Business rules BR-01..BR-11
- [x] Technology stack (Section 6)
- [ ] Open decisions တွေကို နောက်အဆင့်မှာ ဆုံးဖြတ်မယ်

PRD approval က implementation authorization မဟုတ်ပါ။
DB Architecture review → ERD → Dictionary → Security review →
Migration plan → Owner approval → Implementation authorization
အဆင့်တွေ ကျန်သေးတယ်။

---

**Approval:** Bernard က 2026-12-12 မှာ ဒီ PRD v1.0 ကို
approve လုပ်ပြီးပြီ။

**Next step:** Open decisions OD-01..OD-13 ကို ဆုံးဖြတ်ပါ
(`docs/COSMATIC-OPEN-DECISIONS.md`)။ ပြီးမှ ERD / Dictionary /
Security / Migration plan artifacts တွေ ဆက်ရေးမယ်။

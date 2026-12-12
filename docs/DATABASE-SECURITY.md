# COSMATIC — Database Security Design

> **Status:** APPROVED v1.0 — Bernard approved on 2026-12-12  
> **Date:** 2026-12-12  
> **Based on:** PRD v1.0 (APPROVED), Merged ERD v1.0 (adopted),
> Database Dictionary v1.0 (APPROVED)  
> **Implementation:** NOT authorized

## 1. လုံခြုံရေး အလွှာ ၃ လွှာ

```text
Layer 1: Application authorization (အဓိက)
Layer 2: PostgreSQL Row-Level Security (ဒုတိယ ကာကွယ်ရေး)
Layer 3: Constraints + composite FK (data integrity)
```

အလွှာတစ်ခုတည်းကို မယုံရ။ သုံးလွှာလုံး ရှိရမယ်။

## 2. Authentication

- Firebase Auth က user ကို authenticate လုပ်တယ်
- API က Firebase ID token ကို verify လုပ်ပြီး
  `user_identities (provider='firebase', provider_uid)` ကနေ
  internal `users.id` ကို ရှာတယ်
- Firebase UID ကို tenant authorization အတွက် တိုက်ရိုက် မသုံးရ
- Shop access က `shop_members` active record ရှိမှ ရတယ်
- Platform access က `platform_admins` active record ရှိမှ ရတယ်
  (shop membership နဲ့ သီးသန့်)

## 3. Application authorization

Request တိုင်းမှာ:
1. Token verify → internal user
2. Shop context ပါရင် membership + role စစ်
   (OWNER / MANAGER)
3. Subscription status စစ် (limit enforcement OD-06 ပြီးမှ)
4. Query တိုင်းမှာ `shop_id` scope ထည့်
   (client ပို့တဲ့ shop_id ကို မယုံရ — membership ကနေ ယူ)
5. Input ကို Zod နဲ့ validate
6. အရေးကြီး action တိုင်း audit log ရေး

Role စည်းမျဉ်း (အကြံပြု၊ owner review):
- OWNER: shop အကုန်၊ member စီမံ၊ subscription ကြည့်
- MANAGER: catalog/price/inventory/order/payment/finance
  နေ့စဉ် လုပ်ငန်း၊ member မစီမံရ၊ shop မပိတ်ရ

## 4. Database roles

| Role | သုံးတာ | RLS |
|---|---|---|
| `cosmatic_app` | API runtime | RLS သက်ရောက်တယ်၊ BYPASSRLS မရှိ |
| `cosmatic_migrator` | Migration သာ | DDL လုပ်ရ၊ runtime မှာ မသုံး |
| `cosmatic_readonly` | Report/debug | SELECT သာ၊ RLS သက်ရောက် |

- Table owner က app role မဖြစ်ရ
  (owner က RLS ကို ကျော်နိုင်လို့ FORCE ROW LEVEL SECURITY
  သုံးရင်တောင် owner ခွဲထားတာ ပိုလုံခြုံတယ်)
- Connection string / password ကို code ထဲ မထည့်ရ၊
  environment secret မှာ ထားရမယ်

## 5. RLS design

### 5.1 Session context
Transaction တိုင်းအစမှာ:
```sql
SELECT set_config('app.shop_id', $1, true);
SELECT set_config('app.user_id', $2, true);
SELECT set_config('app.is_platform_admin', $3, true);
```
`true` = transaction-local (SET LOCAL နဲ့ တူတယ်)။
Transaction ပြီးရင် context ပျောက်သွားတယ်။

⚠️ Neon pooled connection နဲ့ ဒီနည်းက အလုပ်ဖြစ်မဖြစ်
implementation အဆင့်မှာ **အမှန်တကယ် စမ်းသပ်ရမယ်**။
Pool က transaction mode မှာ SET LOCAL ကို ထိန်းနိုင်မှ
RLS ကို ယုံလို့ ရမယ်။ မစမ်းရသေးဘဲ "RLS ကာကွယ်ထားတယ်"
လို့ မပြောရ။

### 5.2 Policy ပုံစံများ

TENANT table (shop_id ပါတယ်):
```sql
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON orders
  USING (shop_id = current_setting('app.shop_id', true)::uuid)
  WITH CHECK (shop_id = current_setting('app.shop_id', true)::uuid);
```
Context မရှိရင် `current_setting(..., true)` က NULL ပြန်ပြီး
row တစ်ခုမှ မမြင်ရဘူး (fail-closed)။

GLOBAL_READ table (central catalog, currencies, plans):
```sql
CREATE POLICY global_read ON products
  FOR SELECT USING (true);
-- INSERT/UPDATE/DELETE policy မရှိရင် app role က ရေးလို့ မရ
```
Catalog ရေးတာကို platform admin flow က
သီးသန့် context (`app.is_platform_admin='true'`) နဲ့ လုပ်မယ်:
```sql
CREATE POLICY platform_write ON products
  FOR ALL
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');
```

SELF table (users):
```sql
CREATE POLICY self_access ON users
  USING (id = current_setting('app.user_id', true)::uuid);
```

PLATFORM table (user_identities, platform_admins,
system_events, idempotency_keys):
- App role ကို လိုအပ်တဲ့ operation သာ grant ပေးပြီး
  RLS policy က platform context မှာသာ ဖွင့်မယ်
- `idempotency_keys` က scope အလိုက် app က စီမံတယ်

### 5.3 Audit logs
- App role: INSERT သာ (UPDATE/DELETE grant မပေး)
- Shop user ဖတ်ခွင့်: ကိုယ့် shop ရဲ့ audit ကို OWNER သာ
  ဖတ်ခွင့် ပေးမလား owner review မှာ ဆုံးဖြတ်ရန်
- Platform audit (shop_id NULL) က platform admin သာ

### 5.4 Append-only table များ
`inventory_movements`, `price_history`,
`order_status_history`, `audit_logs`:
- App role ကို INSERT + SELECT သာ grant
- ပြင်ချင်ရင် reversal/compensating record အသစ် ထည့်ရမယ်

## 6. Composite FK (Layer 3)

Shop-owned relationship တိုင်းမှာ `(shop_id, parent_id)`
composite FK သုံးတယ် (dictionary မှာ စာရင်းပါတယ်)။
ဒါကြောင့် Shop A order က Shop B customer ကို
application bug ရှိရင်တောင် ချိတ်လို့ မရဘူး။

Cross-table invariant များ (trigger ဒါမှမဟုတ်
validated reference လိုတယ်):
- Central variant က parent central product ရဲ့ variant ဖြစ်ရမယ်
- Financial transaction direction က category နဲ့ ကိုက်ရမယ်
- Allocation/refund စုစုပေါင်း limit
  (transaction lock + aggregate check)
- Price currency = shop currency

## 7. Secrets နဲ့ sensitive data

- DB password, Firebase service account, R2 key ကို
  code/repo/log ထဲ မထည့်ရ
- Audit payload ထဲ token/password/payment secret မထည့်ရ
- Customer phone/email က PII — log ထဲ အပြည့်အစုံ မထုတ်ရ
- Error response မှာ internal DB error အသေးစိတ် မပြရ
- R2 object key က ခန့်မှန်းလို့ မရတဲ့ ပုံစံ သုံးရမယ်
  (shop image ဆိုရင် shop prefix + random)

## 8. Backup နဲ့ recovery

- Neon backup/PITR စွမ်းရည်ကို plan အစစ်နဲ့ စစ်ရမယ်
- RPO/RTO target က OD-12 (အကြံပြု: RPO 24h, RTO 4h)
- Restore ကို စမ်းသပ်ဖူးမှ backup ရှိတယ်လို့ ပြောနိုင်မယ်
- Migration မလုပ်ခင် backup/snapshot အခြေအနေ စစ်ရမယ်

## 9. Tenant isolation test စာရင်း

Implementation အဆင့်မှာ အောက်ပါ test တွေ pass မှ
tenant isolation ကို အတည်ပြုနိုင်မယ်:

- [ ] Shop A context နဲ့ Shop B order ဖတ်လို့ မရ
- [ ] Shop A context နဲ့ Shop B customer ချိတ်ပြီး order ဆောက်လို့ မရ
- [ ] Context မရှိဘဲ tenant table ဖတ်ရင် row 0 ခု
- [ ] App role က RLS bypass လုပ်လို့ မရ
- [ ] Pooled connection မှာ context က transaction အပြင် မယိုစိမ့်
- [ ] Shop user က central catalog ရေးလို့ မရ
- [ ] Audit log UPDATE/DELETE လုပ်လို့ မရ
- [ ] Inventory movement ပြင်လို့ မရ (reversal သာ)
- [ ] Allocation နှစ်ခု ပြိုင်တူလုပ်ရင် limit မကျော်
- [ ] Refund စုစုပေါင်း paid amount မကျော်

## 10. Owner review အချက်

- [x] MANAGER role ခွင့်ပြုချက် အတိုင်းအတာ
- [x] Shop OWNER က ကိုယ့် shop audit log ဖတ်ခွင့် ပေးမလား
- [x] Platform admin role သုံးမျိုး
  (super_admin / catalog_admin / support) လုံလောက်လား

## 11. နောက်အဆင့်

```text
Security review (ဒီ document)
  → DATABASE-MIGRATION-PLAN.md
  → DATABASE-REVIEW-REPORT.md
  → Owner approval
  → Implementation authorization (သီးသန့်)
```

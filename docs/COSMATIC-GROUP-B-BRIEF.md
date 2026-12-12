# COSMATIC — Group B Decision Brief

> **Date:** 2026-12-12  
> **Design package:** APPROVED (2026-12-12)  
> **Status:** Group B အားလုံး APPROVED by Bernard on 2026-12-12
> (OD-06 Trial+Basic+Pro အကြံပြုတန်ဖိုးများ အပါအဝင်)  
> **Implementation:** NOT authorized

## OD-10 Frontend framework

**အကြံပြုချက်: React + Vite + Tailwind CSS**
- JavaScript ESM stack နဲ့ ကိုက်တယ်
- Mobile-first shop UI လုပ်လို့ ရတယ်
- Static build ဖြစ်လို့ Cloudflare Pages / Firebase Hosting
  free tier မှာ တင်လို့ ရတယ် (card မလို၊ sleep မရှိ)

## OD-11 Hosting

လက်ရှိ အခြေအနေ (2026-12-12 စစ်ဆေးချက်):
- Bernard မှာ card မရှိဘူး
- Render free က 5 GB bandwidth ကုန်လို့ နှစ်ခါ suspend ဖြစ်ခဲ့ပြီ၊
  service က 15 မိနစ် idle ဆို အိပ်ပြီး wake က ~1 မိနစ် ကြာတယ်
- Railway Free က $5 usage/month၊ card မလို၊ ဒါပေမဲ့ sleep ရှိပြီး
  $5 ကုန်ရင် ရပ်တယ်
- Koyeb / Fly.io က card လိုလာပြီ
- Neon Free က card မလို၊ project တစ်ခုကို 1 GB storage

**အကြံပြုချက်:**
- Frontend: Cloudflare Pages (free, static)
- Backend API (dev/staging): Railway Free ဒါမှမဟုတ် Render Free
  — sleep/cold start ကို လက်ခံရမယ်
- Database: Neon Free ကနေ စပြီး limit နီးရင် upgrade စဉ်းစား
- Production အစစ်အတွက် free tier က မလုံလောက်နိုင်ဘူး —
  ဆိုင်တွေ အမှန်တကယ် သုံးလာရင် paid hosting ကုန်ကျစရိတ်ကို
  subscription ဈေးထဲ ထည့်စဉ်းစားရမယ်

Free tier စည်းမျဉ်းတွေ ပြောင်းတတ်လို့ deploy မလုပ်ခင်
ပြန်စစ်ရမယ်။

## OD-06 Subscription plan

တန်ဖိုး မတီထွင်ထားဘူး။ Bernard ဆုံးဖြတ်ရန် မေးခွန်းများ:
1. Plan ဘယ်နှစ်ခု ထားမလဲ (ဥပမာ Free trial + Basic + Pro?)
2. တစ်လ ဈေး ဘယ်လောက်လဲ (MMK)
3. Limit တွေ: manager အရေအတွက်၊ product အရေအတွက်၊
   order အရေအတွက်/လ
4. Trial ကာလ ဘယ်နှစ်ရက်လဲ၊ grace period ရှိမလား
5. ငွေပေးချေမှု: KBZPay/WavePay manual စစ်ဆေးတာ အတည်လား

**Bernard ရွေးချယ်မှု (2026-12-12): Trial + Basic + Pro**

အကြံပြုတန်ဖိုးများ (Bernard approve လုပ်ပြီး 2026-12-12):

| Plan | ဈေး/လ | Manager | Product | Order/လ |
|---|---|---|---|---|
| Trial (14 ရက်) | အခမဲ့ | 1 | 50 | 100 |
| Basic | 15,000 MMK | 1 | 200 | 300 |
| Pro | 30,000 MMK | 5 | အကန့်အသတ်မရှိ | အကန့်အသတ်မရှိ |

- Grace period: 7 ရက် (past_due၊ ဖတ်ရုံသာ ရမယ်)
- ငွေပေးချေမှု: KBZPay / WavePay manual စစ်ဆေး
- ဈေးနှုန်းက စတင်တန်ဖိုးသာ — ဆိုင်အစစ်နဲ့ စမ်းပြီးရင်
  ပြန်ညှိနိုင်တယ်၊ plan record မှာ သိမ်းထားလို့ code ပြင်စရာ မလို

## OD-12 Backup

**အကြံပြုချက် target: RPO 24 နာရီ၊ RTO 4 နာရီ**
- Neon plan အစစ်ရဲ့ backup/PITR retention ကို
  account ဆောက်ပြီးမှ စစ်အတည်ပြုရမယ်
- Restore စမ်းသပ်ချက်ကို DB-09 gate မှာ ထည့်ထားပြီး
- Production data ရှိလာရင် backup ကို
  Neon အပြင် သီးသန့် export ထားဖို့ စဉ်းစားရမယ်

## ဆုံးဖြတ်ပြီးရင်

```text
Group B approve
  → Implementation authorization (သီးသန့်, scope သတ်မှတ်)
  → Repo ဆောက် + DB-01 စတင်
```

Group B မဆုံးဖြတ်ဘဲ DB-01..DB-06 design အရ
implementation စလို့ ရပေမဲ့ frontend/hosting မသိရင်
app structure ဆုံးဖြတ်ရ ခက်တယ်။ အရင် ဆုံးဖြတ်တာ အကြံပြုတယ်။

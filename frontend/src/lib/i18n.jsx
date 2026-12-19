import { createContext, useContext, useEffect, useState } from 'react';
import { IconGlobe } from '../components/icons.jsx';

/**
 * Lightweight i18n: dictionary keyed by the Burmese source string.
 * t('ပင်မ') -> 'Overview' in English, 'ပင်မ' in Myanmar.
 * Missing keys fall back to the Burmese string, so untranslated
 * copy degrades gracefully instead of breaking.
 */
export const EN = {
  // Nav / layout
  'ပင်မ': 'Overview', 'ပစ္စည်း': 'Products', 'အော်ဒါ': 'Orders',
  'AI အကူ': 'AI Assistant', 'နောက်ထပ်': 'More', 'ဝယ်သူ': 'Customers',
  'ငွေစာရင်း': 'Finance', 'ဆိုင် setting': 'Shop settings',
  'ထွက်': 'Log out', 'ဆိုင်များ': 'Shops', 'ကျွန်တော့်ဆိုင်များ': 'My shops',
  'သင့်ဆိုင် တိုးတက်လာနေပါတယ်။': 'Your shop is growing.',
  'လက်ရှိ Plan': 'Current plan', 'Plan နဲ့ limit အသုံးပြုမှု': 'Plan & usage limits',
  'Limit အသုံးပြုမှု': 'Usage limits', 'Subscription မရှိပါ': 'No subscription',
  'အကန့်အသတ်မရှိ': 'Unlimited', 'ပိုင်ရှင်': 'Shop owner',
  // Dashboard
  'ယနေ့ ဆိုင်အခြေအနေကို တစ်ချက်ကြည့်ပါ': "Here's what's happening at your shop today.",
  'အရောင်း အကျဉ်း': 'Sales overview', 'အရောင်း chart': 'Sales chart',
  'နောက်ဆုံး အော်ဒါများ': 'Recent orders', 'Stock သတိပေးချက်': 'Inventory alerts',
  'Stock နည်းတဲ့ ပစ္စည်း မရှိပါ': 'No low-stock products',
  'အော်ဒါ အခြေအနေ': 'Order status', 'အော်ဒါ စုစုပေါင်း': 'Total orders',
  'ဒီလ Order': 'Orders this month',
  'နမူနာပစ္စည်းများဖြင့် စတင်ပါ': 'Start with sample products',
  'နမူနာပစ္စည်းများ ထည့်ပြီးပြီ': 'Sample products added',
  // Products / inventory
  'ပစ္စည်းများ': 'Products', 'ပစ္စည်း စုစုပေါင်း': 'Total products',
  'ကိုယ်ပိုင်ပစ္စည်း': 'Custom products', 'ကိုယ်ပိုင်ပစ္စည်း ထည့်မယ်': 'Add custom product',
  'ပစ္စည်း ထည့်မယ်': 'Add product', '+ ထည့်မယ်': '+ Add product',
  'ထည့်မယ်': 'Add', 'ထည့်ပြီးပြီ': 'Added',
  'ပစ္စည်း ရှာမယ်…': 'Search products…', 'ပစ္စည်းနာမည်': 'Product name',
  'ပစ္စည်း ရွေးပါ': 'Select a product', 'ဈေးနှုန်း': 'Price',
  'ဈေးသတ်မှတ်': 'Set price', 'ဈေးနှုန်း မမှန်ပါ': 'Invalid price',
  'Stock အရေအတွက်': 'Stock quantity', 'Stock အခြေအနေ': 'Stock status',
  'Stock ကုန်': 'Out of stock', 'stock ကုန်': 'Out of stock',
  'stock ရှိတဲ့ ပစ္စည်း': 'In-stock products', 'stock လုံလောက်တယ်': 'Healthy',
  'stock ၁–၅ ခု': '1–5 in stock', 'stock ၅ ခု နှင့် အောက်': 'Low stock items',
  'Stock အရေအတွက် မမှန်ပါ': 'Invalid stock quantity',
  'လက်ကျန်': 'Stock', 'variant စုစုပေါင်း': 'Total variants',
  'ပစ္စည်း မရှိသေးပါ — နမူနာပစ္စည်းများဖြင့် စမ်းကြည့်ပါ': 'No products yet — try the sample products',
  'ရှာတွေ့တဲ့ ပစ္စည်း မရှိပါ': 'No products found',
  'ရှာတွေ့တဲ့ ပစ္စည်း မရှိသေးပါ — အောက်က ကိုယ်ပိုင်ပစ္စည်း ထည့်နိုင်ပါတယ်': 'No products found — add a custom product below',
  'ပစ္စည်းစာရင်းမှ ထည့်မယ်': 'Add from catalog',
  'ဆိုင်ပစ္စည်း စာရင်းနဲ့ stock': 'Manage central catalog selections and shop-specific products.',
  'ပစ္စည်း လက်ကျန် နဲ့ အဝင်/အထွက်': 'Stock levels and movements',
  'ပစ္စည်း လက်ကျန်နဲ့ အဝင်/အထွက်': 'Stock levels and movements',
  'Stock အဝင်/အထွက်': 'Stock movement', 'အစပြု stock (+)': 'Opening stock (+)',
  'ဝယ်ထည့် (+)': 'Purchase in (+)', 'ရောင်း (−)': 'Sale (−)',
  'ပြန်အပ် (+)': 'Return (+)', 'ညှိခြင်း (+/−)': 'Adjustment (+/−)',
  'အရေအတွက် (ညှိခြင်းဆို အနှုတ်လည်း ထည့်နိုင်)': 'Quantity (negative allowed for adjustment)',
  'Variant မရှိသေးပါ — ပစ္စည်းနဲ့ ဈေးနှုန်း အရင် ထည့်ပါ': 'No variant yet — add the product and price first',
  'Variant မရှိသေးပါ — ပစ္စည်းအရင် ထည့်ပါ': 'No variant yet — add the product first',
  'Variant နဲ့ အရေအတွက် (0 မဟုတ်) ထည့်ပါ': 'Enter a variant and a non-zero quantity',
  'အရွယ်အစား / Variant (ဥပမာ 50ml)': 'Size / Variant (e.g. 50ml)',
  'SKU (မထည့်လည်းရ)': 'SKU (optional)',
  'Category (မရွေးလည်းရ)': 'Category (optional)',
  'Category ထည့်မယ်': 'Add category', 'Category အသစ်': 'New category',
  'အမျိုးအစား': 'Category', 'အမျိုးအစား အားလုံး': 'All categories',
  'မျက်နှာသစ် (Cleanser)': 'Cleanser', 'စီရမ် (Serum)': 'Serum',
  'အစိုဓာတ်ခရင်မ် (Moisturizer)': 'Moisturizer',
  'နေကာခရင်မ် (Sunscreen)': 'Sunscreen', 'မိတ်ကပ် (Makeup)': 'Makeup',
  'အခြား': 'Other', 'ပုံ URL (မထည့်လည်းရ)': 'Image URL (optional)',
  'သင့်တော်တဲ့ အသားအရေ': 'Suitable skin types',
  'အဓိကပါဝင်ပစ္စည်း (ကော်မာခွဲ၍ ရေးပါ)': 'Key ingredients (comma separated)',
  'အသုံးပြုနည်း (မထည့်လည်းရ)': 'How to use (optional)',
  'သတိပြုရန် (မထည့်လည်းရ)': 'Warnings (optional)',
  'အဆီပြန်': 'Oily', 'ခြောက်': 'Dry', 'ပေါင်းစပ်': 'Combination',
  'ထိခိုက်လွယ်': 'Sensitive', 'ပုံမှန်': 'Normal',
  'ဝက်ခြံ': 'Acne', 'အမဲစက်': 'Dark spots', 'အရေးအကြောင်း': 'Wrinkles',
  'ချွေးပေါက်': 'Pores', 'အစိုဓာတ်': 'Hydration', 'ကြည်လင်': 'Brightening',
  'နေကာ': 'Sun protection',
  // Orders
  'အော်ဒါများ': 'Orders', 'Order စာရင်း': 'Orders',
  'အော်ဒါ စာရင်းနဲ့ ငွေပေးချေမှု': 'Orders and payments',
  'Order အသစ်': 'New order', 'Order ဆောက်မယ်': 'Create order',
  'Order အသစ် (မူကြမ်း)': 'New order (draft)',
  'Order မရှိသေးပါ': 'No orders yet', 'အော်ဒါ မရှိသေးပါ': 'No orders yet',
  'Order ID နဲ့ ရှာမယ်': 'Search by Order ID',
  'Order နံပါတ် / ဝယ်သူ ရှာမယ်…': 'Search order number / customer…',
  'ဖွင့်မယ်': 'Open', 'အားလုံး': 'All orders', 'မူကြမ်း': 'Draft',
  'အတည်ပြုပြီး': 'Confirmed', 'ပြီးဆုံး': 'Completed', 'ပယ်ဖျက်': 'Cancelled',
  'ပယ်ဖျက်ရသည့် အကြောင်းရင်း': 'Cancellation reason',
  'ပေးပြီး': 'Paid', 'တစ်စိတ်တစ်ပိုင်း ပေးပြီး': 'Partially paid',
  'မပေးရသေး': 'Unpaid', 'ငွေသား': 'Cash', 'နည်းလမ်း': 'Method',
  'ငွေပေးချေမှု မှတ်တမ်းတင် + ခွဲဝေ': 'Record & allocate payment',
  'ငွေပေးချေမှု မှတ်ပြီးပြီ': 'Payment recorded',
  'ငွေပြန်အမ်း (Refund)': 'Refund', 'Refund မှတ်မယ်': 'Record refund',
  'Refund မှတ်ပြီးပြီ': 'Refund recorded',
  'Refund က ဆိုင်ပိုင်ရှင် (OWNER) ပဲ လုပ်လို့ရတယ်။': 'Only the shop owner can record refunds.',
  'Discount မမှန်ပါ': 'Invalid discount', 'မှတ်ချက်': 'Note',
  'အကြောင်းရင်း': 'Reason', 'Plan အသစ် မဆောက်နိုင်ပါ — ရှိပြီးသား plan ကို ပြင်ပါ': 'New plans cannot be created here — edit an existing plan', 'ပမာဏ မမှန်ပါ': 'Invalid amount',
  // Customers / finance
  'ဝယ်သူများ': 'Customers', 'ဝယ်သူစာရင်း': 'Customers',
  'ဆိုင်ဝယ်သူ စာရင်း': 'Shop customers', 'ဝယ်သူ စုစုပေါင်း': 'Total customers',
  'ဝယ်သူ အသစ်': 'New customer', 'ဝယ်သူ မရှိသေးပါ': 'No customers yet',
  'ဝယ်သူ မရွေးထား': 'No customer selected',
  'ဝယ်သူ (မရွေးလည်းရ)': 'Customer (optional)',
  'ဝယ်သူ စာရင်း ကြည့်ရန် / ထည့်ရန်': 'View / add customers',
  'ဖုန်းနံပါတ် ရှိသူ': 'With phone number', 'ဖုန်း': 'Phone',
  'ဝင်ငွေ': 'Income', 'ထွက်ငွေ': 'Expense',
  'ဝင်ငွေ / ထွက်ငွေ မှတ်တမ်း': 'Income / expense records',
  'မှတ်တမ်း အသစ်': 'New record', 'မှတ်တမ်းများ': 'Records',
  'မှတ်တမ်း မရှိသေးပါ': 'No records yet', 'မှတ်တမ်းတင်မယ်': 'Record',
  'မှတ်မယ်': 'Save', 'မှတ်ပြီးပြီ': 'Saved', 'ရည်ရွယ်ချက်': 'Purpose',
  'ဖော်ပြချက်': 'Description',
  // Shops / login
  'ဆိုင် မရှိသေးပါ — အောက်မှာ ဆိုင်အသစ် ဆောက်ပါ': 'No shop yet — create your first shop below',
  'ဆိုင်အသစ် ဆောက်မယ်': 'Create a new shop', 'ဆိုင်နာမည်': 'Shop name',
  'ငွေကြေး (နောက်မှ ပြောင်းလို့မရပါ)': 'Currency (cannot be changed later)',
  'Slug (အင်္ဂလိပ်စာလုံးသေး၊ ဂဏန်း၊ - သာ)': 'Slug (lowercase letters, numbers, - only)',
  'ဆောက်မယ် (Trial ၁၄ ရက် အခမဲ့)': 'Create shop (14-day free trial)',
  'ဆိုင်စီမံခန့်ခွဲမှု စနစ်': 'Shop management system',
  'ဝင်မယ်': 'Log in', 'အကောင့်ဖွင့်မယ်': 'Create account',
  'အကောင့် မရှိသေးဘူးလား?': "Don't have an account?",
  'အကောင့် ရှိပြီးသားလား?': 'Already have an account?',
  'ဝင်ရောက်မှု မရသေးပါ': 'Sign-in is not available yet',
  'နာမည်': 'Name', '(အမည်မရှိ)': '(No name)', 'မရွေးထား': 'Not selected',
  'ရွေးပါ': 'Select', 'သိမ်းမယ်': 'Save changes', 'သိမ်းပြီးပြီ': 'Saved',
  'ပြီးပြီ': 'Done', 'ခဏစောင့်ပါ…': 'Loading…',
  'အမှားဖြစ်သွားတယ်': 'Something went wrong',
  // Assistant
  'စကားပြောခန်း': 'Conversation', 'မေးမယ်': 'Ask assistant',
  'ဆိုင်မှာရှိတဲ့ ပစ္စည်းနဲ့ ဈေးနှုန်းအတိုင်း အကြံပေးပါတယ်':
    'Recommends from your shop products and prices',
  'ဝက်ခြံအတွက် ၃ သောင်းအောက်': 'For acne, under 30,000',
  'အဆီပြန်အသားအရေအတွက်': 'For oily skin',
  'ထိခိုက်လွယ်အသားအရေအတွက်': 'For sensitive skin',
  'နေကာခရင်မ်': 'Sunscreen', 'အမဲစက်အတွက် စီရမ်': 'Serum for dark spots',
  'ဥပမာ — ဝက်ခြံအတွက် ၃ သောင်းအောက်': 'Ask about products, skin type or budget…',
  'ရှာနေပါတယ်…': 'Searching…',
  // Added after page audit
  'ကျန်': 'Remaining', 'ငွေပေးချေမှု': 'Payment', 'စုစုပေါင်း': 'Total',
  'ထပ်ကြည့်မယ်': 'Load more', 'ပစ္စည်း ထပ်ထည့်': 'Add another product',
  'ပမာဏ': 'Amount', 'ပယ်ဖျက်မယ်': 'Cancel order',
  'ပြီးဆုံးအောင် လုပ်မယ်': 'Mark as completed', 'လျှော့ဈေး': 'Discount',
  'အခြေအနေ': 'Status', 'အတည်ပြု (stock နုတ်မယ်)': 'Confirm (deduct stock)',
  'အကြံပြုထားသော မေးခွန်းများ': 'Suggested prompts',
  'မင်္ဂလာပါ။ အသားအရေအမျိုးအစား၊ စိုးရိမ်ချက် (ဝက်ခြံ၊ အမဲစက်…) နဲ့ ဘတ်ဂျက် ပြောပြရင် ဆိုင်မှာရှိတဲ့ ပစ္စည်းထဲက ရွေးပေးပါမယ်။':
    'Hello. Tell me your skin type, concern (acne, dark spots…) and budget, and I will pick from the products in this shop.',
  'အကြံပေးချက်များသည် ဆိုင်ပစ္စည်းအချက်အလက်အပေါ် အခြေခံပြီး ဆေးကုသမှု အစားထိုး မဟုတ်ပါ။':
    'Recommendations are based on shop product data and are not a substitute for medical advice.',
  'ရောင်းချနေ': 'Active', 'Stock နည်း': 'Low stock', 'ကိုယ်ပိုင်': 'Custom',
  'ဆိုင်ထဲ ထည့်မယ်': 'Add to shop', 'ဥပမာ 18500': 'e.g. 18500',
  'ဝယ်သူ ရှာမယ်…': 'Search customers…',
  'ရှာတွေ့တဲ့ ဝယ်သူ မရှိပါ': 'No customers found',
  'ဝင်ငွေ စုစုပေါင်း': 'Total income', 'ထွက်ငွေ စုစုပေါင်း': 'Total expense',
  'လက်ကျန်ငွေ': 'Balance', 'ဝင်ငွေ − ထွက်ငွေ': 'Income − expense',
  'မင်္ဂလာပါ': 'Welcome', 'စုစုပေါင်း အရောင်း': 'Total sales',
  'ပျမ်းမျှ အော်ဒါ တန်ဖိုး': 'Avg. order value',
  'Stock နည်းတဲ့ ပစ္စည်းများ': 'Low stock items',
  'Plan စီမံမယ်': 'Manage plan',
  'Subscription က read-only ဖြစ်နေတယ်': 'Your subscription is read-only',
  'ကြည့်လို့ပဲရမယ်၊ ပြင်လို့မရပါ။ Subscription စာမျက်နှာမှာ အသေးစိတ် ကြည့်ပါ။':
    'You can view but not edit. See the Subscription page for details.',
  'နမူနာပစ္စည်းများ ထည့်မယ်': 'Add sample products',
  'ပစ္စည်း မရှိသေးပါ — နမူနာ ၁၂ မျိုး ထည့်ပြီး စမ်းကြည့်ပါ။':
    'No products yet — add 12 sample products to try it out.',
  'အသေးစိတ်': 'Details', 'Read-only အခြေအနေ': 'Read-only mode',
  'ငွေပေးချေမှု အတည်ပြုပြီးမှ ပြန်ပြင်လို့ရမယ်။':
    'Editing resumes once payment is confirmed.',
  'လ': 'month', 'သက်တမ်း': 'Period', 'Grace ကုန်မည့်ရက်': 'Grace period ends',
  'Plan ပြောင်းရန် ဆိုင်ပိုင်ရှင်က KBZPay/WavePay ဖြင့် ပေးချေပြီး အတည်ပြုပေးပါမည်။ Trial ၁၄ ရက် အခမဲ့ · Basic 15,000 MMK/လ · Pro 30,000 MMK/လ။':
    'To change plans, the shop owner pays via KBZPay/WavePay and we confirm it. Trial: 14 days free · Basic 15,000 MMK/month · Pro 30,000 MMK/month.',
  'စနစ် ပြင်ဆင်နေဆဲ ဖြစ်ပါတယ်။ ခဏနေ ပြန်ကြိုးစားပါ၊ မရသေးရင် ဆိုင်ပိုင်ရှင်ကို ဆက်သွယ်ပါ။':
    'The system is being set up. Please try again shortly, or contact the shop owner.',
  'စမ်းသပ်ဝင်ရောက်မှု': 'Test sign-in',
  'စမ်းသပ်အကောင့်ဖြင့် ဝင်မယ်': 'Sign in with test account',
  'ဆိုင်နာမည် မြန်မာလိုဆိုရင် အလိုအလျောက် ဖြည့်ပေးမယ် — ကိုယ်ကြိုက်သလို ပြင်လို့ရတယ်':
    'If the shop name is in Myanmar, this is filled in automatically — edit it if you like',
  'ပြန်ကြိုးစားမယ်': 'Try again',
  // Phase 2A: public storefront / checkout / advisor
  'ဈေးခြင်း': 'Cart', 'ခြင်းထဲ ထည့်မယ်': 'Add to cart',
  'ခြင်းထဲမှာ': 'In cart', 'စာမျက်နှာ': 'Page',
  'အရင်': 'Previous', 'နောက်': 'Next',
  'ဆိုင် မတွေ့ပါ': 'Shop not found',
  'ဒီဆိုင် လင့်ခ် မမှန်ပါ သို့မဟုတ် ဆိုင် မရှိတော့ပါ။':
    'This shop link is incorrect or the shop no longer exists.',
  'ဈေးခြင်း ဗလာ ဖြစ်နေပါတယ်': 'Your cart is empty',
  'ငွေချေရန် ဆက်သွားမယ်': 'Proceed to checkout',
  'ဆက်ဝယ်မယ်': 'Continue shopping', 'ဖယ်မယ်': 'Remove',
  'ပိတ်မယ်': 'Close',
  'အော်ဒါ အချက်အလက်': 'Checkout',
  'ဆိုင်သို့ ပြန်သွားမယ်': 'Back to shop',
  'ဝယ်သူ အမည်': 'Customer name', 'ဖုန်းနံပါတ်': 'Phone number',
  'ပို့ဆောင်မည့် လိပ်စာ': 'Shipping address',
  'မှတ်ချက် (မထည့်လည်းရ)': 'Note (optional)',
  'ငွေပေးချေနည်း': 'Payment method',
  'ပစ္စည်းရောက်မှ ငွေချေ (COD)': 'Cash on delivery (COD)',
  'ငွေလွှဲရန် အကောင့်': 'Account to transfer to',
  'အကောင့်အမည်': 'Account name',
  'ကူးမယ်': 'Copy', 'ကူးပြီးပြီ': 'Copied',
  'ငွေလွှဲ slip ပုံ တင်မယ်': 'Upload payment slip',
  'ငွေလွှဲ slip': 'Payment slip',
  'slip ပုံ ရွေးပါ': 'Choose slip image',
  'slip ပြန်ရွေးမယ်': 'Change slip',
  'ဒီနည်းလမ်းအတွက် ဆိုင်က အကောင့် မသတ်မှတ်ရသေးပါ':
    'The shop has not set up an account for this payment method yet',
  'အော်ဒါ တင်မယ်': 'Place order',
  'အော်ဒါ တင်နေပါတယ်…': 'Placing order…',
  'ကျေးဇူးတင်ပါတယ်': 'Thank you',
  'အော်ဒါ ရရှိပြီးပါပြီ': 'Your order has been received',
  'အော်ဒါ နံပါတ်': 'Order number',
  'ဆိုင်က ငွေလွှဲ slip ကို စစ်ဆေးပြီး အတည်ပြုပေးပါမယ်။':
    'The shop will verify your payment slip and confirm the order.',
  'ဆိုင်က အော်ဒါကို အတည်ပြုပြီး ဆက်သွယ်ပေးပါမယ်။':
    'The shop will confirm your order and contact you.',
  'အမည် ထည့်ပါ': 'Enter your name',
  'ဖုန်းနံပါတ် မှန်မှန် ထည့်ပါ': 'Enter a valid phone number',
  'လိပ်စာ ထည့်ပါ': 'Enter your shipping address',
  'ငွေလွှဲ slip ပုံ တင်ပါ': 'Please upload the payment slip',
  'ပုံ ဖိုင် ရွေးပါ': 'Please choose an image file',
  'slip ပုံ ဖတ်လို့မရပါ': 'Could not read the slip image',
  'ခြင်းထဲမှာ ပစ္စည်း မရှိပါ': 'Your cart is empty',
  'AI အကြံပေး': 'AI advisor',
  // Phase 2A: owner orders
  'ငွေလွှဲ စစ်ဆေးဆဲ': 'Pending verification',
  'ပို့ဆောင်ဆဲ': 'Delivering',
  'ငွေလွှဲ အတည်ပြုမယ်': 'Confirm payment',
  'ပို့ဆောင်ဆဲ အဖြစ် မှတ်မယ်': 'Mark as delivering',
  'ဝယ်သူ အချက်အလက်': 'Customer details',
  'ငွေလွှဲ slip ကြည့်မယ်': 'View payment slip',
  'ပယ်ဖျက်ရသည့် အကြောင်းရင်း (မထည့်လည်းရ)': 'Cancellation reason (optional)',
  'Order နံပါတ် / ဝယ်သူ / ဖုန်း ရှာမယ်…': 'Search order number / customer / phone…',
  // Phase 2A: storefront settings
  'ဆိုင် လင့်ခ် နဲ့ ငွေလွှဲ': 'Storefront & payments',
  'အများပြည်သူ ဆိုင်စာမျက်နှာနဲ့ KBZPay/WavePay':
    'Public storefront and KBZPay/WavePay accounts',
  'ဝယ်သူတွေ ဝင်ကြည့်ပြီး အော်ဒါတင်နိုင်တဲ့ ဆိုင်စာမျက်နှာ':
    'The public page where customers browse and place orders',
  'ဆိုင် လင့်ခ်': 'Storefront link',
  'လင့်ခ် ဖွင့်မယ်': 'Open link',
  'Slug ပြောင်းမယ်': 'Change slug',
  'Slug က အင်္ဂလိပ်စာလုံးသေး၊ ဂဏန်း၊ - သာ ဖြစ်ရမယ်':
    'Slug must be lowercase letters, numbers and - only',
  'ငွေလွှဲ အကောင့်များ': 'Payment accounts',
  'ဝယ်သူက ငွေလွှဲရမည့် အကောင့် အမည် နဲ့ ဖုန်း':
    'The account name and phone customers transfer money to',
  'အမည် နဲ့ ဖုန်း နှစ်ခုလုံး ထည့်ပါ သို့မဟုတ် နှစ်ခုလုံး ဗလာထားပါ':
    'Enter both name and phone, or leave both blank',
  'ဆိုင်ပိုင်ရှင် (OWNER) ပဲ ပြင်လို့ရပါတယ်': 'Only the shop owner can edit this',
  // Auth / account / members / platform (first-party cookie auth)
  'ခွင့်ပြုချက် မရှိပါ': 'Permission denied',
  'Password မေ့သွားလား?': 'Forgot your password?',
  'Email အတည်ပြုပါ': 'Verify your email',
  'အတည်ပြုလင့်ခ်ကို သင့် email သို့ ပို့ထားပါတယ်။ Inbox မှာ စစ်ပြီး လင့်ခ်ကို နှိပ်ပေးပါ။':
    'We sent a verification link to your email. Check your inbox and tap the link.',
  'ဆိုင်များသို့ သွားမယ်': 'Go to my shops',
  'Password နှစ်ခု မတူပါ': 'Passwords do not match',
  'အမည် (မထည့်လည်းရ)': 'Name (optional)',
  'Password ထပ်ထည့်ပါ': 'Repeat password',
  'Password ပြန်သတ်မှတ်မယ်': 'Reset password',
  'ဒီ email နဲ့ အကောင့်ရှိရင် password ပြန်သတ်မှတ်လင့်ခ် ပို့ပေးပါမယ်။ Inbox မှာ စစ်ပေးပါ။':
    'If an account exists for this email, we will send a password reset link. Check your inbox.',
  'လင့်ခ် ပို့မယ်': 'Send link',
  'Password အသစ် သတ်မှတ်မယ်': 'Set a new password',
  'လင့်ခ် မမှန်ပါ — token မပါပါ': 'Invalid link — missing token',
  'လင့်ခ် အသစ် တောင်းမယ်': 'Request a new link',
  'Password ပြောင်းပြီးပြီ။ အသစ်နဲ့ ပြန်ဝင်ပေးပါ။': 'Password changed. Please log in with the new one.',
  'Password အသစ်': 'New password',
  'Email အတည်ပြုပြီးပြီ': 'Email verified',
  'အတည်ပြုလင့်ခ် ထပ်ပို့ပြီးပြီ': 'Verification link sent again',
  'အတည်ပြုလင့်ခ် ထပ်ပို့မယ်': 'Resend verification link',
  'Email အတည်ပြုရန် လိုအပ်ပါတယ်': 'Email verification required',
  'ဝင်ရောက်မှု သက်တမ်းကုန်သွားပြီ၊ ပြန်ဝင်ပေးပါ': 'Your session expired, please log in again',
  'အကောင့်': 'Account',
  'ကိုယ်ရေးအချက်အလက်': 'Profile',
  'ကိုယ်ရေးအချက်အလက်၊ password နဲ့ စက်များ': 'Profile, password and devices',
  'အတည်မပြုရသေး': 'Not verified',
  'အမည်': 'Name',
  'Password ပြောင်းမယ်': 'Change password',
  'Password ပြောင်းပြီးပြီ': 'Password changed',
  'လက်ရှိ Password': 'Current password',
  'ပြောင်းမယ်': 'Change',
  'ဝင်ထားတဲ့ စက်များ': 'Signed-in devices',
  'Session မရှိပါ': 'No sessions',
  'စက်': 'Device',
  'လက်ရှိစက်': 'This device',
  'ဒီ session ကို ပိတ်မှာ သေချာလား?': 'Revoke this session?',
  'ပိတ်ပြီးပြီ': 'Revoked',
  'ဆိုင်အဖွဲ့ဝင်များ': 'Shop members',
  'အဖွဲ့ဝင်များ နဲ့ ခွင့်ပြုချက်များ': 'Members and permissions',
  'အဖွဲ့ဝင်စာရင်းကို ဆိုင်ပိုင်ရှင်သာ ကြည့်နိုင်ပါတယ်': 'Only the shop owner can view the member list',
  'အဖွဲ့ဝင်များ': 'Members',
  'အဖွဲ့ဝင် မရှိသေးပါ': 'No members yet',
  'အခန်းကဏ္ဍ': 'Role',
  'ဒီအဖွဲ့ဝင်ကို ဖယ်မှာ သေချာလား?': 'Remove this member?',
  'ဖယ်ပြီးပြီ': 'Removed',
  'အဖွဲ့ဝင် ထည့်/ပြင်/ဖယ်တာကို ဆိုင်ပိုင်ရှင်သာ လုပ်နိုင်ပါတယ်':
    'Only the shop owner can add, edit or remove members',
  'ဖိတ်ခေါ်ထားဆဲ': 'Pending invites',
  'စောင့်ဆိုင်းဆဲ': 'Pending',
  'အဖွဲ့ဝင် ဖိတ်ခေါ်မယ်': 'Invite a member',
  'ဖိတ်ခေါ်မှု ပို့ပြီးပြီ': 'Invitation sent',
  'ဖိတ်ခေါ်မယ်': 'Send invite',
  'ဖိတ်ခေါ်မှု လက်ခံမယ်': 'Accept invitation',
  'ဖိတ်ခေါ်မှု လက်ခံရန် အရင် ဝင်ပေးပါ': 'Log in first to accept the invitation',
  'ဖိတ်ခေါ်မှု လက်ခံပြီးပြီ': 'Invitation accepted',
  // Platform admin
  'Platform စီမံခန့်ခွဲမှု': 'Platform admin',
  'ဆိုင်များ၊ catalog၊ plan နဲ့ invoice များ': 'Shops, catalog, plans and invoices',
  'ဒီအပိုင်းကို platform admin သာ သုံးနိုင်ပါတယ်': 'Only platform admins can use this area',
  'အကျဉ်း': 'Overview',
  'Platform အခြေအနေ': 'Platform status',
  'အသုံးပြုသူများ': 'Users',
  'မပေးရသေးတဲ့ invoice': 'Open invoices',
  'အချက်အလက် မရှိသေးပါ': 'No data yet',
  'ဆိုင် အခြေအနေ စီမံမယ်': 'Manage shop status',
  'ဆိုင် ရှာမယ်…': 'Search shops…',
  'Category များ': 'Categories',
  'Brand များ': 'Brands',
  'ပါဝင်ပစ္စည်းများ': 'Ingredients',
  'အလယ်ပစ္စည်းစာရင်း စီမံမယ်': 'Manage the central catalog',
  'အသစ် ထည့်မယ်': 'Add new',
  'ပြင်မယ်': 'Edit',
  'ဖျက်မယ်': 'Delete',
  'ဖျက်ပြီးပြီ': 'Deleted',
  'ဖျက်မှာ သေချာလား?': 'Delete this?',
  'မပြင်တော့ပါ': 'Cancel edit',
  'Plan များ': 'Plans',
  'Subscription plan များ စီမံမယ်': 'Manage subscription plans',
  'Plan မရှိသေးပါ': 'No plans yet',
  'Plan အသစ်': 'New plan',
  'ငွေကြေး': 'Currency',
  'Subscription များ': 'Subscriptions',
  'ဆိုင်တိုင်းရဲ့ subscription': 'Subscription for every shop',
  'Subscription မရှိသေးပါ': 'No subscriptions yet',
  'ဆိုင်ကို plan သတ်မှတ်မယ်': 'Assign a plan to a shop',
  'ဆိုင်': 'Shop',
  'သတ်မှတ်မယ်': 'Assign',
  'Invoice များ': 'Invoices',
  'Invoice မရှိသေးပါ': 'No invoices yet',
  'Invoice အသစ်': 'New invoice',
  'Subscription invoice နဲ့ ငွေပေးချေမှု': 'Subscription invoices and payments',
  'ငွေပေးချေမှု မှတ်မယ်': 'Record payment',
  'အကိုးအကား (reference)': 'Reference',
  'Audit မှတ်တမ်း': 'Audit log',
  'Platform လုပ်ဆောင်ချက်များ': 'Platform actions',
  'ရှာမယ်…': 'Search…',
  'Authenticator app ဖြင့် နှစ်ဆင့် အတည်ပြုမှု': 'Two-step verification with an authenticator app',
  'MFA သတ်မှတ်မယ်': 'Set up MFA',
  'MFA အတည်ပြုပြီးပြီ': 'MFA verified',
  'Authenticator app (ဥပမာ Google Authenticator) နဲ့ ချိတ်ဆက်ပြီး ကုဒ် ၆ လုံး ထည့်ပေးပါ။':
    'Connect an authenticator app (e.g. Google Authenticator) and enter the 6-digit code.',
  'MFA စတင်သတ်မှတ်မယ်': 'Start MFA setup',
  'Secret key ကို authenticator app မှာ ထည့်ပါ': 'Enter this secret key in your authenticator app',
  'Server က secret မပို့ပါ — ပြန်ကြိုးစားပါ': 'The server did not return a secret — please try again',
  'ကုဒ် ၆ လုံး': '6-digit code',
  'အတည်ပြုမယ်': 'Verify',
  // Customers / addresses
  'လိပ်စာများ': 'Addresses',
  'လိပ်စာ မရှိသေးပါ': 'No addresses yet',
  'လိပ်စာ': 'Address',
  'ပုံသေ': 'Default',
  'ဒီလိပ်စာကို ဖျက်မှာ သေချာလား?': 'Delete this address?',
  'အမည်တပ် (ဥပမာ အိမ်)': 'Label (e.g. Home)',
  'လက်ခံသူ အမည်': 'Recipient name',
  'မြို့': 'City',
  'တိုင်း / ပြည်နယ်': 'Region / State',
  'စာတိုက်ကုဒ်': 'Postal code',
  'ပုံသေ လိပ်စာ အဖြစ် သတ်မှတ်မယ်': 'Set as default address',
  'လိပ်စာ ထည့်မယ်': 'Add address',
  // Finance report
  'ငွေစာရင်း အစီရင်ခံစာ': 'Finance report',
  'စတင်ရက်': 'From',
  'ပြီးဆုံးရက်': 'To',
  'ကြည့်မယ်': 'View',
  'ဒီကာလအတွက် အချက်အလက် မရှိသေးပါ': 'No data for this period yet',
  'ကိုယ်တိုင် မှတ်ထားတဲ့ ဝင်ငွေ/ထွက်ငွေသာ ဖြစ်ပြီး အော်ဒါ ငွေပေးချေမှုနဲ့ မရောပါ။':
    'Manually recorded income/expense only — kept separate from order payments.',
  // AI settings
  'AI setting နဲ့ အသုံးပြုမှု': 'AI settings & usage',
  'ဖွင့်ထားတယ်': 'Enabled',
  'ပိတ်ထားတယ်': 'Disabled',
  'AI provider မသတ်မှတ်ရသေးပါ': 'AI provider not configured',
  'AI provider မသတ်မှတ်ရသေးလို့ အခုအကြံပေးချက်တွေက ဆိုင်ပစ္စည်းစာရင်းအပေါ် အခြေခံတဲ့ ပုံမှန်ရှာဖွေမှုသာ ဖြစ်ပါတယ်။':
    'No AI provider is configured yet, so recommendations below are a plain search over your shop catalog.',
  'ဒီလ အသုံးပြုမှု': 'Usage this month',
  'AI အကူ ဖွင့်ထားမယ်': 'Enable AI assistant',
  'provider သတ်မှတ်ပြီးမှ ဖွင့်လို့ရမယ်': 'available once a provider is configured',
  // Orders: fulfillment vs payment
  'ပို့ဆောင်မှု': 'Fulfillment',
  'COD အော်ဒါ — slip စစ်ဆေးရန် မလိုပါ၊ ပစ္စည်းရောက်မှ ငွေကောက်ခံပါ။':
    'COD order — no slip to verify; collect payment on delivery.',
  'အော်ဒါ အတည်ပြုမယ်': 'Confirm order',
  'ငွေပေးချေမှု စောင့်ဆိုင်းဆဲ': 'Payment pending',
  'ငွေပြန်အမ်းပြီး': 'Refunded',
  'တစ်စိတ်တစ်ပိုင်း ပြန်အမ်းပြီး': 'Partially refunded',
  'ငွေပေးချေမှု မအောင်မြင်': 'Payment failed',
};

const I18nContext = createContext({ lang: 'mm', setLang: () => {}, t: (s) => s });
export const useI18n = () => useContext(I18nContext);

export function I18nProvider({ children }) {
  const [lang, setLang] = useState(() => {
    try { return localStorage.getItem('cosmatic-lang') || 'mm'; } catch { return 'mm'; }
  });
  useEffect(() => {
    try { localStorage.setItem('cosmatic-lang', lang); } catch { /* ignore */ }
    document.documentElement.lang = lang === 'en' ? 'en' : 'my';
  }, [lang]);
  const t = (s) => (lang === 'en' ? (EN[s] ?? s) : s);
  return <I18nContext.Provider value={{ lang, setLang, t }}>{children}</I18nContext.Provider>;
}

export function LangToggle({ className = '' }) {
  const { lang, setLang } = useI18n();
  const seg = (value, label) => (
    <button
      type="button"
      onClick={() => setLang(value)}
      aria-pressed={lang === value}
      className={`inline-flex h-8 items-center whitespace-nowrap rounded-full px-2.5 text-[12px] font-medium ${
        lang === value ? 'bg-primary text-white' : 'text-muted'
      }`}
    >
      {label}
    </button>
  );
  return (
    <div className={`inline-flex items-center gap-0.5 rounded-full border border-line bg-surface p-0.5 ${className}`}>
      <IconGlobe className="ml-1 h-4 w-4 text-muted" />
      {seg('en', 'EN')}
      {seg('mm', 'မြန်မာ')}
    </div>
  );
}

import { createShopProduct } from './shop-products.js';

/**
 * Demo catalog for first-time testers / shop-owner demonstrations.
 * Prices are MMK minor units (exponent 2): 18,500 MMK = 1,850,000.
 * Image URLs are Unsplash demo placeholders.
 * Seeding is idempotent by product name within the shop.
 */
const img = (id) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=400&q=80`;
const mmk = (major) => major * 100;

export const DEMO_PRODUCTS = [
  {
    customName: 'Gentle Foam Cleanser — မျက်နှာသစ် အမြှုပ်',
    variant: '150ml', category: 'cleanser',
    priceMinor: mmk(18500), stockQuantity: 24,
    imageUrl: img('photo-1556228720-195a672e8a03'),
    skinTypes: ['oily', 'combination', 'normal'],
    targetConcerns: ['acne', 'pores'],
    keyIngredients: ['salicylic acid', 'tea tree'],
    howToUse: 'မနက်/ည ရေစိုမျက်နှာပေါ် အမြှုပ်ထအောင် ပွတ်ပြီး ဆေးချပါ။',
    avoidWarnings: 'မျက်လုံးထဲ မဝင်အောင် သတိထားပါ။',
  },
  {
    customName: 'Hydrating Milk Cleanser — အစိုဓာတ် မျက်နှာသစ်',
    variant: '200ml', category: 'cleanser',
    priceMinor: mmk(22000), stockQuantity: 18,
    imageUrl: img('photo-1570172619644-dfd03ed5d881'),
    skinTypes: ['dry', 'sensitive'],
    targetConcerns: ['dryness', 'sensitivity'],
    keyIngredients: ['ceramide', 'oat extract'],
    howToUse: 'ညနေ မိတ်ကပ်ဖျက်ပြီးနောက် ညင်သာစွာ ပွတ်ပြီး ဆေးချပါ။',
    avoidWarnings: 'အရေပြား စပ်ဖျဉ်းဖျဉ်းဖြစ်ရင် ရပ်ပြီး ဆရာဝန်နှင့် တိုင်ပင်ပါ။',
  },
  {
    customName: 'Niacinamide 10% Serum — အမဲစက် လျော့ စီရမ်',
    variant: '30ml', category: 'serum',
    priceMinor: mmk(28500), stockQuantity: 30,
    imageUrl: img('photo-1620916566398-39f1143ab7be'),
    skinTypes: ['oily', 'combination', 'normal'],
    targetConcerns: ['dark spots', 'acne', 'pores', 'brightening'],
    keyIngredients: ['niacinamide', 'zinc'],
    howToUse: 'ညဘက် မျက်နှာသစ်ပြီးနောက် ၃–၄ စက် လိမ်းပါ။',
    avoidWarnings: 'Vitamin C အပြင်းစားနှင့် တစ်ချိန်တည်း မတွဲသုံးပါနှင့်။',
  },
  {
    customName: 'Vitamin C Brightening Serum — ကြည်လင် စီရမ်',
    variant: '30ml', category: 'serum',
    priceMinor: mmk(34000), stockQuantity: 15,
    imageUrl: img('photo-1625772452859-1c03d5bf1137'),
    skinTypes: ['normal', 'dry', 'combination'],
    targetConcerns: ['dark spots', 'brightening', 'dullness'],
    keyIngredients: ['vitamin c', 'hyaluronic acid'],
    howToUse: 'မနက်ပိုင်း နေကာခရင်မ် မလိမ်းခင် လိမ်းပါ။',
    avoidWarnings: 'နေရောင်ခြည်တိုက်ရိုက်နှင့် ဝေးရာတွင် သိမ်းပါ။',
  },
  {
    customName: 'Hyaluronic Acid Serum — အစိုဓာတ် စီရမ်',
    variant: '30ml', category: 'serum',
    priceMinor: mmk(26000), stockQuantity: 0,
    imageUrl: img('photo-1631730359585-38a4935cbec4'),
    skinTypes: ['dry', 'sensitive', 'normal'],
    targetConcerns: ['dryness', 'sensitivity'],
    keyIngredients: ['hyaluronic acid', 'panthenol'],
    howToUse: 'မျက်နှာ စိုစွတ်နေတုန်း လိမ်းပြီး moisturizer ထပ်လိမ်းပါ။',
    avoidWarnings: null,
  },
  {
    customName: 'Ceramide Moisture Cream — အစိုဓာတ် ခရင်မ်',
    variant: '50ml', category: 'moisturizer',
    priceMinor: mmk(32000), stockQuantity: 20,
    imageUrl: img('photo-1608248543803-ba4f8c70ae0b'),
    skinTypes: ['dry', 'sensitive'],
    targetConcerns: ['dryness', 'sensitivity'],
    keyIngredients: ['ceramide', 'squalane'],
    howToUse: 'မနက်/ည နောက်ဆုံးအဆင့်အဖြစ် လိမ်းပါ။',
    avoidWarnings: null,
  },
  {
    customName: 'Oil-Free Gel Moisturizer — အဆီမပါ ဂျယ်',
    variant: '50ml', category: 'moisturizer',
    priceMinor: mmk(24500), stockQuantity: 26,
    imageUrl: img('photo-1556228578-8c89e6adf883'),
    skinTypes: ['oily', 'combination'],
    targetConcerns: ['acne', 'pores'],
    keyIngredients: ['green tea', 'aloe vera'],
    howToUse: 'မျက်နှာသစ်ပြီးနောက် ပဲစေ့အရွယ် လိမ်းပါ။',
    avoidWarnings: null,
  },
  {
    customName: 'SPF50+ Sunscreen — နေကာခရင်မ်',
    variant: '50ml', category: 'sunscreen',
    priceMinor: mmk(21000), stockQuantity: 40,
    imageUrl: img('photo-1556228453-efd6c1ff04f6'),
    skinTypes: ['oily', 'combination', 'normal', 'dry'],
    targetConcerns: ['sun protection', 'dark spots'],
    keyIngredients: ['uv filters', 'niacinamide'],
    howToUse: 'အပြင်မထွက်ခင် ၁၅ မိနစ် ကြိုလိမ်းပါ၊ ၂ နာရီခြား ထပ်လိမ်းပါ။',
    avoidWarnings: 'မျက်လုံးအနီး မလိမ်းပါနှင့်။',
  },
  {
    customName: 'Sensitive Skin Sunscreen SPF50 — ထိခိုက်လွယ် နေကာ',
    variant: '50ml', category: 'sunscreen',
    priceMinor: mmk(27000), stockQuantity: 12,
    imageUrl: img('photo-1571781926291-c477ebfd024b'),
    skinTypes: ['sensitive', 'dry'],
    targetConcerns: ['sun protection', 'sensitivity'],
    keyIngredients: ['zinc oxide', 'centella'],
    howToUse: 'မနက်တိုင်း နောက်ဆုံးအဆင့်အဖြစ် လိမ်းပါ။',
    avoidWarnings: 'အရေပြား နီရဲလာရင် ရပ်ပြီး ဆရာဝန်နှင့် တိုင်ပင်ပါ။',
  },
  {
    customName: 'Matte Lipstick — နှုတ်ခမ်းနီ',
    variant: 'Rose Pink', category: 'makeup',
    priceMinor: mmk(15000), stockQuantity: 35,
    imageUrl: img('photo-1586495777744-4413f21062fa'),
    skinTypes: [], targetConcerns: [],
    keyIngredients: ['vitamin e'],
    howToUse: 'နှုတ်ခမ်းခြောက်ရင် lip balm အရင်လိမ်းပါ။',
    avoidWarnings: null,
  },
  {
    customName: 'Cushion Foundation — ကူရှင် မိတ်ကပ်',
    variant: 'Natural Beige', category: 'makeup',
    priceMinor: mmk(38000), stockQuantity: 16,
    imageUrl: img('photo-1598440947619-2c35fc9aa908'),
    skinTypes: ['normal', 'combination', 'dry'],
    targetConcerns: ['dullness'],
    keyIngredients: ['spf', 'niacinamide'],
    howToUse: 'Puff ဖြင့် ညင်သာစွာ ပုတ်လိမ်းပါ။',
    avoidWarnings: 'နေကာခရင်မ် အစားထိုး မသုံးပါနှင့်။',
  },
  {
    customName: 'Retinol Night Cream — ည လိမ်း အရေးအကြောင်း ခရင်မ်',
    variant: '30ml', category: 'moisturizer',
    priceMinor: mmk(45000), stockQuantity: 10,
    imageUrl: img('photo-1596755389378-c31d21fd1273'),
    skinTypes: ['normal', 'dry'],
    targetConcerns: ['wrinkles', 'dark spots'],
    keyIngredients: ['retinol', 'peptides'],
    howToUse: 'ညဘက်သာ၊ တစ်ပတ် ၂ ကြိမ်မှ စပြီး လိမ်းပါ။',
    avoidWarnings: 'ကိုယ်ဝန်ဆောင်များ မသုံးပါနှင့်။ နေကာခရင်မ် မဖြစ်မနေ လိမ်းပါ။',
  },
];

/** Insert any demo products not already present (by name) in the shop. */
export async function seedDemoProducts(client, { shopId, userId }) {
  const { rows } = await client.query(
    `SELECT custom_name FROM shop_products
      WHERE shop_id = $1 AND custom_name IS NOT NULL`,
    [shopId],
  );
  const existing = new Set(rows.map((r) => r.custom_name));
  let inserted = 0;
  for (const p of DEMO_PRODUCTS) {
    if (existing.has(p.customName)) continue;
    await createShopProduct(client, {
      shopId, userId,
      customName: p.customName,
      category: p.category, imageUrl: p.imageUrl,
      skinTypes: p.skinTypes, targetConcerns: p.targetConcerns,
      keyIngredients: p.keyIngredients, howToUse: p.howToUse,
      avoidWarnings: p.avoidWarnings,
      variants: [{
        customVariantName: p.variant,
        priceMinor: p.priceMinor,
        stockQuantity: p.stockQuantity,
      }],
    });
    inserted += 1;
  }
  return { inserted, skipped: DEMO_PRODUCTS.length - inserted, total: DEMO_PRODUCTS.length };
}

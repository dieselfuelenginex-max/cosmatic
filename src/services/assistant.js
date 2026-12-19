import { getAiProvider } from '../ai/provider.js';

/**
 * Grounded rule-based cosmetic sales assistant (no external AI key).
 * Parses Burmese/English skin type, concern, category and budget
 * keywords, ranks ONLY the shop's own products passed in, and replies
 * in Burmese. Never invents items or prices: every name/price in the
 * reply comes from a product record.
 *
 * This deterministic engine is also the fallback behind the
 * AiProvider interface (src/ai/provider.js): no runtime provider
 * is configured (owner decision; DeepSeek is dev-only), so
 * buildAssistantReplyWithProvider returns exactly this behavior.
 */

const SKIN_TYPES = [
  ['oily', ['အဆီပြန်', 'အဆီထွက်', 'oily']],
  ['dry', ['ခြောက်သွေ့', 'အသားခြောက်', 'dry skin', 'dry']],
  ['sensitive', ['ထိခိုက်လွယ်', 'နီရဲလွယ်', 'sensitive']],
  ['combination', ['ပေါင်းစပ်', 'combination', 'combo']],
  ['normal', ['ပုံမှန်အသား', 'normal skin']],
];
const CONCERNS = [
  ['acne', ['ဝက်ခြံ', 'acne', 'pimple']],
  ['dark spots', ['အမဲစက်', 'အမည်းစက်', 'dark spot', 'pigment']],
  ['wrinkles', ['အရေးအကြောင်း', 'wrinkle', 'anti-aging', 'anti aging']],
  ['pores', ['ချွေးပေါက်', 'pore']],
  ['sun protection', ['နေလောင်', 'နေကာ', 'sun', 'spf']],
  ['brightening', ['ဖြူ', 'ကြည်လင်', 'brighten', 'glow']],
  ['dryness', ['အစိုဓာတ်', 'ခြောက်ကပ်', 'hydrat', 'moisture']],
  ['sensitivity', ['နီရဲ', 'ယားယံ', 'စပ်ဖျဉ်း']],
  ['dullness', ['မွဲခြောက်', 'dull']],
];
const CATEGORIES = [
  ['cleanser', ['မျက်နှာသစ်', 'cleanser', 'face wash']],
  ['serum', ['စီရမ်', 'serum']],
  ['moisturizer', ['moisturizer', 'အစိုဓာတ်ခရင်မ်', 'ခရင်မ်', 'cream']],
  ['sunscreen', ['နေကာခရင်မ်', 'sunscreen', 'spf']],
  ['makeup', ['မိတ်ကပ်', 'နှုတ်ခမ်းနီ', 'lipstick', 'foundation', 'makeup', 'ကူရှင်']],
];
const SEVERE = ['ပြင်းထန်', 'မပျောက်', 'နာကျင်', 'ရောင်ရမ်း', 'သွေးထွက်',
  'အနာဖြစ်', 'severe', 'infection', 'ပိုးဝင်'];
const MY_DIGITS = '၀၁၂၃၄၅၆၇၈၉';

export function parseBudgetMinor(message) {
  const text = String(message).replace(/[၀-၉]/g, (d) => MY_DIGITS.indexOf(d));
  // "3 သောင်း", "၃သောင်းအောက်", "1 သိန်း", "5 ထောင်"
  const unit = text.match(/([\d,.]+)\s*(သိန်း|သောင်း|ထောင်)/);
  if (unit) {
    const n = Number(unit[1].replace(/,/g, ''));
    const mult = { 'သိန်း': 100000, 'သောင်း': 10000, 'ထောင်': 1000 }[unit[2]];
    // MMK major -> minor; reject budgets outside the safe range
    // instead of comparing prices against a rounded float.
    const minor = Math.round(n * mult * 100);
    if (n > 0 && Number.isSafeInteger(minor)) return minor;
    return null;
  }
  // "30000 ကျပ်", "30,000 ks", "under 30000"
  const plain = text.match(/([\d,]{4,})\s*(ကျပ်|ks|mmk)?/i);
  if (plain) {
    const n = Number(plain[1].replace(/,/g, ''));
    if (n >= 1000 && Number.isSafeInteger(n * 100)) return n * 100;
  }
  return null;
}

function matchKeys(message, table) {
  const lower = String(message).toLowerCase();
  return table.filter(([, words]) => words.some((w) => lower.includes(w)))
    .map(([key]) => key);
}

export function parseAssistantQuery(message) {
  return {
    skinTypes: matchKeys(message, SKIN_TYPES),
    concerns: matchKeys(message, CONCERNS),
    categories: matchKeys(message, CATEGORIES),
    budgetMinor: parseBudgetMinor(message),
    severe: SEVERE.some((w) => String(message).toLowerCase().includes(w)),
  };
}

export function scoreProduct(product, query) {
  let score = 0;
  const reasons = [];
  if (query.categories.includes(product.category)) {
    score += 5; reasons.push('အမျိုးအစား ကိုက်ညီတယ်');
  }
  for (const s of query.skinTypes) {
    if ((product.skinTypes || []).includes(s)) {
      score += 4; reasons.push(`${skinLabel(s)} အတွက် သင့်တော်တယ်`);
    }
  }
  for (const c of query.concerns) {
    if ((product.targetConcerns || []).includes(c)) {
      score += 4; reasons.push(`${concernLabel(c)} အတွက် ရည်ရွယ်ထားတယ်`);
    }
  }
  return { score, reasons };
}

const skinLabel = (s) => ({
  oily: 'အဆီပြန်အသားအရေ', dry: 'ခြောက်သွေ့အသားအရေ',
  sensitive: 'ထိခိုက်လွယ်အသားအရေ', combination: 'ပေါင်းစပ်အသားအရေ',
  normal: 'ပုံမှန်အသားအရေ',
}[s] || s);
const concernLabel = (c) => ({
  acne: 'ဝက်ခြံ', 'dark spots': 'အမဲစက်', wrinkles: 'အရေးအကြောင်း',
  pores: 'ချွေးပေါက်', 'sun protection': 'နေရောင်ကာကွယ်မှု',
  brightening: 'ကြည်လင်မှု', dryness: 'အစိုဓာတ်',
  sensitivity: 'နီရဲ/ယားယံမှု', dullness: 'မွဲခြောက်မှု',
}[c] || c);

export function formatPrice(priceMinor, currencyCode = 'MMK') {
  if (priceMinor === null || priceMinor === undefined) return 'ဈေးနှုန်း မသတ်မှတ်ရသေးပါ';
  // Exact integer formatting (minor exponent 2); no float division.
  const sign = priceMinor < 0 ? '-' : '';
  const abs = Math.abs(priceMinor);
  const whole = Math.trunc(abs / 100).toLocaleString('en-US');
  const frac = abs % 100;
  const fraction = frac
    ? `.${String(frac).padStart(2, '0').replace(/0$/, '')}`
    : '';
  return `${sign}${whole}${fraction} ${currencyCode}`;
}

const PATCH_NOTE =
  'မှတ်ချက်: ပစ္စည်းအသစ် စသုံးခင် လက်ကောက်ဝတ်/နားနောက်မှာ patch test အရင် လုပ်ကြည့်ပါ။';
const DOCTOR_NOTE =
  'အရေပြားပြဿနာ ပြင်းထန်ရင် / ကြာရှည်မပျောက်ရင် အရေပြားဆရာဝန်နှင့် တိုင်ပင်ဖို့ အကြံပြုပါတယ်။';

/**
 * products: flattened shop rows {id, name, category, imageUrl,
 * skinTypes, targetConcerns, keyIngredients, priceMinor, stock}
 * Returns { reply, products } with at most 3 recommendations.
 */
export function buildAssistantReply(message, products, currencyCode = 'MMK') {
  const query = parseAssistantQuery(message);
  const hasCriteria = query.skinTypes.length || query.concerns.length ||
    query.categories.length || query.budgetMinor;
  const inStock = products.filter((p) => p.stock > 0 && p.priceMinor !== null);
  const notes = [];
  const skincare = query.categories.some((c) => c !== 'makeup') ||
    query.skinTypes.length > 0 || query.concerns.length > 0;

  if (!hasCriteria) {
    const cats = [...new Set(inStock.map((p) => p.category).filter(Boolean))];
    let reply = 'မင်္ဂလာပါ။ ဘယ်လို ပစ္စည်းမျိုး ရှာနေတာလဲ ပြောပြပေးပါ — ' +
      'အသားအရေအမျိုးအစား (အဆီပြန် / ခြောက် / ထိခိုက်လွယ်)၊ ' +
      'စိုးရိမ်ချက် (ဝက်ခြံ၊ အမဲစက်…) နဲ့ ဘတ်ဂျက် ပြောရင် ဆိုင်မှာရှိတဲ့ ပစ္စည်းထဲက ရွေးပေးပါမယ်။';
    if (cats.length) reply += `\nဆိုင်မှာ လက်ရှိ ရနိုင်တဲ့ အမျိုးအစားများ: ${cats.join(', ')}`;
    if (!inStock.length) reply = 'ဆိုင်မှာ လက်ရှိ ရောင်းချရန် ပစ္စည်း မရှိသေးပါ။';
    return { reply, products: [] };
  }

  const scored = products
    .map((p) => ({ ...p, ...scoreProduct(p, query) }))
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score || a.priceMinor - b.priceMinor);
  const withinBudget = (p) =>
    !query.budgetMinor || (p.priceMinor !== null && p.priceMinor <= query.budgetMinor);
  const recommended = scored.filter((p) => p.stock > 0 && withinBudget(p)).slice(0, 3);
  const outOfStock = scored.filter((p) => p.stock <= 0).slice(0, 2);

  let reply;
  if (recommended.length) {
    reply = 'ဆိုင်မှာ ရှိတဲ့ ပစ္စည်းထဲက သင့်တော်တာတွေ ရွေးပေးထားပါတယ်:\n' +
      recommended.map((p, i) =>
        `${i + 1}. ${p.name} — ${formatPrice(p.priceMinor, currencyCode)}` +
        ` (stock ${p.stock} ခု)` +
        (p.reasons.length ? `\n   ${p.reasons.join('၊ ')}` : '') +
        ((p.keyIngredients || []).length
          ? `\n   အဓိကပါဝင်ပစ္စည်း: ${p.keyIngredients.join(', ')}` : ''),
      ).join('\n');
  } else if (scored.length && query.budgetMinor) {
    const cheapest = scored.filter((p) => p.stock > 0)
      .sort((a, b) => a.priceMinor - b.priceMinor)[0];
    reply = 'တောင်းဆိုချက်နဲ့ ကိုက်ညီပြီး ဘတ်ဂျက်အတွင်း ဝင်တဲ့ ပစ္စည်း ဆိုင်မှာ မရှိသေးပါ။';
    if (cheapest) {
      reply += `\nအနီးစပ်ဆုံး ရနိုင်တာက ${cheapest.name} — ${formatPrice(cheapest.priceMinor, currencyCode)} ပါ။`;
      recommended.push(cheapest);
    }
  } else {
    const alternatives = inStock
      .filter(withinBudget)
      .sort((a, b) => a.priceMinor - b.priceMinor)
      .slice(0, 3);
    reply = 'တောင်းဆိုချက်နဲ့ တိုက်ရိုက်ကိုက်ညီတဲ့ ပစ္စည်း ဆိုင်မှာ မရှိသေးပါ။';
    if (alternatives.length) {
      reply += '\nဆိုင်မှာ လက်ရှိ ရနိုင်တဲ့ ပစ္စည်းအချို့:\n' +
        alternatives.map((p, i) =>
          `${i + 1}. ${p.name} — ${formatPrice(p.priceMinor, currencyCode)}`).join('\n');
      recommended.push(...alternatives);
    }
  }

  if (outOfStock.length) {
    reply += '\nမှတ်ချက်: ' + outOfStock.map((p) => p.name).join('၊ ') +
      ' က လက်ရှိ stock ကုန်နေပါတယ်။';
  }
  if (skincare || recommended.some((p) => p.category && p.category !== 'makeup')) {
    notes.push(PATCH_NOTE);
  }
  if (query.severe) notes.push(DOCTOR_NOTE);
  if (notes.length) reply += '\n' + notes.join('\n');

  return {
    reply,
    products: recommended.map((p) => ({
      id: p.id, name: p.name, priceMinor: p.priceMinor,
      stock: p.stock, imageUrl: p.imageUrl ?? null, category: p.category ?? null,
      // Phase 2A: purchasable variant for add-to-cart (null when the
      // caller did not supply one — backward compatible).
      variantId: p.variantId ?? null,
    })),
  };
}

/**
 * Provider-fronted assistant entry point for the routes. With no
 * provider configured (the approved state) this is exactly
 * buildAssistantReply. A future enabled provider receives only
 * this shop's product rows; its output is shape-validated and any
 * failure/timeout falls back to the deterministic reply, so the
 * assistant never breaks or invents prices because a provider did.
 */
export async function buildAssistantReplyWithProvider(
  message,
  products,
  currencyCode = 'MMK',
  { provider = getAiProvider(), history = [], shopId = null, timeoutMs = 10_000 } = {},
) {
  if (!provider?.isEnabled?.()) {
    return buildAssistantReply(message, products, currencyCode);
  }
  try {
    const result = await Promise.race([
      provider.generate({ message, history, products, currencyCode, shopId }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('AI provider timeout')), timeoutMs),
      ),
    ]);
    if (!result || typeof result.reply !== 'string' || !result.reply) {
      throw new Error('AI provider returned an invalid reply');
    }
    return {
      reply: result.reply,
      products: Array.isArray(result.products) ? result.products : [],
    };
  } catch {
    return buildAssistantReply(message, products, currencyCode);
  }
}

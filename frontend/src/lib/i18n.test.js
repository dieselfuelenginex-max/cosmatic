import { describe, expect, it } from 'vitest';
import { EN } from './i18n.jsx';

describe('i18n dictionary', () => {
  it('has English for core navigation and screens', () => {
    for (const key of ['ပင်မ', 'ပစ္စည်း', 'အော်ဒါ', 'AI အကူ', 'နောက်ထပ်', 'ဝယ်သူ']) {
      expect(EN[key], key).toBeTruthy();
    }
  });
  it('has English for catalog browse, publish, images and sold out', () => {
    for (const key of [
      'အမှတ်တံဆိပ် အားလုံး', 'ဆိုင်ထဲ ထည့်ပြီးသား', 'ကုန်သွားပြီ',
      'ဆိုင်မျက်နှာမှာ ပြမယ်', 'ပုံများ စီမံမယ်', 'အဓိကပုံ သတ်မှတ်မယ်',
      'ပုံ upload စနစ် မသတ်မှတ်ရသေးပါ — ပုံ URL ဖြင့် ထည့်ပါ',
      'ပစ္စည်း အသေးစိတ်', 'ခြင်းထဲ ထည့်ပြီးပြီ',
    ]) {
      expect(EN[key], key).toBeTruthy();
    }
  });
  it('every entry has a non-empty English value distinct from key', () => {
    for (const [mm, en] of Object.entries(EN)) {
      expect(en.trim().length, mm).toBeGreaterThan(0);
      expect(en, mm).not.toBe(mm);
    }
  });
});

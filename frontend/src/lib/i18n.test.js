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
  it('has English for telegram communication settings', () => {
    for (const key of [
      'ဆက်သွယ်ရေး', 'အော်ဒါ အသိပေးချက်များ အခမဲ့ ပို့နိုင်ပါတယ်',
      'Telegram ဖွင့်မယ်', 'ဝယ်သူဆီ အသိပေးချက် ပို့မယ်',
      'ဆိုင်ပိုင်ရှင်ဆီ အသိပေးချက် ပို့မယ်', 'အလိုအလျောက် ပြန်စာ (auto-reply)',
      'ဝယ်သူ ချိတ်ဆက်ရန် လင့်ခ်', 'Code အသစ် ပြောင်းမယ်',
      'ကျွန်တော့် Telegram ချိတ်ဆက်မယ် (ဆိုင်ပိုင်ရှင်)',
      'Bot မသတ်မှတ်ရသေးပါ — လင့်ခ် အစား code ကိုပဲ ပြထားပါတယ်',
      'Telegram setting ဖတ်မရပါ', 'လင့်ခ် ကူးမယ်',
    ]) {
      expect(EN[key], key).toBeTruthy();
    }
    expect(EN['ကျွန်တော့် Telegram ချိတ်ဆက်မယ် (ဆိုင်ပိုင်ရှင်)'])
      .toBe('Connect my Telegram (owner)');
  });
  it('every entry has a non-empty English value distinct from key', () => {
    for (const [mm, en] of Object.entries(EN)) {
      expect(en.trim().length, mm).toBeGreaterThan(0);
      expect(en, mm).not.toBe(mm);
    }
  });
});

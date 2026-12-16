import { describe, expect, it } from 'vitest';
import { EN } from './i18n.jsx';

describe('i18n dictionary', () => {
  it('has English for core navigation and screens', () => {
    for (const key of ['ပင်မ', 'ပစ္စည်း', 'အော်ဒါ', 'AI အကူ', 'နောက်ထပ်', 'ဝယ်သူ']) {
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

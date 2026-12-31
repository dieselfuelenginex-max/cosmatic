import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { I18nProvider } from '../lib/i18n.jsx';
import { TelegramSettingsView } from './TelegramSettings.jsx';

const noop = () => {};
const baseProps = {
  channel: {
    status: 'enabled',
    settings: {
      notificationsEnabled: true,
      ownerNotificationsEnabled: true,
      autoreplyEnabled: false,
    },
    deepLinkCode: 'cust-code-123',
  },
  telegram: { configured: true, botUsername: 'GloveraBot' },
  isOwner: true,
  controlsDisabled: false,
  loading: false,
  loadError: null,
  error: null,
  done: null,
  ownerLink: null,
  copiedKey: null,
  onToggle: noop, onRotate: noop, onOwnerLink: noop,
  onCopy: noop, onRetry: noop,
};

const render = (props = {}) => renderToString(
  <I18nProvider><TelegramSettingsView {...baseProps} {...props} /></I18nProvider>,
);

describe('telegram settings render', () => {
  it('owner sees FREE badge, toggles, customer deep link and owner connect', () => {
    const html = render();
    for (const text of [
      'Telegram', 'FREE', 'Basic / Pro',
      'Telegram ဖွင့်မယ်', 'ဝယ်သူဆီ အသိပေးချက် ပို့မယ်',
      'ဆိုင်ပိုင်ရှင်ဆီ အသိပေးချက် ပို့မယ်', 'အလိုအလျောက် ပြန်စာ (auto-reply)',
      'https://t.me/GloveraBot?start=cust-code-123',
      'လင့်ခ် ကူးမယ်', 'Code အသစ် ပြောင်းမယ်',
      'ကျွန်တော့် Telegram ချိတ်ဆက်မယ် (ဆိုင်ပိုင်ရှင်)',
    ]) {
      expect(html, text).toContain(text);
    }
    // Enable + both notifications on, auto-reply kill switch off.
    expect(html.match(/aria-checked="true"/g)).toHaveLength(3);
    expect(html.match(/aria-checked="false"/g)).toHaveLength(1);
  });

  it('without a bot username shows the code and the not-set-up note', () => {
    const html = render({ telegram: { configured: false, botUsername: null } });
    expect(html).toContain('cust-code-123');
    expect(html).toContain('Bot မသတ်မှတ်ရသေးပါ');
    expect(html).toContain('Code ကူးမယ်');
    expect(html).not.toContain('https://t.me/');
  });

  it('shows the owner link and its expiry after connecting', () => {
    const html = render({
      ownerLink: {
        ownerLinkCode: 'owner-code-9',
        deepLink: 'https://t.me/GloveraBot?start=owner-code-9',
        expiresAt: '2027-01-01T10:00:00Z',
      },
    });
    expect(html).toContain('https://t.me/GloveraBot?start=owner-code-9');
    expect(html).toContain('သက်တမ်းကုန်မည့်အချိန်');
  });

  it('non-owner sees disabled toggles and no code, rotate or connect', () => {
    const html = render({
      isOwner: false,
      controlsDisabled: true,
      channel: { ...baseProps.channel, deepLinkCode: null },
    });
    expect(html).toContain('Telegram setting ကို ဆိုင်ပိုင်ရှင်ပဲ ပြင်လို့ရပါတယ်');
    expect(html).not.toContain('cust-code-123');
    expect(html).not.toContain('Code အသစ် ပြောင်းမယ်');
    expect(html).not.toContain('ကျွန်တော့် Telegram ချိတ်ဆက်မယ်');
    expect(html.match(/disabled=""/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it('load failure shows the error with a retry button', () => {
    const html = render({ loadError: new Error('boom') });
    expect(html).toContain('Telegram setting ဖတ်မရပါ');
    expect(html).toContain('boom');
    expect(html).toContain('ပြန်ကြိုးစားမယ်');
    expect(html).not.toContain('Telegram ဖွင့်မယ်');
  });
});

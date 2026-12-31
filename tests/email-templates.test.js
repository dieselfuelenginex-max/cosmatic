import { describe, expect, it } from 'vitest';
import { createEmailService } from '../src/auth/email-service.js';
import {
  escapeHtml,
  inviteEmail,
  passwordResetEmail,
  verificationEmail,
} from '../src/auth/email-templates.js';

const silent = { info() {}, warn() {} };

function resendSvc(calls) {
  return createEmailService({
    provider: 'resend',
    nodeEnv: 'production',
    resendApiKey: 're_test_key',
    from: 'GLOVERA <noreply@glovera.app>',
    appPublicUrl: 'https://glovera.app',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return { ok: true, status: 200, text: async () => '{"id":"1"}' };
    },
    logger: silent,
  });
}

describe('branded email templates', () => {
  it('reset email is branded HTML+text with Burmese subject', () => {
    const { subject, html, text } = passwordResetEmail({
      actionUrl: 'https://glovera.app/reset-password?token=abc',
    });
    expect(subject).toBe('GLOVERA password ပြန်သတ်မှတ်ရန်');
    expect(html).toContain('background:#FFFFFF');
    expect(html).toContain('https://api.glovera.app/glovera-logo.png');
    expect(html).toContain('font-size:15px;line-height:1.7');
    expect(html).toContain('background:#F3F4F6');
    expect(html).toContain('name="color-scheme" content="light"');
    expect(html).not.toContain('COSMATIC');
    expect(html).toContain('GLOVERA');
    expect(html).toContain('Password ပြန်သတ်မှတ်မယ်');
    expect(html).toContain('၁ နာရီ');
    expect(html).toContain('glovera.app');
    expect(html).toContain('https://glovera.app/reset-password?token=abc');
    expect(text).toContain('https://glovera.app/reset-password?token=abc');
    expect(text).toContain('လျစ်လျူရှု');
  });

  it('verify and invite templates carry expiry + shop name', () => {
    const v = verificationEmail({ actionUrl: 'https://glovera.app/verify-email?token=x' });
    expect(v.subject).toContain('အတည်ပြု');
    expect(v.html).toContain('၂၄ နာရီ');
    const i = inviteEmail({
      actionUrl: 'https://glovera.app/accept-invite?token=x&shopId=y',
      shopName: 'Moon',
      role: 'MANAGER',
    });
    expect(i.subject).toContain('ဖိတ်ခေါ်စာ');
    expect(i.html).toContain('Moon');
    expect(i.html).toContain('၇ ရက်');
    expect(i.text).toContain('accept-invite');
  });

  it('escapes interpolated HTML (shop name injection)', () => {
    const i = inviteEmail({
      actionUrl: 'https://glovera.app/accept-invite?token=x',
      shopName: '<script>alert(1)</script>',
      role: 'MANAGER',
    });
    expect(i.html).not.toContain('<script>alert(1)</script>');
    expect(i.html).toContain('&lt;script&gt;');
    expect(escapeHtml(`a&<>"'`)).toBe('a&amp;&lt;&gt;&quot;&#39;');
  });

  it('Resend payload includes html and text for all three sends', async () => {
    const calls = [];
    const svc = resendSvc(calls);
    await svc.sendPasswordResetEmail({ to: 'a@example.com', token: 'tok1' });
    await svc.sendVerificationEmail({ to: 'a@example.com', token: 'tok2' });
    await svc.sendInviteEmail({
      to: 'b@example.com',
      token: 'tok3',
      shopId: 'shop-1',
      shopName: 'Moon',
      role: 'MANAGER',
    });
    expect(calls).toHaveLength(3);
    const payloads = calls.map((c) => JSON.parse(c.init.body));
    for (const p of payloads) {
      expect(p.from).toBe('GLOVERA <noreply@glovera.app>');
      expect(p.html).toContain('https://api.glovera.app/glovera-logo.png');
      expect(p.html).not.toContain('COSMATIC');
      expect(p.text.length).toBeGreaterThan(50);
    }
    expect(payloads[0].subject).toContain('password');
    expect(payloads[0].html).toContain('/reset-password?token=tok1');
    expect(payloads[1].html).toContain('/verify-email?token=tok2');
    expect(payloads[2].html).toContain('/accept-invite?token=tok3');
    expect(payloads[2].html).toContain('shopId=shop-1');
  });
});

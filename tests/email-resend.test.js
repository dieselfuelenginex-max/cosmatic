import { describe, expect, it } from 'vitest';
import {
  createEmailService,
  RESEND_DEFAULT_FROM,
} from '../src/auth/email-service.js';

const silent = { info() {}, warn() {} };

function fakeFetch({ ok = true, status = 200, body = '{"id":"1"}' } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return { ok, status, text: async () => body };
  };
  return { calls, fetchImpl };
}

describe('Resend email provider', () => {
  it('sends reset email via api.resend.com with default from', async () => {
    const { calls, fetchImpl } = fakeFetch();
    const svc = createEmailService({
      provider: 'resend',
      nodeEnv: 'production',
      resendApiKey: 're_test_key',
      appPublicUrl: 'https://cosmatic-web.onrender.com',
      fetchImpl,
      logger: silent,
    });
    expect(svc.deliveryBlocked).toBe(false);
    const result = await svc.sendPasswordResetEmail({
      to: 'owner@example.com',
      token: 'tok123',
    });
    expect(result).toEqual({ delivered: true, via: 'resend' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.resend.com/emails');
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.headers.Authorization).toBe('Bearer re_test_key');
    const payload = JSON.parse(calls[0].init.body);
    expect(payload.from).toBe(RESEND_DEFAULT_FROM);
    expect(payload.to).toEqual(['owner@example.com']);
    expect(payload.text).toContain(
      'https://cosmatic-web.onrender.com/reset-password?token=tok123',
    );
  });

  it('uses EMAIL_FROM when set, for verification email too', async () => {
    const { calls, fetchImpl } = fakeFetch();
    const svc = createEmailService({
      provider: 'resend',
      nodeEnv: 'production',
      resendApiKey: 're_test_key',
      from: 'COSMATIC <no-reply@example.com>',
      appPublicUrl: 'https://cosmatic-web.onrender.com/',
      fetchImpl,
      logger: silent,
    });
    const result = await svc.sendVerificationEmail({
      to: 'a@example.com',
      token: 'v1',
    });
    expect(result.delivered).toBe(true);
    const payload = JSON.parse(calls[0].init.body);
    expect(payload.from).toBe('COSMATIC <no-reply@example.com>');
    expect(payload.text).toContain('/verify-email?token=v1');
  });

  it('resend without API key stays blocked and never logs the token', async () => {
    const warnings = [];
    const svc = createEmailService({
      provider: 'resend',
      nodeEnv: 'production',
      resendApiKey: null,
      logger: { info() {}, warn: (m) => warnings.push(m) },
    });
    expect(svc.deliveryBlocked).toBe(true);
    const result = await svc.sendPasswordResetEmail({
      to: 'a@example.com',
      token: 'secret-token',
    });
    expect(result).toEqual({ delivered: false, blocked: true });
    expect(warnings.join('\n')).toContain('RESEND_API_KEY');
    expect(warnings.join('\n')).not.toContain('secret-token');
  });

  it('unknown provider is blocked', async () => {
    const svc = createEmailService({
      provider: 'sendgrid',
      nodeEnv: 'production',
      logger: silent,
    });
    expect(svc.deliveryBlocked).toBe(true);
    expect(
      await svc.sendPasswordResetEmail({ to: 'a@example.com', token: 't' }),
    ).toEqual({ delivered: false, blocked: true });
  });

  it('Resend API failure returns delivered:false without throwing or logging token', async () => {
    const warnings = [];
    const { fetchImpl } = fakeFetch({
      ok: false,
      status: 403,
      body: '{"message":"domain not verified"}',
    });
    const svc = createEmailService({
      provider: 'resend',
      nodeEnv: 'production',
      resendApiKey: 're_test_key',
      fetchImpl,
      logger: { info() {}, warn: (m) => warnings.push(m) },
    });
    const result = await svc.sendPasswordResetEmail({
      to: 'a@example.com',
      token: 'secret-token',
    });
    expect(result.delivered).toBe(false);
    expect(result.blocked).toBe(false);
    expect(result.error).toContain('403');
    expect(warnings.join('\n')).not.toContain('secret-token');
  });
});

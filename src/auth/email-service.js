/**
 * Provider-neutral transactional email boundary.
 *
 * Providers (EMAIL_PROVIDER):
 *  - 'none' (default): no provider configured.
 *      Non-production: a dev mail sink captures messages in an
 *      in-memory outbox and logs the action link, so verification /
 *      reset flows are fully testable locally. Tokens may appear in
 *      dev logs ONLY.
 *      Production: delivery is BLOCKED. send() returns
 *      { delivered: false, blocked: true }, logs a warning WITHOUT
 *      the token/link, and never silently marks anything verified.
 *      Interim policy: login is allowed unverified, but shop
 *      creation is gated on email_verified_at in production.
 *  - 'resend': Resend HTTP API (https://api.resend.com/emails).
 *      Requires RESEND_API_KEY. EMAIL_FROM optional; defaults to
 *      'COSMATIC <onboarding@resend.dev>' (Resend's shared test
 *      sender — can only deliver to the account owner's own email
 *      until a domain is verified in Resend). If the key is
 *      missing, delivery stays BLOCKED with a warning (fail-closed,
 *      token never logged), same as 'none' in production.
 *  - anything else: unknown provider, delivery BLOCKED + warning.
 *
 * A transport may also be injected directly:
 *   createEmailService({ transport: { async send({to, from, subject, text, actionUrl}) {} } })
 * Callers use sendVerificationEmail / sendPasswordResetEmail /
 * sendInviteEmail. All sends are branded HTML+text multipart
 * (src/auth/email-templates.js); Resend receives both fields.
 * Transport failures never throw into auth flows: deliver()
 * returns { delivered: false, blocked: false, error } and logs
 * without the token/link.
 */

import {
  inviteEmail,
  passwordResetEmail,
  verificationEmail,
} from './email-templates.js';

export const RESEND_DEFAULT_FROM = 'COSMATIC <onboarding@resend.dev>';

export function createDevMailSink({ logger = console } = {}) {
  const outbox = [];
  return {
    outbox,
    async send(message) {
      outbox.push({ ...message, sentAt: new Date().toISOString() });
      logger.info(
        `[dev-mail-sink] to=${message.to} subject="${message.subject}" link=${message.actionUrl}`,
      );
      return { delivered: true, via: 'dev-sink' };
    },
  };
}

export function createResendTransport({
  apiKey,
  from = RESEND_DEFAULT_FROM,
  fetchImpl = globalThis.fetch,
} = {}) {
  return {
    async send({ to, subject, text, html }) {
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from, to: [to], subject, text, ...(html ? { html } : {}) }),
      });
      if (!res.ok) {
        // Body may name the problem (e.g. unverified domain) but
        // never contains our token; keep it short for logs.
        let detail = '';
        try {
          detail = (await res.text()).slice(0, 200);
        } catch {
          /* ignore */
        }
        throw new Error(`Resend API HTTP ${res.status}${detail ? `: ${detail}` : ''}`);
      }
      return { delivered: true, via: 'resend' };
    },
  };
}

export function createEmailService({
  provider = process.env.EMAIL_PROVIDER ?? 'none',
  nodeEnv = process.env.NODE_ENV ?? 'development',
  appPublicUrl = process.env.APP_PUBLIC_URL ?? 'http://localhost:5173',
  from = process.env.EMAIL_FROM ?? null,
  resendApiKey = process.env.RESEND_API_KEY ?? null,
  fetchImpl = undefined,
  transport = null,
  logger = console,
} = {}) {
  const production = nodeEnv === 'production';
  const normalizedProvider = String(provider).trim().toLowerCase();

  let activeTransport = transport;
  let blockedReason = null;
  if (!activeTransport) {
    if (normalizedProvider === 'resend') {
      if (resendApiKey) {
        activeTransport = createResendTransport({
          apiKey: resendApiKey,
          from: from ?? RESEND_DEFAULT_FROM,
          ...(fetchImpl ? { fetchImpl } : {}),
        });
      } else {
        blockedReason = 'EMAIL_PROVIDER=resend but RESEND_API_KEY is not set';
      }
    } else if (normalizedProvider === 'none' || normalizedProvider === '') {
      // Dev sink exists only outside production; tests may inject
      // their own sink as `transport` and read its outbox.
      if (!production) activeTransport = createDevMailSink({ logger });
      else blockedReason = 'no email provider configured (EMAIL_PROVIDER=none)';
    } else {
      blockedReason = `unknown EMAIL_PROVIDER "${provider}"`;
    }
  }
  const deliveryBlocked = !activeTransport;

  async function deliver({ to, subject, text, html, actionUrl }) {
    if (deliveryBlocked) {
      // Never log the token or action URL.
      logger.warn(
        `[email] delivery blocked: ${blockedReason}; ` +
          `message to ${to} ("${subject}") was not sent.`,
      );
      return { delivered: false, blocked: true };
    }
    try {
      await activeTransport.send({ to, from, subject, text, html, actionUrl });
    } catch (err) {
      // Never log the token/link; auth flow must not fail on email.
      logger.warn(
        `[email] delivery failed via ${normalizedProvider}: ${err.message}; ` +
          `message to ${to} ("${subject}") was not sent.`,
      );
      return { delivered: false, blocked: false, error: err.message };
    }
    return {
      delivered: true,
      via: transport ? provider : normalizedProvider === 'none' ? 'dev-sink' : normalizedProvider,
    };
  }

  return {
    provider,
    deliveryBlocked,
    /** Dev-sink outbox (empty in production / with a real transport). */
    outbox: activeTransport?.outbox ?? [],
    async sendVerificationEmail({ to, token }) {
      const actionUrl = `${appPublicUrl.replace(/\/$/, '')}/verify-email?token=${encodeURIComponent(token)}`;
      return deliver({ to, actionUrl, ...verificationEmail({ actionUrl }) });
    },
    async sendPasswordResetEmail({ to, token }) {
      const actionUrl = `${appPublicUrl.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(token)}`;
      return deliver({ to, actionUrl, ...passwordResetEmail({ actionUrl }) });
    },
    async sendInviteEmail({ to, token, shopId, shopName = null, role = 'MANAGER' }) {
      const params = new URLSearchParams({ token });
      if (shopId) params.set('shopId', shopId);
      const actionUrl = `${appPublicUrl.replace(/\/$/, '')}/accept-invite?${params.toString()}`;
      return deliver({
        to,
        actionUrl,
        ...inviteEmail({ actionUrl, shopName, role }),
      });
    },
  };
}

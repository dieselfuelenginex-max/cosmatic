/**
 * Provider-neutral transactional email boundary.
 *
 * Owner decision: no email provider is configured yet
 * (EMAIL_PROVIDER=none). Therefore:
 *  - Non-production: a dev mail sink captures messages in an
 *    in-memory outbox and logs the action link, so verification /
 *    reset flows are fully testable locally. Tokens may appear in
 *    dev logs ONLY.
 *  - Production with no provider: delivery is BLOCKED. send()
 *    returns { delivered: false, blocked: true }, logs a warning
 *    WITHOUT the token/link, and never silently marks anything
 *    verified. Email-dependent production readiness stays blocked
 *    until a provider is configured (documented in .env.example).
 *    Interim policy: login is allowed unverified, but shop creation
 *    is gated on email_verified_at in production (context.js).
 *
 * To plug a real provider later, inject a transport:
 *   createEmailService({ transport: { async send({to, subject, text, actionUrl}) {} } })
 * or set EMAIL_PROVIDER to a registered adapter name. Callers only
 * use sendVerificationEmail / sendPasswordResetEmail.
 */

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

export function createEmailService({
  provider = process.env.EMAIL_PROVIDER ?? 'none',
  nodeEnv = process.env.NODE_ENV ?? 'development',
  appPublicUrl = process.env.APP_PUBLIC_URL ?? 'http://localhost:5173',
  from = process.env.EMAIL_FROM ?? null,
  transport = null,
  logger = console,
} = {}) {
  const production = nodeEnv === 'production';
  // Dev sink exists only outside production; tests may inject their
  // own sink as `transport` and read its outbox.
  const sink = !transport && !production ? createDevMailSink({ logger }) : null;
  const activeTransport = transport ?? sink;
  const deliveryBlocked = !activeTransport;

  async function deliver({ to, subject, text, actionUrl }) {
    if (deliveryBlocked) {
      // Never log the token or action URL in production.
      logger.warn(
        `[email] delivery blocked: no email provider configured (EMAIL_PROVIDER=${provider}); ` +
          `message to ${to} ("${subject}") was not sent. ` +
          'Configure a provider before relying on verification/reset email.',
      );
      return { delivered: false, blocked: true };
    }
    await activeTransport.send({ to, from, subject, text, actionUrl });
    return { delivered: true, via: provider === 'none' ? 'dev-sink' : provider };
  }

  return {
    provider,
    deliveryBlocked,
    /** Dev-sink outbox (empty in production / with a real transport). */
    outbox: sink?.outbox ?? transport?.outbox ?? [],
    async sendVerificationEmail({ to, token }) {
      const actionUrl = `${appPublicUrl.replace(/\/$/, '')}/verify-email?token=${encodeURIComponent(token)}`;
      return deliver({
        to,
        subject: 'Verify your COSMATIC email',
        text: `Verify your email address: ${actionUrl}`,
        actionUrl,
      });
    },
    async sendPasswordResetEmail({ to, token }) {
      const actionUrl = `${appPublicUrl.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(token)}`;
      return deliver({
        to,
        subject: 'Reset your COSMATIC password',
        text: `Reset your password: ${actionUrl}`,
        actionUrl,
      });
    },
  };
}

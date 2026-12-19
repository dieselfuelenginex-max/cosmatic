/**
 * AiProvider interface (spec §5.12 — provider-neutral AI).
 *
 * Owner decision (hardening workstream B): NO runtime AI provider
 * is configured. DeepSeek is development-time assistance only and
 * must never be a production runtime provider, so there is
 * deliberately no DeepSeek adapter here. Until the owner selects
 * and approves a provider, getAiProvider() returns the disabled
 * provider and callers fall back to the deterministic rule-based
 * assistant (src/services/assistant.js).
 *
 * Provider contract (any future adapter must implement):
 *   {
 *     name: string,                       // e.g. 'disabled'
 *     isEnabled(): boolean,
 *     async generate({ message, history, products, currencyCode,
 *                      shopId }) -> { reply: string,
 *                                     products?: Array }
 *   }
 * Adapters must be server-side only, apply their own timeout /
 * retry / token-cost accounting, never receive unrelated tenant
 * data or unnecessary customer PII, and never perform
 * consequential actions (orders, prices, inventory, refunds).
 * Prices/availability in a reply must come from the `products`
 * rows passed in (live shop data), never model memory.
 */

export class AiUnavailableError extends Error {
  constructor(message = 'AI provider is not configured') {
    super(message);
    this.name = 'AiUnavailableError';
    this.code = 'AI_UNAVAILABLE';
  }
}

/** The only provider that exists today: explicitly disabled. */
export class DisabledAiProvider {
  constructor(reason = 'no AI provider configured') {
    this.name = 'disabled';
    this.reason = reason;
  }

  isEnabled() {
    return false;
  }

  async generate() {
    throw new AiUnavailableError(
      `AI assistant unavailable: ${this.reason}; ` +
        'deterministic fallback applies',
    );
  }
}

let warnedAboutProvider = false;

/**
 * Resolve the runtime provider from configuration. AI_PROVIDER
 * unset / 'none' / 'disabled' -> disabled (the approved state).
 * Any other value names a provider that has no approved adapter
 * yet: fail safe to disabled (never silently pick a vendor, and
 * never DeepSeek) and warn once so misconfiguration is visible.
 */
export function getAiProvider(env = process.env) {
  const configured = (env.AI_PROVIDER ?? '').trim().toLowerCase();
  if (!configured || configured === 'none' || configured === 'disabled') {
    return new DisabledAiProvider();
  }
  if (!warnedAboutProvider) {
    warnedAboutProvider = true;
    console.warn(
      `AI_PROVIDER="${configured}" has no approved runtime adapter; ` +
        'AI stays disabled and the deterministic fallback applies.',
    );
  }
  return new DisabledAiProvider(
    `provider "${configured}" is not approved/configured`,
  );
}

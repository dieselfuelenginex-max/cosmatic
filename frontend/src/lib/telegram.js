// Telegram communication-channel settings: pure helpers for the
// /shops/:shopId/communication/channels contract. Kept separate
// from the page so payload/link building is unit-testable.

export const TELEGRAM_DEFAULT_SETTINGS = Object.freeze({
  notificationsEnabled: true,
  ownerNotificationsEnabled: true,
  autoreplyEnabled: false,
});

const boolOr = (value, fallback) => (typeof value === 'boolean' ? value : fallback);

/** '@MyBot' / ' MyBot ' -> 'MyBot'; anything unusable -> null. */
export function normalizeBotUsername(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim().replace(/^@/, '');
  return /^[A-Za-z0-9_]{3,64}$/.test(name) ? name : null;
}

/** Raw channel row (or nothing) -> the shape the settings UI uses. */
export function normalizeTelegramChannel(raw) {
  const settings = raw?.settings && typeof raw.settings === 'object'
    ? raw.settings : {};
  return {
    status: raw?.status === 'enabled' ? 'enabled' : 'disabled',
    settings: {
      notificationsEnabled: boolOr(
        settings.notificationsEnabled, TELEGRAM_DEFAULT_SETTINGS.notificationsEnabled),
      ownerNotificationsEnabled: boolOr(
        settings.ownerNotificationsEnabled,
        TELEGRAM_DEFAULT_SETTINGS.ownerNotificationsEnabled),
      autoreplyEnabled: boolOr(
        settings.autoreplyEnabled, TELEGRAM_DEFAULT_SETTINGS.autoreplyEnabled),
    },
    // Owner-only in API responses; absent for other roles.
    deepLinkCode: typeof raw?.deepLinkCode === 'string' && raw.deepLinkCode
      ? raw.deepLinkCode : null,
  };
}

/** GET .../communication/channels body -> { channel, telegram }. */
export function telegramFromChannelsResponse(res) {
  const channels = Array.isArray(res?.channels) ? res.channels : [];
  const row = channels.find((c) => c?.channel === 'telegram');
  return {
    channel: normalizeTelegramChannel(row),
    telegram: {
      configured: res?.telegram?.configured === true,
      botUsername: normalizeBotUsername(res?.telegram?.botUsername),
    },
  };
}

/** Customer deep link, or null when the bot/code is not available. */
export function telegramDeepLink(botUsername, deepLinkCode) {
  const bot = normalizeBotUsername(botUsername);
  if (!bot || typeof deepLinkCode !== 'string' || !deepLinkCode) return null;
  return `https://t.me/${bot}?start=${encodeURIComponent(deepLinkCode)}`;
}

/** Toggle one switch ('enabled' or a settings key) -> next channel. */
export function nextTelegramChannel(channel, key) {
  const current = normalizeTelegramChannel(channel);
  if (key === 'enabled') {
    return {
      ...current,
      status: current.status === 'enabled' ? 'disabled' : 'enabled',
    };
  }
  if (!(key in TELEGRAM_DEFAULT_SETTINGS)) return current;
  return {
    ...current,
    settings: { ...current.settings, [key]: !current.settings[key] },
  };
}

/** PUT .../channels/telegram body for a normalized channel. */
export function buildTelegramUpdate(channel) {
  const current = normalizeTelegramChannel(channel);
  return {
    status: current.status,
    settings: { ...current.settings },
  };
}

/**
 * Merge a PUT/rotate-code response channel into local state. A
 * response without a code must not wipe the link already shown.
 */
export function mergeTelegramChannel(previous, raw) {
  if (!raw || typeof raw !== 'object') return normalizeTelegramChannel(previous);
  const merged = normalizeTelegramChannel(raw);
  if (!merged.deepLinkCode) {
    merged.deepLinkCode = normalizeTelegramChannel(previous).deepLinkCode;
  }
  return merged;
}

import { describe, expect, it } from 'vitest';
import {
  buildTelegramUpdate, mergeTelegramChannel, nextTelegramChannel,
  normalizeBotUsername, normalizeTelegramChannel, telegramDeepLink,
  telegramFromChannelsResponse,
} from './telegram.js';

describe('telegram channel normalization', () => {
  it('defaults a missing channel to disabled with notification defaults', () => {
    expect(normalizeTelegramChannel(null)).toEqual({
      status: 'disabled',
      settings: {
        notificationsEnabled: true,
        ownerNotificationsEnabled: true,
        autoreplyEnabled: false,
      },
      deepLinkCode: null,
    });
  });

  it('keeps explicit settings and only treats enabled as enabled', () => {
    const channel = normalizeTelegramChannel({
      channel: 'telegram', status: 'disconnected',
      settings: { notificationsEnabled: false, autoreplyEnabled: true },
      deepLinkCode: 'abc123',
    });
    expect(channel.status).toBe('disabled');
    expect(channel.settings).toEqual({
      notificationsEnabled: false,
      ownerNotificationsEnabled: true,
      autoreplyEnabled: true,
    });
    expect(channel.deepLinkCode).toBe('abc123');
  });

  it('picks the telegram channel and bot info from the list response', () => {
    const data = telegramFromChannelsResponse({
      channels: [
        { channel: 'messenger', status: 'enabled', settings: {} },
        {
          channel: 'telegram', status: 'enabled',
          settings: { autoreplyEnabled: true }, deepLinkCode: 'code-1',
        },
      ],
      telegram: { configured: true, botUsername: '@GloveraBot' },
    });
    expect(data.channel.status).toBe('enabled');
    expect(data.channel.deepLinkCode).toBe('code-1');
    expect(data.telegram).toEqual({ configured: true, botUsername: 'GloveraBot' });
  });

  it('tolerates a response without telegram info', () => {
    const data = telegramFromChannelsResponse({ channels: [] });
    expect(data.channel.status).toBe('disabled');
    expect(data.telegram).toEqual({ configured: false, botUsername: null });
  });
});

describe('telegram deep link', () => {
  it('builds the t.me start link and strips a leading @', () => {
    expect(normalizeBotUsername(' @GloveraBot ')).toBe('GloveraBot');
    expect(telegramDeepLink('@GloveraBot', 'abc-DEF_123'))
      .toBe('https://t.me/GloveraBot?start=abc-DEF_123');
  });

  it('returns null without a usable bot username or code', () => {
    expect(telegramDeepLink(null, 'abc123')).toBeNull();
    expect(telegramDeepLink('GloveraBot', null)).toBeNull();
    expect(telegramDeepLink('bad name!', 'abc123')).toBeNull();
    expect(normalizeBotUsername(42)).toBeNull();
  });
});

describe('telegram updates', () => {
  const channel = normalizeTelegramChannel({
    status: 'enabled',
    settings: {
      notificationsEnabled: true,
      ownerNotificationsEnabled: false,
      autoreplyEnabled: false,
    },
    deepLinkCode: 'code-1',
  });

  it('toggles enable and each setting independently', () => {
    expect(nextTelegramChannel(channel, 'enabled').status).toBe('disabled');
    expect(nextTelegramChannel(channel, 'autoreplyEnabled')
      .settings.autoreplyEnabled).toBe(true);
    expect(nextTelegramChannel(channel, 'notificationsEnabled')
      .settings.notificationsEnabled).toBe(false);
    expect(nextTelegramChannel(channel, 'ownerNotificationsEnabled')
      .settings.ownerNotificationsEnabled).toBe(true);
    // Original is untouched (rollback relies on it).
    expect(channel.status).toBe('enabled');
    expect(channel.settings.autoreplyEnabled).toBe(false);
  });

  it('builds the full PUT payload', () => {
    expect(buildTelegramUpdate(nextTelegramChannel(channel, 'autoreplyEnabled')))
      .toEqual({
        status: 'enabled',
        settings: {
          notificationsEnabled: true,
          ownerNotificationsEnabled: false,
          autoreplyEnabled: true,
        },
      });
  });

  it('merging a response without a code keeps the shown link code', () => {
    const merged = mergeTelegramChannel(channel, {
      channel: 'telegram', status: 'disabled', settings: {},
    });
    expect(merged.status).toBe('disabled');
    expect(merged.deepLinkCode).toBe('code-1');
    const rotated = mergeTelegramChannel(channel, {
      channel: 'telegram', status: 'enabled', settings: {},
      deepLinkCode: 'code-2',
    });
    expect(rotated.deepLinkCode).toBe('code-2');
  });
});

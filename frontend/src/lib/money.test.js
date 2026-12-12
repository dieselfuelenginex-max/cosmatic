import { describe, expect, it } from 'vitest';
import { formatMinor, minorToMajorInput, parseMajorToMinor } from './money.js';
import { mapErrorMessage } from './api.js';

describe('money minor<->major', () => {
  it('formats MMK minor units', () => {
    expect(formatMinor(1500000, 'MMK')).toBe('15,000 MMK');
    expect(formatMinor(15050, 'MMK')).toBe('150.50 MMK');
    expect(formatMinor(0, 'MMK')).toBe('0 MMK');
    expect(formatMinor(null, 'MMK')).toBe('—');
  });
  it('formats JPY with exponent 0', () => {
    expect(formatMinor(1500, 'JPY')).toBe('1,500 JPY');
  });
  it('parses major input to minor', () => {
    expect(parseMajorToMinor('15000', 'MMK')).toBe(1500000);
    expect(parseMajorToMinor('150.5', 'MMK')).toBe(15050);
    expect(parseMajorToMinor('15,000', 'MMK')).toBe(1500000);
    expect(parseMajorToMinor('1500', 'JPY')).toBe(1500);
  });
  it('rejects invalid amounts', () => {
    expect(parseMajorToMinor('', 'MMK')).toBeNull();
    expect(parseMajorToMinor('-5', 'MMK')).toBeNull();
    expect(parseMajorToMinor('1.234', 'MMK')).toBeNull();
    expect(parseMajorToMinor('1.5', 'JPY')).toBeNull();
    expect(parseMajorToMinor('abc', 'MMK')).toBeNull();
  });
  it('round-trips through input string', () => {
    expect(minorToMajorInput(1500000, 'MMK')).toBe('15000');
    expect(parseMajorToMinor(minorToMajorInput(15050, 'MMK'), 'MMK')).toBe(15050);
  });
});

describe('api error mapping', () => {
  it('maps known codes to Burmese-first message with server detail', () => {
    const msg = mapErrorMessage(403, { error: { code: 'SUBSCRIPTION_READ_ONLY', message: 'read-only' } });
    expect(msg).toContain('read-only');
    expect(msg).not.toBe('read-only');
  });
  it('falls back to server message, then HTTP status', () => {
    expect(mapErrorMessage(400, { error: { code: 'X', message: 'bad input' } })).toBe('bad input');
    expect(mapErrorMessage(500, null)).toContain('500');
    expect(mapErrorMessage(0, null)).toContain('Backend');
  });
});

import { describe, expect, it } from 'vitest';
import { expiryState } from '../src/services/promotions.js';

describe('dual audit fixes', () => {
  it('expiryState invalid date is not ok', () => {
    expect(expiryState('not-a-date').state).toBe('invalid');
    expect(expiryState(null)).toBeNull();
  });
});

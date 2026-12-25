import { describe, expect, it } from 'vitest';
import { canAccessAndroidRelease } from './access.js';

describe('canAccessAndroidRelease', () => {
  it('allows both players and administrators', () => {
    expect(canAccessAndroidRelease('admin')).toBe(true);
    expect(canAccessAndroidRelease('player')).toBe(true);
    expect(canAccessAndroidRelease(undefined)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { escapedAt } from './escapes';

describe('escapedAt', () => {
  it('counts the backslashes before the character', () => {
    expect(escapedAt('[', 0)).toBe(false);
    expect(escapedAt('\\[', 1)).toBe(true);
    expect(escapedAt('\\\\[', 2)).toBe(false);
    expect(escapedAt('a\\\\\\[', 4)).toBe(true);
  });
});

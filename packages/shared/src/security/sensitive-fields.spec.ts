import { describe, it, expect } from 'vitest';
import { SENSITIVE_FIELD_WORDS } from './sensitive-fields.js';

describe('SENSITIVE_FIELD_WORDS', () => {
  it('contains the expected words, each once', () => {
    const expected = [
      'password',
      'token',
      'secret',
      'apiKey',
      'authorization',
      'cookie',
      'otp',
    ];
    expect([...SENSITIVE_FIELD_WORDS].sort()).toEqual([...expected].sort());
    expect(new Set(SENSITIVE_FIELD_WORDS).size).toBe(
      SENSITIVE_FIELD_WORDS.length,
    );
  });
});

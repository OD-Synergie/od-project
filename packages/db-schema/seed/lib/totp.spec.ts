import { describe, it, expect } from 'vitest';
import {
  base32Encode,
  currentStep,
  devTotpCode,
  randomTotpSecret,
  totpAt,
} from './totp';

// Vecteur de la RFC 6238 (annexe B, SHA-1) : clé ASCII "12345678901234567890".
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('totp', () => {
  it('encodes the RFC key in base32', () => {
    expect(RFC_SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  });

  it.each([
    [59_000, '287082'],
    [1_111_111_109_000, '081804'],
    [1_234_567_890_000, '005924'],
    [20_000_000_000_000, '353130'],
  ])('matches the RFC 6238 vector at %i ms', (nowMs, code) => {
    expect(totpAt(RFC_SECRET, currentStep(nowMs))).toBe(code);
  });

  it('generates a 160-bit secret in base32', () => {
    expect(randomTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
  });

  describe('devTotpCode', () => {
    const now = 1_234_567_890_000; // pas 41152263, 0 s écoulée dans le pas

    it('gives the code of the current step when it is unused', () => {
      expect(devTotpCode(RFC_SECRET, null, now)).toEqual({
        code: '005924',
        validForSeconds: 60,
        nextStep: false,
      });
      expect(devTotpCode(RFC_SECRET, 41152262, now)?.nextStep).toBe(false);
    });

    it('gives the code of the next step when the current one was used', () => {
      expect(devTotpCode(RFC_SECRET, 41152263, now)).toEqual({
        code: totpAt(RFC_SECRET, 41152264),
        validForSeconds: 90,
        nextStep: true,
      });
    });

    it('gives nothing when the next step was used too', () => {
      expect(devTotpCode(RFC_SECRET, 41152264, now)).toBeNull();
    });
  });
});

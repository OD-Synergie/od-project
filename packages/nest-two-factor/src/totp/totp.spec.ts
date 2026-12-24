import { describe, it, expect } from 'vitest';
import {
  base32Decode,
  base32Encode,
  findMatchingStep,
  generateTotpSecret,
  hotp,
  otpauthUri,
  timeStep,
} from './totp';

// Secret des annexes des RFC 4226 et 6238 (SHA-1) : "12345678901234567890".
const RFC_KEY = Buffer.from('12345678901234567890', 'ascii');
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('base32', () => {
  it('encodes the RFC test secret', () => {
    expect(base32Encode(RFC_KEY)).toBe(RFC_SECRET);
  });

  it('encodes a partial last group without padding', () => {
    expect(base32Encode(Buffer.from('f'))).toBe('MY');
    expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
  });

  it('decodes what it encodes, ignoring case, spaces and padding', () => {
    expect(base32Decode(RFC_SECRET).equals(RFC_KEY)).toBe(true);
    expect(base32Decode('mzxw 6ytb oi======').toString()).toBe('foobar');
  });

  it('rejects a character outside the alphabet', () => {
    expect(() => base32Decode('ABC1')).toThrow('Invalid base32 character');
  });
});

describe('hotp (RFC 4226, appendix D)', () => {
  const expected = [
    '755224',
    '287082',
    '359152',
    '969429',
    '338314',
    '254676',
    '287922',
    '162583',
    '399871',
    '520489',
  ];
  it.each(expected.map((code, counter) => [counter, code]))(
    'counter %i gives %s',
    (counter, code) => {
      expect(hotp(RFC_KEY, counter)).toBe(code);
    },
  );
});

describe('TOTP (RFC 6238, appendix B, SHA-1, 8 digits)', () => {
  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ])('time %i gives %s', (seconds, code) => {
    expect(hotp(RFC_KEY, timeStep(seconds * 1000), 8)).toBe(code);
  });
});

describe('timeStep', () => {
  it('changes every 30 seconds', () => {
    expect(timeStep(0)).toBe(0);
    expect(timeStep(29_999)).toBe(0);
    expect(timeStep(30_000)).toBe(1);
  });
});

describe('generateTotpSecret', () => {
  it('returns 160 random bits in base32', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(secret)).toHaveLength(20);
    expect(generateTotpSecret()).not.toBe(secret);
  });
});

describe('otpauthUri', () => {
  it('builds the otpauth URI understood by authenticator apps', () => {
    expect(
      otpauthUri({
        secret: RFC_SECRET,
        issuer: 'OD Project',
        account: 'admin@test.com',
      }),
    ).toBe(
      'otpauth://totp/OD%20Project:admin%40test.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=OD+Project&algorithm=SHA1&digits=6&period=30',
    );
  });
});

describe('findMatchingStep', () => {
  const nowMs = 1_111_111_111_000;
  const step = timeStep(nowMs);
  const codeAt = (s: number) => hotp(RFC_KEY, s);

  it('accepts the current code', () => {
    expect(
      findMatchingStep({
        secret: RFC_SECRET,
        otp: codeAt(step),
        nowMs,
        lastUsedStep: null,
      }),
    ).toBe(step);
  });

  it('accepts the previous and next codes (clock drift)', () => {
    for (const s of [step - 1, step + 1]) {
      expect(
        findMatchingStep({
          secret: RFC_SECRET,
          otp: codeAt(s),
          nowMs,
          lastUsedStep: null,
        }),
      ).toBe(s);
    }
  });

  it('rejects a code two steps away', () => {
    for (const s of [step - 2, step + 2]) {
      expect(
        findMatchingStep({
          secret: RFC_SECRET,
          otp: codeAt(s),
          nowMs,
          lastUsedStep: null,
        }),
      ).toBeNull();
    }
  });

  it('rejects a code whose step was already used (replay)', () => {
    expect(
      findMatchingStep({
        secret: RFC_SECRET,
        otp: codeAt(step),
        nowMs,
        lastUsedStep: step,
      }),
    ).toBeNull();
    expect(
      findMatchingStep({
        secret: RFC_SECRET,
        otp: codeAt(step - 1),
        nowMs,
        lastUsedStep: step - 1,
      }),
    ).toBeNull();
  });

  it('still accepts a later step after an earlier one was used', () => {
    expect(
      findMatchingStep({
        secret: RFC_SECRET,
        otp: codeAt(step + 1),
        nowMs,
        lastUsedStep: step,
      }),
    ).toBe(step + 1);
  });

  it('rejects anything that is not 6 digits', () => {
    for (const otp of ['', '12345', '1234567', 'abcdef', '12 456']) {
      expect(
        findMatchingStep({
          secret: RFC_SECRET,
          otp,
          nowMs,
          lastUsedStep: null,
        }),
      ).toBeNull();
    }
  });
});

import { describe, it, expect } from 'vitest';
import { findLatestCode, type CodeEvent } from './last-code';

const at = (iso: string) => new Date(iso);
const identity = (p: unknown) => p;

describe('findLatestCode', () => {
  const events: CodeEvent[] = [
    {
      eventType: 'USER_TWO_FACTOR_CODE',
      createdAt: at('2026-12-16T10:05:00Z'),
      payload: { email: 'other@seed.test', otp: '111111' },
    },
    {
      eventType: 'USER_TWO_FACTOR_CODE',
      createdAt: at('2026-12-16T10:04:00Z'),
      payload: { email: 'admin1@seed.test', otp: '042817' },
    },
    {
      eventType: 'USER_EMAIL_VERIFICATION_CODE',
      createdAt: at('2026-12-16T10:00:00Z'),
      payload: { email: 'admin1@seed.test', code: '999999' },
    },
  ];

  it('returns the most recent code sent to the address (otp or code field)', () => {
    expect(findLatestCode(events, 'admin1@seed.test', identity)).toEqual({
      eventType: 'USER_TWO_FACTOR_CODE',
      createdAt: at('2026-12-16T10:04:00Z'),
      code: '042817',
    });
    expect(
      findLatestCode(events.slice(2), 'admin1@seed.test', identity)?.code,
    ).toBe('999999');
  });

  it('matches the address case-insensitively', () => {
    expect(findLatestCode(events, ' Admin1@Seed.test ', identity)?.code).toBe(
      '042817',
    );
  });

  it('ignores payloads without a 6-digit code', () => {
    const noCode: CodeEvent[] = [
      {
        eventType: 'USER_ADMIN_INVITATION',
        createdAt: at('2026-12-16T10:00:00Z'),
        payload: { email: 'admin1@seed.test', token: 'abc' },
      },
    ];
    expect(findLatestCode(noCode, 'admin1@seed.test', identity)).toBeNull();
  });

  it('decodes each payload before reading it', () => {
    const encrypted: CodeEvent[] = [
      {
        eventType: 'USER_TWO_FACTOR_CODE',
        createdAt: at('2026-12-16T10:00:00Z'),
        payload: 'sealed',
      },
    ];
    const decode = () => ({ email: 'admin1@seed.test', otp: '123456' });
    expect(findLatestCode(encrypted, 'admin1@seed.test', decode)?.code).toBe(
      '123456',
    );
  });

  it('returns null for an unknown address', () => {
    expect(findLatestCode(events, 'nobody@seed.test', identity)).toBeNull();
  });
});

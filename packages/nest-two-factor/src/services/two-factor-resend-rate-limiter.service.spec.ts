import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TwoFactorResendRateLimiter } from './two-factor-resend-rate-limiter.service';

// Le comportement (fenêtre, éviction, plafond) est testé dans nest-mailer
// (`PerKeyRateLimiter`) : ici, seulement la clé propre à ce limiteur.
describe('TwoFactorResendRateLimiter', () => {
  let limiter: TwoFactorResendRateLimiter;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-16T10:00:00.000Z'));
    limiter = new TwoFactorResendRateLimiter();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('allows one resend per minute and per account', () => {
    expect(limiter.tryAcquire('u1')).toBe(true);
    expect(limiter.tryAcquire('u1')).toBe(false);
    expect(limiter.tryAcquire('u2')).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(limiter.tryAcquire('u1')).toBe(true);
  });
});

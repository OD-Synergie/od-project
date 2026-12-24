import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PasswordResetRequestRateLimiter } from './password-reset-request-rate-limiter.service';

// Le comportement (fenêtre, éviction, plafond) est testé dans nest-mailer
// (`PerKeyRateLimiter`) : ici, seulement la clé propre à ce limiteur.
describe('PasswordResetRequestRateLimiter', () => {
  let limiter: PasswordResetRequestRateLimiter;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    limiter = new PasswordResetRequestRateLimiter();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('allows one request per minute and per email', () => {
    expect(limiter.tryAcquire('user@example.com')).toBe(true);
    expect(limiter.tryAcquire('user@example.com')).toBe(false);
    expect(limiter.tryAcquire('other@example.com')).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(limiter.tryAcquire('user@example.com')).toBe(true);
  });

  it('counts the same email whatever its case and surrounding spaces', () => {
    expect(limiter.tryAcquire('User@Example.com')).toBe(true);
    expect(limiter.tryAcquire('  user@example.com ')).toBe(false);
  });
});

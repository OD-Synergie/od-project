import { createHash } from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PerKeyRateLimiter, hashedEmailKey } from './per-key-rate-limiter';

const WINDOW_MS = 60 * 1000;
const MAX_ENTRIES = 10_000;

describe('PerKeyRateLimiter', () => {
  let limiter: PerKeyRateLimiter;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    limiter = new PerKeyRateLimiter();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('allows the first request for a key', () => {
    expect(limiter.tryAcquire('u1')).toBe(true);
  });

  it('blocks a second request within the window', () => {
    limiter.tryAcquire('u1');
    expect(limiter.tryAcquire('u1')).toBe(false);
  });

  it('allows again once the window has elapsed', () => {
    limiter.tryAcquire('u1');
    vi.advanceTimersByTime(WINDOW_MS);
    expect(limiter.tryAcquire('u1')).toBe(true);
  });

  it('still blocks just before the window elapses', () => {
    limiter.tryAcquire('u1');
    vi.advanceTimersByTime(WINDOW_MS - 1);
    expect(limiter.tryAcquire('u1')).toBe(false);
  });

  it('measures the window from the first acquire, not from blocked attempts', () => {
    limiter.tryAcquire('u1'); // t=0, accordé
    vi.advanceTimersByTime(30_000);
    expect(limiter.tryAcquire('u1')).toBe(false); // t=30s, bloqué
    // Le refus ne décale pas la fenêtre : à t=60s (depuis le 1er acquire) → ok.
    vi.advanceTimersByTime(30_000);
    expect(limiter.tryAcquire('u1')).toBe(true);
  });

  it('tracks distinct keys independently, as given by default', () => {
    expect(limiter.tryAcquire('u1')).toBe(true);
    expect(limiter.tryAcquire('u2')).toBe(true);
    expect(limiter.tryAcquire('U1')).toBe(true);
  });

  it('only evicts expired entries and keeps the recent ones', () => {
    limiter.tryAcquire('old');
    vi.advanceTimersByTime(WINDOW_MS - 1_000);
    limiter.tryAcquire('recent');
    // old expire (t = WINDOW_MS), recent a encore 59 s de fenêtre.
    vi.advanceTimersByTime(1_000);

    expect(limiter.tryAcquire('old')).toBe(true);
    expect(limiter.tryAcquire('recent')).toBe(false);
  });

  it('reset() clears all counters', () => {
    limiter.tryAcquire('u1');
    limiter.reset();
    expect(limiter.tryAcquire('u1')).toBe(true);
  });

  it('keeps up to maxEntries keys, then evicts the oldest one only', () => {
    limiter = new PerKeyRateLimiter(undefined, 2);
    limiter.tryAcquire('a');
    limiter.tryAcquire('b');
    // Plafond atteint : « a » laisse sa place à « c », « b » reste compté.
    expect(limiter.tryAcquire('c')).toBe(true);
    expect(limiter.tryAcquire('b')).toBe(false);
    expect(limiter.tryAcquire('a')).toBe(true);
  });

  it('evicts nothing below the cap', () => {
    limiter = new PerKeyRateLimiter(undefined, 3);
    limiter.tryAcquire('a');
    limiter.tryAcquire('b');
    limiter.tryAcquire('c');
    expect(limiter.tryAcquire('a')).toBe(false);
  });

  it('evicts the oldest entry when the default cap (10 000) is reached', () => {
    // Remplit la map jusqu'à la borne avec des clés distinctes, à t=0.
    for (let i = 0; i < MAX_ENTRIES; i++) {
      limiter.tryAcquire(`u${i}`);
    }
    // Une nouvelle clé déclenche l'éviction du plus ancien (u0) seulement.
    expect(limiter.tryAcquire('overflow')).toBe(true);
    // u1 n'a pas été évincé : toujours bloqué dans sa fenêtre.
    expect(limiter.tryAcquire('u1')).toBe(false);
    // u0, lui, a été évincé : il redevient acquérable immédiatement.
    expect(limiter.tryAcquire('u0')).toBe(true);
  });

  describe('with hashedEmailKey', () => {
    beforeEach(() => {
      limiter = new PerKeyRateLimiter(hashedEmailKey);
    });

    it('is case-insensitive on the email (same bucket)', () => {
      expect(limiter.tryAcquire('User@Example.com')).toBe(true);
      expect(limiter.tryAcquire('user@example.com')).toBe(false);
    });

    it('ignores surrounding whitespace on the email (same bucket)', () => {
      expect(limiter.tryAcquire('user@example.com')).toBe(true);
      expect(limiter.tryAcquire('  user@example.com ')).toBe(false);
    });

    it('tracks distinct emails independently', () => {
      expect(limiter.tryAcquire('a@example.com')).toBe(true);
      expect(limiter.tryAcquire('b@example.com')).toBe(true);
    });
  });
});

describe('hashedEmailKey', () => {
  it('is the SHA-256 of the normalized address, never the address itself', () => {
    expect(hashedEmailKey('  User@Example.com ')).toBe(
      createHash('sha256').update('user@example.com').digest('hex'),
    );
  });
});

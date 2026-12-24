import { describe, it, expect, beforeEach, vi } from 'vitest';
import { setFlashError, readFlashError } from './flashError';

beforeEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('flashError', () => {
  it('returns null when nothing was stored', () => {
    expect(readFlashError()).toBeNull();
  });

  it('round-trips the message', () => {
    setFlashError('Boom');
    expect(readFlashError()).toBe('Boom');
  });

  it('keeps the message under the flashError key of the tab storage', () => {
    setFlashError('Boom');
    expect(sessionStorage.getItem('flashError')).toBe('Boom');
  });

  it('does not throw when the storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => setFlashError('x')).not.toThrow();
    expect(readFlashError()).toBeNull();
  });
});

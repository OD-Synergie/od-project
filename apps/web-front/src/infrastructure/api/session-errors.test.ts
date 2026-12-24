import { describe, expect, it } from 'vitest';
import { isSessionRejected } from './session-errors';

describe('isSessionRejected', () => {
  it.each([401, 403])('%i: the server refused the session', (status) => {
    expect(isSessionRejected({ response: { status } })).toBe(true);
  });

  it.each([
    ['too many requests', { response: { status: 429 } }],
    ['a server error', { response: { status: 500 } }],
    ['a network failure', new Error('Network Error')],
    ['a response without status', { response: {} }],
    ['nothing', null],
  ])('%s proves nothing about the session', (_case, error) => {
    expect(isSessionRejected(error)).toBe(false);
  });
});

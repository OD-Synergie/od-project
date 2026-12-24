import { describe, it, expect } from '@jest/globals';
import { isSessionRejected } from './session-errors';

describe('isSessionRejected', () => {
    it.each([401, 403])('is true for %i', (status) => {
        expect(isSessionRejected({ response: { status } })).toBe(true);
    });

    it.each([
        ['a 500', { response: { status: 500 } }],
        ['a network failure', new Error('Network Error')],
        ['no response', { message: 'timeout' }],
        ['null', null],
        ['undefined', undefined],
    ])('is false for %s', (_label, error) => {
        expect(isSessionRejected(error)).toBe(false);
    });
});

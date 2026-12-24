import React from 'react';
import { describe, it, expect, jest } from '@jest/globals';
import { renderHook } from '@testing-library/react-native';
import { useError } from './useError';
import { ErrorContext } from '../providers/ErrorProvider';
import type { ErrorContextType } from '../providers/ErrorProvider';

const mockError = {
    handleError: jest.fn(),
} as unknown as ErrorContextType;

describe('useError', () => {
    it('throws if used outside an ErrorProvider', async () => {
        const errorSpy = jest
            .spyOn(console, 'error')
            .mockImplementation(() => {});

        await expect(renderHook(() => useError())).rejects.toThrow(
            'useError must be used within an ErrorProvider',
        );

        errorSpy.mockRestore();
    });

    it('returns the context value provided by ErrorProvider', async () => {
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <ErrorContext.Provider value={mockError}>
                {children}
            </ErrorContext.Provider>
        );

        const { result } = await renderHook(() => useError(), { wrapper });

        expect(result.current).toBe(mockError);
    });
});

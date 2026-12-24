import React from 'react';
import { describe, it, expect, jest } from '@jest/globals';
import { renderHook } from '@testing-library/react-native';
import { useAuth } from './useAuth';
import { AuthContext } from '../providers/AuthProvider';
import type { AuthContextType } from '../../types/auth';

const mockAuth = {
    isAuthenticated: true,
    isLoading: false,
} as unknown as AuthContextType;

describe('useAuth', () => {
    it('throws if used outside an AuthProvider', async () => {
        // React loggue l'erreur via son boundary : on silence console.error.
        const errorSpy = jest
            .spyOn(console, 'error')
            .mockImplementation(() => {});

        await expect(renderHook(() => useAuth())).rejects.toThrow(
            'useAuth must be used within an AuthProvider',
        );

        errorSpy.mockRestore();
    });

    it('returns the context value provided by AuthProvider', async () => {
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <AuthContext.Provider value={mockAuth}>
                {children}
            </AuthContext.Provider>
        );

        const { result } = await renderHook(() => useAuth(), { wrapper });

        expect(result.current).toBe(mockAuth);
    });
});

import React from 'react';
import { describe, it, expect, jest } from '@jest/globals';
import { renderHook } from '@testing-library/react-native';
import { useStorage } from './useStorage';
import { StorageProvider } from '../providers/StorageProvider';
import type { SecureStoragePort } from '../../domain/ports/secure-storage.port';

const mockStorage: SecureStoragePort = {
    getAccessToken: jest.fn(() => Promise.resolve<string | null>('token-xyz')),
    setAccessToken: jest.fn(() => Promise.resolve()),
    getRefreshToken: jest.fn(() => Promise.resolve<string | null>(null)),
    setRefreshToken: jest.fn(() => Promise.resolve()),
    clearTokens: jest.fn(() => Promise.resolve()),
    getDeviceId: jest
        .fn<() => Promise<string | null>>()
        .mockResolvedValue(null),
    setDeviceId: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    getTrustToken: jest.fn(() => Promise.resolve(null)),
    setTrustToken: jest.fn(() => Promise.resolve()),
    clearTrustToken: jest.fn(() => Promise.resolve()),
};

describe('useStorage', () => {
    it('throws if used outside a StorageProvider', async () => {
        // Empêcher React de polluer la sortie avec son error boundary stack trace
        const errorSpy = jest
            .spyOn(console, 'error')
            .mockImplementation(() => {});

        await expect(renderHook(() => useStorage())).rejects.toThrow(
            'useStorage must be used within a StorageProvider',
        );

        errorSpy.mockRestore();
    });

    it('returns the storage instance provided by StorageProvider', async () => {
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <StorageProvider storage={mockStorage}>{children}</StorageProvider>
        );

        const { result } = await renderHook(() => useStorage(), { wrapper });

        expect(result.current).toBe(mockStorage);
    });

    it('exposes all SecureStoragePort methods through the hook', async () => {
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <StorageProvider storage={mockStorage}>{children}</StorageProvider>
        );

        const { result } = await renderHook(() => useStorage(), { wrapper });

        await result.current.getAccessToken();
        await result.current.setAccessToken('new-token');
        await result.current.clearTokens();

        expect(mockStorage.getAccessToken).toHaveBeenCalled();
        expect(mockStorage.setAccessToken).toHaveBeenCalledWith('new-token');
        expect(mockStorage.clearTokens).toHaveBeenCalled();
    });
});

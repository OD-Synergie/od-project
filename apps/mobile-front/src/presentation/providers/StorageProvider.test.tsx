import React, { useContext } from 'react';
import { describe, it, expect, jest } from '@jest/globals';
import { render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { StorageProvider, StorageContext } from './StorageProvider';
import type { SecureStoragePort } from '../../domain/ports/secure-storage.port';

const mockStorage: SecureStoragePort = {
    getAccessToken: jest
        .fn<() => Promise<string | null>>()
        .mockResolvedValue('access-1'),
    setAccessToken: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    getRefreshToken: jest
        .fn<() => Promise<string | null>>()
        .mockResolvedValue('refresh-1'),
    setRefreshToken: jest
        .fn<() => Promise<void>>()
        .mockResolvedValue(undefined),
    clearTokens: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    getDeviceId: jest
        .fn<() => Promise<string | null>>()
        .mockResolvedValue(null),
    setDeviceId: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    getTrustToken: jest.fn(() => Promise.resolve(null)),
    setTrustToken: jest.fn(() => Promise.resolve()),
    clearTrustToken: jest.fn(() => Promise.resolve()),
};

function Probe({
    onResolve,
}: {
    onResolve: (s: SecureStoragePort | null) => void;
}) {
    const ctx = useContext(StorageContext);
    onResolve(ctx);
    return null;
}

describe('StorageProvider', () => {
    it('exposes the storage instance via StorageContext', async () => {
        let resolved: SecureStoragePort | null = null;

        await render(
            <StorageProvider storage={mockStorage}>
                <Probe
                    onResolve={(s) => {
                        resolved = s;
                    }}
                />
            </StorageProvider>,
        );

        expect(resolved).toBe(mockStorage);
    });

    it('renders children unchanged', async () => {
        const { getByText } = await render(
            <StorageProvider storage={mockStorage}>
                <Text>child-content</Text>
            </StorageProvider>,
        );

        expect(getByText('child-content')).toBeTruthy();
    });

    it('passes a different storage instance when re-rendered with another value', async () => {
        const altStorage: SecureStoragePort = {
            ...mockStorage,
            getAccessToken: jest
                .fn<() => Promise<string | null>>()
                .mockResolvedValue('access-2'),
        };
        let resolved: SecureStoragePort | null = null;

        const { rerender } = await render(
            <StorageProvider storage={mockStorage}>
                <Probe
                    onResolve={(s) => {
                        resolved = s;
                    }}
                />
            </StorageProvider>,
        );
        expect(resolved).toBe(mockStorage);

        await rerender(
            <StorageProvider storage={altStorage}>
                <Probe
                    onResolve={(s) => {
                        resolved = s;
                    }}
                />
            </StorageProvider>,
        );
        expect(resolved).toBe(altStorage);
    });
});

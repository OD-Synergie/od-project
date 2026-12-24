import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { logoutUseCase } from './logout.usecase';
import type { SecureStoragePort } from '../../../domain/ports/secure-storage.port';

jest.mock('../../../infrastructure/api/auth.api', () => ({
    logoutApi: jest.fn(),
}));

import { logoutApi } from '../../../infrastructure/api/auth.api';

const mockStorage: SecureStoragePort = {
    getAccessToken: jest
        .fn<() => Promise<string | null>>()
        .mockResolvedValue(null),
    setAccessToken: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    getRefreshToken: jest
        .fn<() => Promise<string | null>>()
        .mockResolvedValue(null),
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

describe('logoutUseCase', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('should call logoutApi and clear tokens', async () => {
        jest.mocked(logoutApi).mockResolvedValue({} as never);

        await logoutUseCase({ storage: mockStorage });

        expect(logoutApi).toHaveBeenCalled();
        expect(mockStorage.clearTokens).toHaveBeenCalled();
    });

    it('should clear tokens even if logoutApi fails', async () => {
        jest.mocked(logoutApi).mockRejectedValue(new Error('Network error'));

        await expect(logoutUseCase({ storage: mockStorage })).rejects.toThrow(
            'Network error',
        );

        expect(mockStorage.clearTokens).toHaveBeenCalled();
    });
});

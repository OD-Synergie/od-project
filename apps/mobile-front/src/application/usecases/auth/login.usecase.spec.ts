import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { loginUseCase } from './login.usecase';
import type { SecureStoragePort } from '../../../domain/ports/secure-storage.port';

jest.mock('../../../infrastructure/api/auth.api', () => ({
    signin: jest.fn(),
}));

import { signin } from '../../../infrastructure/api/auth.api';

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

describe('loginUseCase', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('should store tokens and call onSuccess after login', async () => {
        const mockResponse = {
            data: {
                user: {
                    id: '1',
                    email: 'test@test.com',
                    firstName: 'John',
                    lastName: 'Doe',
                    role: 'USER',
                },
                accessToken: 'access-123',
                refreshToken: 'refresh-456',
            },
        };
        jest.mocked(signin).mockResolvedValue(mockResponse.data as never);
        const onSuccess = jest
            .fn<() => Promise<null>>()
            .mockResolvedValue(null);

        const outcome = await loginUseCase({
            data: { email: 'test@test.com', password: 'Password123!' },
            storage: mockStorage,
            onSuccess,
        });

        expect(outcome).toEqual({ twoFactorRequired: false });
        expect(mockStorage.setAccessToken).toHaveBeenCalledWith('access-123');
        expect(mockStorage.setRefreshToken).toHaveBeenCalledWith('refresh-456');
        expect(onSuccess).toHaveBeenCalledWith(mockResponse.data.user);
    });

    it('should propagate errors from signin', async () => {
        jest.mocked(signin).mockRejectedValue(new Error('Invalid credentials'));

        await expect(
            loginUseCase({
                data: { email: 'test@test.com', password: 'wrong' },
                storage: mockStorage,
                onSuccess: jest
                    .fn<() => Promise<null>>()
                    .mockResolvedValue(null),
            }),
        ).rejects.toThrow('Invalid credentials');

        expect(mockStorage.setAccessToken).not.toHaveBeenCalled();
    });

    it('sends the stored trust token with the credentials', async () => {
        jest.mocked(mockStorage.getTrustToken).mockResolvedValueOnce(
            'trust-1' as never,
        );
        jest.mocked(signin).mockResolvedValue({
            user: { id: '1' },
            accessToken: 'a',
            refreshToken: 'r',
        } as never);

        await loginUseCase({
            data: { email: 'test@test.com', password: 'Password123!' },
            storage: mockStorage,
            onSuccess: jest.fn<() => Promise<null>>().mockResolvedValue(null),
        });

        expect(signin).toHaveBeenCalledWith(
            { email: 'test@test.com', password: 'Password123!' },
            'trust-1',
        );
    });

    it('returns the challenge and stores nothing when a code is required', async () => {
        jest.mocked(signin).mockResolvedValue({
            twoFactorRequired: true,
            challengeToken: 'challenge',
            method: 'TOTP',
        } as never);
        const onSuccess = jest
            .fn<() => Promise<null>>()
            .mockResolvedValue(null);

        const outcome = await loginUseCase({
            data: { email: 'test@test.com', password: 'Password123!' },
            storage: mockStorage,
            onSuccess,
        });

        expect(outcome).toEqual({
            twoFactorRequired: true,
            challengeToken: 'challenge',
            method: 'TOTP',
            codeDelivery: 'sent',
        });
        expect(mockStorage.setAccessToken).not.toHaveBeenCalled();
        expect(onSuccess).not.toHaveBeenCalled();
    });
});

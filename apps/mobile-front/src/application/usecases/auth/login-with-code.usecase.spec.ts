import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { loginWithCodeUseCase } from './login-with-code.usecase';
import type { SecureStoragePort } from '../../../domain/ports/secure-storage.port';

jest.mock('../../../infrastructure/api/auth.api', () => ({
    loginWithCode: jest.fn(),
}));

import { loginWithCode } from '../../../infrastructure/api/auth.api';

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

describe('loginWithCodeUseCase', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('should store tokens and call onSuccess after a valid code', async () => {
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
        jest.mocked(loginWithCode).mockResolvedValue(
            mockResponse.data as never,
        );
        const onSuccess = jest
            .fn<() => Promise<null>>()
            .mockResolvedValue(null);

        const outcome = await loginWithCodeUseCase({
            email: 'test@test.com',
            otp: '123456',
            storage: mockStorage,
            onSuccess,
        });

        expect(outcome).toEqual({ passwordLoginRequired: false });
        expect(loginWithCode).toHaveBeenCalledWith('test@test.com', '123456');
        expect(mockStorage.setAccessToken).toHaveBeenCalledWith('access-123');
        expect(mockStorage.setRefreshToken).toHaveBeenCalledWith('refresh-456');
        expect(onSuccess).toHaveBeenCalledWith(mockResponse.data.user);
    });

    it('should propagate errors from loginWithCode without touching storage', async () => {
        jest.mocked(loginWithCode).mockRejectedValue(new Error('Invalid code'));

        await expect(
            loginWithCodeUseCase({
                email: 'test@test.com',
                otp: 'wrong',
                storage: mockStorage,
                onSuccess: jest
                    .fn<() => Promise<null>>()
                    .mockResolvedValue(null),
            }),
        ).rejects.toThrow('Invalid code');

        expect(mockStorage.setAccessToken).not.toHaveBeenCalled();
    });

    it('only reports the unblocking of an account protected by the second factor', async () => {
        jest.mocked(loginWithCode).mockResolvedValue({
            passwordLoginRequired: true,
        } as never);
        const onSuccess = jest
            .fn<() => Promise<null>>()
            .mockResolvedValue(null);

        const outcome = await loginWithCodeUseCase({
            email: 'test@test.com',
            otp: '123456',
            storage: mockStorage,
            onSuccess,
        });

        expect(outcome).toEqual({ passwordLoginRequired: true });
        expect(mockStorage.setAccessToken).not.toHaveBeenCalled();
        expect(onSuccess).not.toHaveBeenCalled();
    });
});

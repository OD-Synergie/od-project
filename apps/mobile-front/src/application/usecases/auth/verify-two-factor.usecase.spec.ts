import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { verifyTwoFactorUseCase } from './verify-two-factor.usecase';
import type { SecureStoragePort } from '../../../domain/ports/secure-storage.port';

jest.mock('../../../infrastructure/api/auth.api', () => ({
    verifyTwoFactor: jest.fn(),
}));

import { verifyTwoFactor } from '../../../infrastructure/api/auth.api';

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

describe('verifyTwoFactorUseCase', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('stores the session tokens and the trust token, then loads the profile', async () => {
        const user = {
            id: '1',
            email: 'a@b.c',
            firstName: 'A',
            lastName: 'B',
            role: 'USER',
        };
        jest.mocked(verifyTwoFactor).mockResolvedValue({
            user,
            accessToken: 'access-1',
            refreshToken: 'refresh-1',
            trustToken: 'trust-1',
        } as never);
        const onSuccess = jest
            .fn<() => Promise<null>>()
            .mockResolvedValue(null);

        await verifyTwoFactorUseCase({
            challengeToken: 'challenge',
            otp: '123456',
            storage: mockStorage,
            onSuccess,
        });

        expect(verifyTwoFactor).toHaveBeenCalledWith('challenge', '123456');
        expect(mockStorage.setAccessToken).toHaveBeenCalledWith('access-1');
        expect(mockStorage.setRefreshToken).toHaveBeenCalledWith('refresh-1');
        expect(mockStorage.setTrustToken).toHaveBeenCalledWith('trust-1');
        expect(onSuccess).toHaveBeenCalledWith(user);
    });

    it('stores nothing on a wrong code', async () => {
        jest.mocked(verifyTwoFactor).mockRejectedValue(new Error('bad code'));

        await expect(
            verifyTwoFactorUseCase({
                challengeToken: 'challenge',
                otp: '000000',
                storage: mockStorage,
                onSuccess: jest
                    .fn<() => Promise<null>>()
                    .mockResolvedValue(null),
            }),
        ).rejects.toThrow('bad code');
        expect(mockStorage.setAccessToken).not.toHaveBeenCalled();
        expect(mockStorage.setTrustToken).not.toHaveBeenCalled();
    });
});

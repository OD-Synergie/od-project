import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { changePasswordUseCase } from './change-password.usecase';
import type { SecureStoragePort } from '../../../domain/ports/secure-storage.port';

jest.mock('../../../infrastructure/api/auth.api', () => ({
    changePassword: jest.fn(),
}));

import { changePassword } from '../../../infrastructure/api/auth.api';

const storage = {
    setAccessToken: jest.fn(() => Promise.resolve()),
    setRefreshToken: jest.fn(() => Promise.resolve()),
    clearTrustToken: jest.fn(() => Promise.resolve()),
};
const input = {
    currentPassword: 'Old1!',
    newPassword: 'New1!',
    storage: storage as unknown as SecureStoragePort,
};

describe('changePasswordUseCase', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('keeps the tokens of the new session and forgets the trusted device', async () => {
        jest.mocked(changePassword).mockResolvedValue({
            accessToken: 'access-2',
            refreshToken: 'refresh-2',
        });

        await changePasswordUseCase(input);

        expect(changePassword).toHaveBeenCalledWith('Old1!', 'New1!');
        expect(storage.setAccessToken).toHaveBeenCalledWith('access-2');
        expect(storage.setRefreshToken).toHaveBeenCalledWith('refresh-2');
        expect(storage.clearTrustToken).toHaveBeenCalled();
    });

    it('touches no token when the server refuses', async () => {
        jest.mocked(changePassword).mockRejectedValue(new Error('refused'));

        await expect(changePasswordUseCase(input)).rejects.toThrow('refused');
        expect(storage.setAccessToken).not.toHaveBeenCalled();
        expect(storage.clearTrustToken).not.toHaveBeenCalled();
    });
});

import { describe, it, expect, jest, beforeEach } from '@jest/globals';

jest.mock('./axios', () => ({
    api: {
        get: jest.fn(),
        post: jest.fn(),
        patch: jest.fn(),
        delete: jest.fn(),
    },
}));

jest.mock('./auth.api', () => ({
    getMe: jest.fn(),
}));

import { api } from './axios';
import { getMe } from './auth.api';
import { deleteUser, getMyInfos, updateRgpdConsent } from './users.api';

const mockUser = {
    id: 'user-1',
    email: 'jane@test.com',
    firstName: 'Jane',
    lastName: 'Doe',
    role: 'USER',
};

describe('users.api', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('deleteUser', () => {
        it('DELETEs /users/:id with the user id in the path and the password in the body', async () => {
            jest.mocked(api.delete).mockResolvedValue({ data: {} });

            await deleteUser('user-42', 'Secret123!');

            expect(api.delete).toHaveBeenCalledWith('/users/user-42', {
                data: { password: 'Secret123!' },
            });
        });
    });

    describe('getMyInfos', () => {
        it('delegates to getMe and wraps the result in { user }', async () => {
            jest.mocked(getMe).mockResolvedValue(mockUser as never);

            const result = await getMyInfos();

            expect(getMe).toHaveBeenCalled();
            expect(result).toEqual({ user: mockUser });
        });
    });

    describe('updateRgpdConsent', () => {
        it('PATCHes /users/me/rgpd-consent with the boolean payload', async () => {
            jest.mocked(api.patch).mockResolvedValue({ data: {} });

            await updateRgpdConsent(true);

            expect(api.patch).toHaveBeenCalledWith('/users/me/rgpd-consent', {
                rgpdConsent: true,
            });
        });

        it('forwards a false value untouched (revoke flow)', async () => {
            jest.mocked(api.patch).mockResolvedValue({ data: {} });

            await updateRgpdConsent(false);

            expect(api.patch).toHaveBeenCalledWith('/users/me/rgpd-consent', {
                rgpdConsent: false,
            });
        });
    });
});

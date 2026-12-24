import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { loadProfileUseCase } from './load-profile.usecase';

jest.mock('../../../infrastructure/api/users.api', () => ({
    getMyInfos: jest.fn(),
}));

import { getMyInfos } from '../../../infrastructure/api/users.api';

const mockUser = {
    id: 'user-1',
    email: 'jane@test.com',
    firstName: 'Jane',
    lastName: 'Doe',
    role: 'USER',
    userInfos: null,
};

describe('loadProfileUseCase', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('returns the user from getMyInfos', async () => {
        jest.mocked(getMyInfos).mockResolvedValue({ user: mockUser } as never);

        const result = await loadProfileUseCase();

        expect(getMyInfos).toHaveBeenCalledTimes(1);
        expect(result).toEqual(mockUser);
    });

    it('propagates errors from the API (auth expired, network failure...)', async () => {
        jest.mocked(getMyInfos).mockRejectedValue(new Error('Unauthorized'));

        await expect(loadProfileUseCase()).rejects.toThrow('Unauthorized');
    });
});

import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { signupUseCase } from './signup.usecase';
import type { SignupFormData } from '../../../schemas/auth.schema';

jest.mock('../../../infrastructure/api/auth.api', () => ({
    signup: jest.fn(),
}));

import { signup } from '../../../infrastructure/api/auth.api';

const validSignupData: SignupFormData = {
    email: 'jane@test.com',
    password: 'Password123!',
    firstName: 'Jane',
    lastName: 'Doe',
    gender: 'FEMALE',
    birthdate: '1995-06-15',
};

describe('signupUseCase', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('calls the signup API with the form data', async () => {
        jest.mocked(signup).mockResolvedValue({} as never);

        await signupUseCase({ data: validSignupData });

        expect(signup).toHaveBeenCalledWith(validSignupData);
        expect(signup).toHaveBeenCalledTimes(1);
    });

    it('propagates signup errors (e.g. validation back, network)', async () => {
        jest.mocked(signup).mockRejectedValue(new Error('Network error'));

        await expect(signupUseCase({ data: validSignupData })).rejects.toThrow(
            'Network error',
        );
    });

    it('returns void on success (no auto-login — verify-email required)', async () => {
        jest.mocked(signup).mockResolvedValue({} as never);

        const result = await signupUseCase({ data: validSignupData });

        expect(result).toBeUndefined();
    });
});

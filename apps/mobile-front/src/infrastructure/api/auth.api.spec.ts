import { describe, it, expect, jest, beforeEach } from '@jest/globals';

jest.mock('./axios', () => ({
    api: {
        get: jest.fn(),
        post: jest.fn(),
        patch: jest.fn(),
    },
}));

import { api } from './axios';
import {
    getMe,
    signin,
    signup,
    logoutApi,
    loginWithCode,
    resendLoginCode,
    verifyEmailCode,
    resendVerification,
    verifyTwoFactor,
    resendTwoFactor,
    setTwoFactor,
    changePassword,
    forgotPassword,
    resetPassword,
} from './auth.api';

const mockUser = {
    id: 'user-1',
    email: 'jane@test.com',
    firstName: 'Jane',
    lastName: 'Doe',
    role: 'USER',
};

describe('auth.api', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('getMe', () => {
        it('GETs /auth/me and unwraps the user from the response', async () => {
            jest.mocked(api.get).mockResolvedValue({
                data: { user: mockUser },
            });

            const result = await getMe();

            expect(api.get).toHaveBeenCalledWith('/auth/me');
            expect(result).toEqual(mockUser);
        });

        it('propagates HTTP errors (e.g. 401 expired token)', async () => {
            jest.mocked(api.get).mockRejectedValue(new Error('Unauthorized'));
            await expect(getMe()).rejects.toThrow('Unauthorized');
        });
    });

    describe('signin', () => {
        it('POSTs /auth/login with the credentials payload', async () => {
            const payload = {
                email: 'jane@test.com',
                password: 'Password123!',
            };
            jest.mocked(api.post).mockResolvedValue({
                data: { user: mockUser, accessToken: 'a', refreshToken: 'r' },
            });

            const response = await signin(payload);

            expect(api.post).toHaveBeenCalledWith('/auth/login', payload);
            expect(response).toEqual({
                user: mockUser,
                accessToken: 'a',
                refreshToken: 'r',
            });
        });

        it('sends the trust token when there is one', async () => {
            const payload = {
                email: 'jane@test.com',
                password: 'Password123!',
            };
            const trustToken = 'f'.repeat(64);
            jest.mocked(api.post).mockResolvedValue({
                data: { twoFactorRequired: true, challengeToken: 'c' },
            });

            const response = await signin(payload, trustToken);

            expect(api.post).toHaveBeenCalledWith('/auth/login', {
                ...payload,
                trustToken,
            });
            expect(response).toEqual({
                twoFactorRequired: true,
                challengeToken: 'c',
            });
        });
    });

    describe('signup', () => {
        it('POSTs /auth/signup with the full signup payload', async () => {
            const payload = {
                email: 'jane@test.com',
                password: 'Password123!',
                firstName: 'Jane',
                lastName: 'Doe',
                gender: 'FEMALE' as const,
                birthdate: '1995-06-15',
            };
            jest.mocked(api.post).mockResolvedValue({
                data: { message: 'OK' },
            });

            await signup(payload);

            expect(api.post).toHaveBeenCalledWith('/auth/signup', payload);
        });
    });

    describe('logoutApi', () => {
        it('POSTs /auth/logout with no body', async () => {
            jest.mocked(api.post).mockResolvedValue({ data: { ok: true } });

            await logoutApi();

            expect(api.post).toHaveBeenCalledWith('/auth/logout');
        });
    });

    describe('verifyEmailCode', () => {
        it('POSTs /auth/verify-email-code with the email and the code as text', async () => {
            jest.mocked(api.post).mockResolvedValue({ data: { ok: true } });

            await verifyEmailCode('jane@test.com', '042917');

            expect(api.post).toHaveBeenCalledWith('/auth/verify-email-code', {
                email: 'jane@test.com',
                code: '042917', // chaîne : le zéro initial compte
            });
        });
    });

    describe('resendVerification', () => {
        it('POSTs /auth/resend-verification with the email', async () => {
            jest.mocked(api.post).mockResolvedValue({ data: { ok: true } });

            await resendVerification('jane@test.com');

            expect(api.post).toHaveBeenCalledWith('/auth/resend-verification', {
                email: 'jane@test.com',
            });
        });
    });

    describe('loginWithCode', () => {
        it('POSTs /auth/login-with-code with email and code', async () => {
            jest.mocked(api.post).mockResolvedValue({
                data: { user: mockUser, accessToken: 'a', refreshToken: 'r' },
            });

            const response = await loginWithCode('jane@test.com', '123456');

            expect(api.post).toHaveBeenCalledWith('/auth/login-with-code', {
                email: 'jane@test.com',
                otp: '123456',
            });
            expect(response).toMatchObject({ accessToken: 'a' });
        });
    });

    describe('resendLoginCode', () => {
        it('POSTs /auth/resend-login-code with the email', async () => {
            jest.mocked(api.post).mockResolvedValue({ data: { ok: true } });

            await resendLoginCode('jane@test.com');

            expect(api.post).toHaveBeenCalledWith('/auth/resend-login-code', {
                email: 'jane@test.com',
            });
        });
    });

    describe('second facteur', () => {
        it('verifyTwoFactor POSTs the challenge and the code, returns the body', async () => {
            jest.mocked(api.post).mockResolvedValue({
                data: {
                    user: mockUser,
                    accessToken: 'a',
                    refreshToken: 'r',
                    trustToken: 't',
                },
            });

            await expect(
                verifyTwoFactor('challenge', '012345'),
            ).resolves.toMatchObject({
                trustToken: 't',
            });
            expect(api.post).toHaveBeenCalledWith('/auth/login/verify-2fa', {
                challengeToken: 'challenge',
                otp: '012345',
            });
        });

        it('resendTwoFactor POSTs the challenge', async () => {
            jest.mocked(api.post).mockResolvedValue({ data: { ok: true } });
            await resendTwoFactor('challenge');
            expect(api.post).toHaveBeenCalledWith('/auth/login/resend-2fa', {
                challengeToken: 'challenge',
            });
        });

        it('changePassword posts both passwords and returns the new tokens', async () => {
            const tokens = { accessToken: 'a', refreshToken: 'r' };
            jest.mocked(api.post).mockResolvedValue({ data: tokens });

            await expect(changePassword('Old1!', 'New1!')).resolves.toEqual(
                tokens,
            );
            expect(api.post).toHaveBeenCalledWith('/auth/change-password', {
                currentPassword: 'Old1!',
                newPassword: 'New1!',
            });
        });

        it('setTwoFactor sends no password to enable, the password to disable', async () => {
            jest.mocked(api.patch).mockResolvedValue({
                data: { twoFactorEnabled: true },
            });
            await expect(setTwoFactor(true)).resolves.toEqual({
                twoFactorEnabled: true,
            });
            expect(jest.mocked(api.patch).mock.calls.at(-1)?.[1]).toStrictEqual(
                { enabled: true },
            );

            await setTwoFactor(false, 'secret');
            expect(api.patch).toHaveBeenLastCalledWith('/auth/two-factor', {
                enabled: false,
                password: 'secret',
            });
        });

        it('forgotPassword wraps the email in the body', async () => {
            jest.mocked(api.post).mockResolvedValue({ data: {} });

            await forgotPassword('jane@test.com');
            expect(api.post).toHaveBeenCalledWith('/auth/forgot-password', {
                email: 'jane@test.com',
            });
        });

        it('resetPassword sends the email, the code and the new password', async () => {
            jest.mocked(api.post).mockResolvedValue({ data: {} });

            await resetPassword('jane@test.com', '012345', 'New-Password1!');
            expect(api.post).toHaveBeenCalledWith('/auth/reset-password', {
                email: 'jane@test.com',
                code: '012345',
                newPassword: 'New-Password1!',
            });
        });
    });
});

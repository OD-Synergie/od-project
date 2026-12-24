// Test LoginScreen sous React Native Testing Library (RNTL 14 + jest-expo).
// Imports jest explicites depuis '@jest/globals', comme le reste de mobile-front.
//
// NB RNTL 14 : `render` et `fireEvent` sont ASYNCHRONES (act async + React 19),
// d'où les `await` partout.
import React from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { LoginScreen } from './LoginScreen';

jest.mock('../../../application/usecases/auth/login.usecase', () => ({
    loginUseCase: jest.fn(),
}));

const mockRefresh = jest.fn();
const mockHandleError = jest.fn();
const mockStorage = { getAccessToken: jest.fn(), setAccessToken: jest.fn() };

jest.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({ refresh: mockRefresh }),
}));
jest.mock('../../hooks/useError', () => ({
    useError: () => ({ handleError: mockHandleError }),
}));
jest.mock('../../hooks/useStorage', () => ({
    useStorage: () => mockStorage,
}));

import { loginUseCase } from '../../../application/usecases/auth/login.usecase';

const mockedLoginUseCase = loginUseCase as jest.MockedFunction<
    typeof loginUseCase
>;

const navigation = { navigate: jest.fn() };
const route = { params: {} };

function renderScreen(routeProp: object = route) {
    return render(
        <PaperProvider>
            <LoginScreen
                navigation={navigation as never}
                route={routeProp as never}
            />
        </PaperProvider>,
    );
}

describe('LoginScreen (RNTL)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('renders email, password and submit button', async () => {
        const { getByTestId } = await renderScreen();

        expect(getByTestId('login-email-input')).toBeTruthy();
        expect(getByTestId('login-password-input')).toBeTruthy();
        expect(getByTestId('login-submit-button')).toBeTruthy();
    });

    it('opens the forgot-password screen', async () => {
        const { getByTestId } = await renderScreen();

        await fireEvent.press(getByTestId('login-forgot-password-link'));

        expect(navigation.navigate).toHaveBeenCalledWith('ForgotPassword');
    });

    it('calls loginUseCase with credentials when submitted with valid data', async () => {
        mockedLoginUseCase.mockResolvedValue({ twoFactorRequired: false });

        const { getByTestId } = await renderScreen();
        await fireEvent.changeText(
            getByTestId('login-email-input'),
            'jane@test.com',
        );
        await fireEvent.changeText(
            getByTestId('login-password-input'),
            'Password123!',
        );
        await fireEvent.press(getByTestId('login-submit-button'));

        await waitFor(() => {
            expect(loginUseCase).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: { email: 'jane@test.com', password: 'Password123!' },
                    storage: mockStorage,
                    onSuccess: mockRefresh,
                }),
            );
        });
    });

    it('does not call loginUseCase when fields are empty (Zod rejects)', async () => {
        const { getByTestId } = await renderScreen();
        await fireEvent.press(getByTestId('login-submit-button'));

        await new Promise((r) => setTimeout(r, 0));

        expect(loginUseCase).not.toHaveBeenCalled();
    });

    it('does not submit an empty password', async () => {
        const { getByTestId } = await renderScreen();
        await fireEvent.changeText(
            getByTestId('login-email-input'),
            'jane@test.com',
        );
        await fireEvent.press(getByTestId('login-submit-button'));

        await new Promise((r) => setTimeout(r, 0));

        expect(loginUseCase).not.toHaveBeenCalled();
    });

    it('submits a password outside the policy: it only applies when a password is chosen', async () => {
        mockedLoginUseCase.mockResolvedValue({
            twoFactorRequired: false,
        } as never);
        const { getByTestId } = await renderScreen();
        await fireEvent.changeText(
            getByTestId('login-email-input'),
            'jane@test.com',
        );
        await fireEvent.changeText(
            getByTestId('login-password-input'),
            'short',
        );
        await fireEvent.press(getByTestId('login-submit-button'));

        await waitFor(() =>
            expect(loginUseCase).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: { email: 'jane@test.com', password: 'short' },
                }),
            ),
        );
    });

    it('calls handleError with the userMessage when loginUseCase throws', async () => {
        mockedLoginUseCase.mockRejectedValue({
            userMessage: 'Identifiants invalides',
        });

        const { getByTestId } = await renderScreen();
        await fireEvent.changeText(
            getByTestId('login-email-input'),
            'jane@test.com',
        );
        await fireEvent.changeText(
            getByTestId('login-password-input'),
            'Password123!',
        );
        await fireEvent.press(getByTestId('login-submit-button'));

        await waitFor(() => {
            expect(mockHandleError).toHaveBeenCalledWith(
                'Identifiants invalides',
            );
        });
    });

    it('falls back to the default error message when there is no userMessage', async () => {
        mockedLoginUseCase.mockRejectedValue(new Error('Network'));

        const { getByTestId } = await renderScreen();
        await fireEvent.changeText(
            getByTestId('login-email-input'),
            'jane@test.com',
        );
        await fireEvent.changeText(
            getByTestId('login-password-input'),
            'Password123!',
        );
        await fireEvent.press(getByTestId('login-submit-button'));

        await waitFor(() => {
            expect(mockHandleError).toHaveBeenCalledWith(
                'Identifiants invalides',
            );
        });
    });

    it('navigates to LoginRecoveryCode with the typed email when the login fails with LOGIN_RECOVERY_REQUIRED', async () => {
        mockedLoginUseCase.mockRejectedValue({
            errorCode: 'LOGIN_RECOVERY_REQUIRED',
        });

        const { getByTestId } = await renderScreen();
        await fireEvent.changeText(
            getByTestId('login-email-input'),
            'jane@test.com',
        );
        await fireEvent.changeText(
            getByTestId('login-password-input'),
            'Password123!',
        );
        await fireEvent.press(getByTestId('login-submit-button'));

        await waitFor(() => {
            expect(navigation.navigate).toHaveBeenCalledWith(
                'LoginRecoveryCode',
                {
                    email: 'jane@test.com',
                },
            );
        });
        expect(mockHandleError).not.toHaveBeenCalled();
    });

    it('tells an admin without an authenticator app to enable it on the website', async () => {
        mockedLoginUseCase.mockRejectedValue({
            errorCode: 'TOTP_ENROLLMENT_REQUIRED',
            userMessage:
                "Activez d'abord votre application d'authentification sur le site web, puis reconnectez-vous.",
        });

        const { getByTestId, findByTestId } = await renderScreen();
        await fireEvent.changeText(
            getByTestId('login-email-input'),
            'admin@test.com',
        );
        await fireEvent.changeText(
            getByTestId('login-password-input'),
            'Password123!',
        );
        await fireEvent.press(getByTestId('login-submit-button'));

        expect(
            await findByTestId('login-totp-enrollment-message'),
        ).toHaveTextContent(/site web/);
        expect(navigation.navigate).not.toHaveBeenCalled();
        expect(mockHandleError).not.toHaveBeenCalled();
    });

    it('navigates to VerifyEmailCode with the typed email when the account is not verified', async () => {
        mockedLoginUseCase.mockRejectedValue({
            errorCode: 'EMAIL_NOT_VERIFIED',
            userMessage: 'Email non vérifié',
        });

        const { getByTestId } = await renderScreen();
        await fireEvent.changeText(
            getByTestId('login-email-input'),
            'jane@test.com',
        );
        await fireEvent.changeText(
            getByTestId('login-password-input'),
            'Password123!',
        );
        await fireEvent.press(getByTestId('login-submit-button'));

        await waitFor(() => {
            expect(navigation.navigate).toHaveBeenCalledWith(
                'VerifyEmailCode',
                {
                    email: 'jane@test.com',
                },
            );
        });
        // On branche sur le code d'erreur, jamais sur le texte : pas d'alerte en plus.
        expect(mockHandleError).not.toHaveBeenCalled();
    });

    it('does not navigate to VerifyEmailCode for another error code', async () => {
        mockedLoginUseCase.mockRejectedValue({
            errorCode: 'SOMETHING_ELSE',
            userMessage: 'Identifiants invalides',
        });

        const { getByTestId } = await renderScreen();
        await fireEvent.changeText(
            getByTestId('login-email-input'),
            'jane@test.com',
        );
        await fireEvent.changeText(
            getByTestId('login-password-input'),
            'Password123!',
        );
        await fireEvent.press(getByTestId('login-submit-button'));

        await waitFor(() => {
            expect(mockHandleError).toHaveBeenCalledWith(
                'Identifiants invalides',
            );
        });
        expect(navigation.navigate).not.toHaveBeenCalledWith(
            'VerifyEmailCode',
            expect.anything(),
        );
    });

    it('navigates to Signup when the signup link is tapped', async () => {
        const { getByTestId } = await renderScreen();

        await fireEvent.press(getByTestId('login-signup-link'));

        expect(navigation.navigate).toHaveBeenCalledWith('Signup');
    });

    it('displays the info message when passed via route params (e.g. after email verification)', async () => {
        const { getByTestId, getByText } = await renderScreen({
            params: {
                message:
                    'Email vérifié. Vous pouvez maintenant vous connecter.',
            },
        });

        expect(getByTestId('login-info-message')).toBeTruthy();
        expect(getByText(/Email vérifié/)).toBeTruthy();
    });

    it('does not render the info message when route params has none', async () => {
        const { queryByTestId } = await renderScreen();

        expect(queryByTestId('login-info-message')).toBeNull();
    });

    it('opens the code screen when the second factor is required', async () => {
        mockedLoginUseCase.mockResolvedValue({
            twoFactorRequired: true,
            challengeToken: 'challenge',
            method: 'TOTP',
            codeDelivery: 'sent',
        });

        const { getByTestId } = await renderScreen();
        await fireEvent.changeText(
            getByTestId('login-email-input'),
            'admin@test.com',
        );
        await fireEvent.changeText(
            getByTestId('login-password-input'),
            'Password123!',
        );
        await fireEvent.press(getByTestId('login-submit-button'));

        await waitFor(() => {
            expect(navigation.navigate).toHaveBeenCalledWith('LoginTwoFactor', {
                challengeToken: 'challenge',
                method: 'TOTP',
                email: 'admin@test.com',
                codeDelivery: 'sent',
            });
        });
    });
});

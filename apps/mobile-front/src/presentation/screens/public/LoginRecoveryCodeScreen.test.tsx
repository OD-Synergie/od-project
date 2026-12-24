import React from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { LoginRecoveryCodeScreen } from './LoginRecoveryCodeScreen';

jest.mock('../../../application/usecases/auth/login-with-code.usecase', () => ({
    loginWithCodeUseCase: jest.fn(),
}));
jest.mock('../../../infrastructure/api/auth.api', () => ({
    resendLoginCode: jest.fn(),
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

import { loginWithCodeUseCase } from '../../../application/usecases/auth/login-with-code.usecase';
import { resendLoginCode } from '../../../infrastructure/api/auth.api';

const mockedLoginWithCodeUseCase = loginWithCodeUseCase as jest.MockedFunction<
    typeof loginWithCodeUseCase
>;
const mockedResendLoginCode = resendLoginCode as jest.MockedFunction<
    typeof resendLoginCode
>;

const navigation = { navigate: jest.fn() };
const route = { params: { email: 'jane@test.com' } };

function renderScreen() {
    return render(
        <PaperProvider>
            <LoginRecoveryCodeScreen
                navigation={navigation as never}
                route={route as never}
            />
        </PaperProvider>,
    );
}

describe('LoginRecoveryCodeScreen (RNTL)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('renders the code input and submit button', async () => {
        const { getByTestId } = await renderScreen();

        expect(getByTestId('login-recovery-required-alert')).toBeTruthy();
        expect(getByTestId('login-recovery-code-input')).toBeTruthy();
        expect(getByTestId('login-recovery-code-submit-button')).toBeTruthy();
    });

    it('calls loginWithCodeUseCase with the email from route params and the typed code', async () => {
        mockedLoginWithCodeUseCase.mockResolvedValue({
            passwordLoginRequired: false,
        });

        const { getByTestId } = await renderScreen();
        await fireEvent.changeText(
            getByTestId('login-recovery-code-input'),
            '123456',
        );
        await fireEvent.press(getByTestId('login-recovery-code-submit-button'));

        await waitFor(() => {
            expect(loginWithCodeUseCase).toHaveBeenCalledWith(
                expect.objectContaining({
                    email: 'jane@test.com',
                    otp: '123456',
                    storage: mockStorage,
                    onSuccess: mockRefresh,
                }),
            );
        });
    });

    it('does not call loginWithCodeUseCase when the code is not 6 digits', async () => {
        const { getByTestId } = await renderScreen();
        await fireEvent.changeText(
            getByTestId('login-recovery-code-input'),
            '123',
        );
        await fireEvent.press(getByTestId('login-recovery-code-submit-button'));

        await new Promise((r) => setTimeout(r, 0));

        expect(loginWithCodeUseCase).not.toHaveBeenCalled();
    });

    it('calls handleError with the userMessage when the code is rejected', async () => {
        mockedLoginWithCodeUseCase.mockRejectedValue({
            userMessage: 'Ce code est invalide ou expiré.',
        });

        const { getByTestId } = await renderScreen();
        await fireEvent.changeText(
            getByTestId('login-recovery-code-input'),
            '000000',
        );
        await fireEvent.press(getByTestId('login-recovery-code-submit-button'));

        await waitFor(() => {
            expect(mockHandleError).toHaveBeenCalledWith(
                'Ce code est invalide ou expiré.',
            );
        });
    });

    it('resends the code and shows the confirmation', async () => {
        mockedResendLoginCode.mockResolvedValue({
            data: { ok: true },
        } as never);

        const { getByTestId } = await renderScreen();
        await fireEvent.press(getByTestId('resend-login-code-button'));

        await waitFor(() => {
            expect(resendLoginCode).toHaveBeenCalledWith('jane@test.com');
        });
        expect(getByTestId('resend-login-code-confirmation')).toBeTruthy();
    });

    it('goes back to the login screen when the code only unblocked a protected account', async () => {
        mockedLoginWithCodeUseCase.mockResolvedValue({
            passwordLoginRequired: true,
        });

        const { getByTestId } = await renderScreen();
        await fireEvent.changeText(
            getByTestId('login-recovery-code-input'),
            '123456',
        );
        await fireEvent.press(getByTestId('login-recovery-code-submit-button'));

        await waitFor(() => {
            expect(navigation.navigate).toHaveBeenCalledWith('Login', {
                message: expect.stringContaining('débloqué'),
            });
        });
    });
});

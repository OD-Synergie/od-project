import React from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { LoginTwoFactorScreen } from './LoginTwoFactorScreen';

jest.mock(
    '../../../application/usecases/auth/verify-two-factor.usecase',
    () => ({
        verifyTwoFactorUseCase: jest.fn(),
    }),
);
jest.mock('../../../infrastructure/api/auth.api', () => ({
    resendTwoFactor: jest.fn(),
}));

const mockRefresh = jest.fn();
const mockStorage = { setTrustToken: jest.fn() };

jest.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({ refresh: mockRefresh }),
}));
jest.mock('../../hooks/useStorage', () => ({
    useStorage: () => mockStorage,
}));

import { verifyTwoFactorUseCase } from '../../../application/usecases/auth/verify-two-factor.usecase';
import { resendTwoFactor } from '../../../infrastructure/api/auth.api';

const mockedVerify = verifyTwoFactorUseCase as jest.MockedFunction<
    typeof verifyTwoFactorUseCase
>;
const mockedResend = resendTwoFactor as jest.MockedFunction<
    typeof resendTwoFactor
>;

const navigation = { navigate: jest.fn() };
function renderScreen(
    method: 'EMAIL' | 'TOTP' = 'EMAIL',
    codeDelivery?: 'sent' | 'already-sent' | 'quota-reached',
) {
    const route = {
        params: {
            challengeToken: 'challenge',
            method,
            email: 'a@test.com',
            codeDelivery,
        },
    };
    return render(
        <PaperProvider>
            <LoginTwoFactorScreen
                navigation={navigation as never}
                route={route as never}
            />
        </PaperProvider>,
    );
}

describe('LoginTwoFactorScreen (RNTL)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('tells where the code was sent and how long it is valid', async () => {
        const { getByTestId } = await renderScreen();
        expect(getByTestId('two-factor-info')).toBeTruthy();
        expect(getByTestId('two-factor-code-input')).toBeTruthy();
    });

    it('sends the challenge and the typed code to the use case', async () => {
        mockedVerify.mockResolvedValue(undefined);

        const { getByTestId } = await renderScreen();
        await fireEvent.changeText(
            getByTestId('two-factor-code-input'),
            '012345',
        );
        await fireEvent.press(getByTestId('two-factor-submit-button'));

        await waitFor(() => {
            expect(verifyTwoFactorUseCase).toHaveBeenCalledWith(
                expect.objectContaining({
                    challengeToken: 'challenge',
                    otp: '012345',
                    storage: mockStorage,
                    onSuccess: mockRefresh,
                }),
            );
        });
    });

    it('does not call the use case with a malformed code', async () => {
        const { getByTestId } = await renderScreen();
        await fireEvent.changeText(getByTestId('two-factor-code-input'), '12a');
        await fireEvent.press(getByTestId('two-factor-submit-button'));

        await waitFor(() =>
            expect(verifyTwoFactorUseCase).not.toHaveBeenCalled(),
        );
    });

    it('shows the server message on a wrong code', async () => {
        mockedVerify.mockRejectedValue({
            errorCode: 'INVALID_TWO_FACTOR_CODE',
            userMessage: 'Ce code est invalide ou expiré.',
        });

        const { getByTestId, findByTestId } = await renderScreen();
        await fireEvent.changeText(
            getByTestId('two-factor-code-input'),
            '000000',
        );
        await fireEvent.press(getByTestId('two-factor-submit-button'));

        expect(await findByTestId('two-factor-error')).toBeTruthy();
    });

    it('resends a code and confirms without telling whether one left', async () => {
        mockedResend.mockResolvedValue({} as never);

        const { getByTestId, findByTestId } = await renderScreen();
        await fireEvent.press(getByTestId('two-factor-resend-button'));

        expect(mockedResend).toHaveBeenCalledWith('challenge');
        expect(
            await findByTestId('two-factor-resend-confirmation'),
        ).toBeTruthy();
    });

    it('confirms the resend even when the request fails', async () => {
        mockedResend.mockRejectedValue(new Error('network'));

        const { getByTestId, findByTestId } = await renderScreen();
        await fireEvent.press(getByTestId('two-factor-resend-button'));

        expect(
            await findByTestId('two-factor-resend-confirmation'),
        ).toBeTruthy();
    });

    it('says that the code already sent is still valid, and keeps the resend button', async () => {
        const { getByText, getByTestId } = await renderScreen(
            'EMAIL',
            'already-sent',
        );

        expect(getByText(/déjà été envoyé/)).toBeTruthy();
        expect(getByTestId('two-factor-resend-button')).toBeTruthy();
    });

    it('says that no code left at the daily quota, without a resend button', async () => {
        const { getByText, queryByTestId } = await renderScreen(
            'EMAIL',
            'quota-reached',
        );

        expect(getByText(/aucun nouveau code/)).toBeTruthy();
        expect(queryByTestId('two-factor-resend-button')).toBeNull();
    });

    describe('authenticator app (TOTP)', () => {
        it('asks for the app code, without any resend button', async () => {
            const { getByText, queryByTestId } = await renderScreen('TOTP');

            expect(getByText(/application d'authentification/)).toBeTruthy();
            expect(queryByTestId('two-factor-resend-button')).toBeNull();
        });

        it('sends the 6-digit app code, with no backup code option', async () => {
            mockedVerify.mockResolvedValue(undefined);
            const { getByTestId, getByText, queryByTestId } =
                await renderScreen('TOTP');

            expect(queryByTestId('two-factor-backup-toggle')).toBeNull();
            expect(getByText(/super administrateur/)).toBeTruthy();
            await fireEvent.changeText(
                getByTestId('two-factor-code-input'),
                '123456',
            );
            await fireEvent.press(getByTestId('two-factor-submit-button'));

            await waitFor(() =>
                expect(verifyTwoFactorUseCase).toHaveBeenCalledWith(
                    expect.objectContaining({ otp: '123456' }),
                ),
            );
        });

        it('refuses a code that is not 6 digits', async () => {
            const { getByTestId, findByText } = await renderScreen('TOTP');

            await fireEvent.changeText(
                getByTestId('two-factor-code-input'),
                'ABCD-EFGH',
            );
            await fireEvent.press(getByTestId('two-factor-submit-button'));

            expect(await findByText('Code invalide')).toBeTruthy();
            expect(verifyTwoFactorUseCase).not.toHaveBeenCalled();
        });

        it('opens the login recovery after too many failures', async () => {
            mockedVerify.mockRejectedValue({
                errorCode: 'LOGIN_RECOVERY_REQUIRED',
                userMessage: 'Un code vous a été envoyé par mail.',
            });
            const { getByTestId, queryByTestId } = await renderScreen('TOTP');

            await fireEvent.changeText(
                getByTestId('two-factor-code-input'),
                '000000',
            );
            await fireEvent.press(getByTestId('two-factor-submit-button'));

            await waitFor(() =>
                expect(navigation.navigate).toHaveBeenCalledWith(
                    'LoginRecoveryCode',
                    { email: 'a@test.com' },
                ),
            );
            expect(queryByTestId('two-factor-error')).toBeNull();
        });
    });

    it('goes back to the login screen', async () => {
        const { getByTestId } = await renderScreen();
        await fireEvent.press(getByTestId('two-factor-restart-button'));
        expect(navigation.navigate).toHaveBeenCalledWith('Login');
    });
});

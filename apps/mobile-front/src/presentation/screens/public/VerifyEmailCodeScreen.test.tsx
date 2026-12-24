import React from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { VerifyEmailCodeScreen } from './VerifyEmailCodeScreen';

jest.mock('../../../infrastructure/api/auth.api', () => ({
    verifyEmailCode: jest.fn(),
    resendVerification: jest.fn(),
}));

const mockHandleError = jest.fn();
jest.mock('../../hooks/useError', () => ({
    useError: () => ({ handleError: mockHandleError }),
}));

import {
    verifyEmailCode,
    resendVerification,
} from '../../../infrastructure/api/auth.api';

const mockedVerify = verifyEmailCode as jest.MockedFunction<
    typeof verifyEmailCode
>;
const mockedResend = resendVerification as jest.MockedFunction<
    typeof resendVerification
>;

const navigation = { navigate: jest.fn() };
const route = { params: { email: 'jane@test.com' } };

function renderScreen() {
    return render(
        <PaperProvider>
            <VerifyEmailCodeScreen
                navigation={navigation as never}
                route={route as never}
            />
        </PaperProvider>,
    );
}

describe('VerifyEmailCodeScreen (RNTL)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('shows the email the code was sent to, the code input and the resend link', async () => {
        const { getByTestId, getByText } = await renderScreen();

        expect(getByTestId('verify-email-info')).toBeTruthy();
        expect(getByText(/jane@test\.com/)).toBeTruthy();
        expect(getByTestId('verify-email-code-input')).toBeTruthy();
        expect(getByTestId('verify-email-code-submit-button')).toBeTruthy();
        expect(getByTestId('resend-verification-code-button')).toBeTruthy();
    });

    it('sends the route email and the typed code, then goes to Login with a success message', async () => {
        mockedVerify.mockResolvedValue({ data: { ok: true } } as never);
        const { getByTestId } = await renderScreen();

        await fireEvent.changeText(
            getByTestId('verify-email-code-input'),
            '042917',
        );
        await fireEvent.press(getByTestId('verify-email-code-submit-button'));

        await waitFor(() => {
            expect(verifyEmailCode).toHaveBeenCalledWith(
                'jane@test.com',
                '042917',
            );
        });
        await waitFor(() => {
            expect(navigation.navigate).toHaveBeenCalledWith('Login', {
                message:
                    'Email vérifié. Vous pouvez maintenant vous connecter.',
            });
        });
    });

    it('keeps the leading zeros of the code (sent as text)', async () => {
        mockedVerify.mockResolvedValue({ data: { ok: true } } as never);
        const { getByTestId } = await renderScreen();

        await fireEvent.changeText(
            getByTestId('verify-email-code-input'),
            '000123',
        );
        await fireEvent.press(getByTestId('verify-email-code-submit-button'));

        await waitFor(() => {
            expect(verifyEmailCode).toHaveBeenCalledWith(
                'jane@test.com',
                '000123',
            );
        });
    });

    it.each(['123', '12345a', ''])(
        'does not call the API when the code is %j (not 6 digits)',
        async (code) => {
            const { getByTestId } = await renderScreen();
            await fireEvent.changeText(
                getByTestId('verify-email-code-input'),
                code,
            );
            await fireEvent.press(
                getByTestId('verify-email-code-submit-button'),
            );

            await new Promise((r) => setTimeout(r, 0));

            expect(verifyEmailCode).not.toHaveBeenCalled();
            expect(navigation.navigate).not.toHaveBeenCalled();
        },
    );

    it('shows the server message and stays on the screen when the code is rejected', async () => {
        mockedVerify.mockRejectedValue({
            userMessage:
                'Ce code est invalide ou expiré. Demandez un nouveau code de vérification.',
            errorCode: 'INVALID_VERIFICATION_CODE',
        });
        const { getByTestId } = await renderScreen();

        await fireEvent.changeText(
            getByTestId('verify-email-code-input'),
            '000000',
        );
        await fireEvent.press(getByTestId('verify-email-code-submit-button'));

        await waitFor(() => {
            expect(mockHandleError).toHaveBeenCalledWith(
                'Ce code est invalide ou expiré. Demandez un nouveau code de vérification.',
            );
        });
        expect(navigation.navigate).not.toHaveBeenCalled();
    });

    it('falls back to a generic message when the error has no userMessage', async () => {
        mockedVerify.mockRejectedValue({});
        const { getByTestId } = await renderScreen();

        await fireEvent.changeText(
            getByTestId('verify-email-code-input'),
            '111111',
        );
        await fireEvent.press(getByTestId('verify-email-code-submit-button'));

        await waitFor(() => {
            expect(mockHandleError).toHaveBeenCalledWith(
                'Code invalide ou expiré.',
            );
        });
    });

    it('requests a NEW code for the route email and shows the confirmation', async () => {
        mockedResend.mockResolvedValue({ data: { ok: true } } as never);
        const { getByTestId, queryByTestId } = await renderScreen();
        expect(
            queryByTestId('resend-verification-code-confirmation'),
        ).toBeNull();

        await fireEvent.press(getByTestId('resend-verification-code-button'));

        await waitFor(() => {
            expect(resendVerification).toHaveBeenCalledWith('jane@test.com');
        });
        expect(
            getByTestId('resend-verification-code-confirmation'),
        ).toBeTruthy();
    });

    it('tells the user when the request fails, without claiming a code was sent', async () => {
        mockedResend.mockRejectedValue(new Error('network'));
        const { getByTestId, queryByTestId } = await renderScreen();

        await fireEvent.press(getByTestId('resend-verification-code-button'));

        await waitFor(() => {
            expect(mockHandleError).toHaveBeenCalledWith(
                "Impossible d'envoyer le code. Vérifiez votre connexion et réessayez.",
            );
        });
        expect(
            queryByTestId('resend-verification-code-confirmation'),
        ).toBeNull();
        // Le lien reste utilisable pour réessayer.
        expect(getByTestId('resend-verification-code-button')).toBeTruthy();
    });

    it('uses the server userMessage when the resend request fails with one', async () => {
        mockedResend.mockRejectedValue({ userMessage: 'Trop de demandes' });
        const { getByTestId } = await renderScreen();

        await fireEvent.press(getByTestId('resend-verification-code-button'));

        await waitFor(() => {
            expect(mockHandleError).toHaveBeenCalledWith('Trop de demandes');
        });
    });

    it('lets the user ask for another code after the first one (link stays available)', async () => {
        mockedResend.mockResolvedValue({ data: { ok: true } } as never);
        const { getByTestId } = await renderScreen();

        await fireEvent.press(getByTestId('resend-verification-code-button'));
        await waitFor(() =>
            expect(resendVerification).toHaveBeenCalledTimes(1),
        );
        await fireEvent.press(getByTestId('resend-verification-code-button'));
        await waitFor(() =>
            expect(resendVerification).toHaveBeenCalledTimes(2),
        );
    });

    it('goes back to the login screen without a message', async () => {
        const { getByTestId } = await renderScreen();
        await fireEvent.press(getByTestId('verify-email-back-to-login-button'));
        expect(navigation.navigate).toHaveBeenCalledWith('Login');
    });
});

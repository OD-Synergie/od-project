import React from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { ResetPasswordScreen } from './ResetPasswordScreen';

jest.mock('../../../infrastructure/api/auth.api', () => ({
    resetPassword: jest.fn(),
    forgotPassword: jest.fn(),
}));

const mockHandleError = jest.fn();
jest.mock('../../hooks/useError', () => ({
    useError: () => ({ handleError: mockHandleError }),
}));

import {
    resetPassword,
    forgotPassword,
} from '../../../infrastructure/api/auth.api';

const mockedReset = resetPassword as jest.MockedFunction<typeof resetPassword>;
const mockedForgot = forgotPassword as jest.MockedFunction<
    typeof forgotPassword
>;

const navigation = { navigate: jest.fn() };
const route = { params: { email: 'jane@test.com' } };

function renderScreen() {
    return render(
        <PaperProvider>
            <ResetPasswordScreen
                navigation={navigation as never}
                route={route as never}
            />
        </PaperProvider>,
    );
}

async function submit(
    screen: Awaited<ReturnType<typeof renderScreen>>,
    code: string,
    password: string,
) {
    await fireEvent.changeText(
        screen.getByTestId('reset-password-code-input'),
        code,
    );
    await fireEvent.changeText(
        screen.getByTestId('reset-password-new-password-input'),
        password,
    );
    await fireEvent.press(screen.getByTestId('reset-password-submit-button'));
}

describe('ResetPasswordScreen (RNTL)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('sends the code and new password, then returns to login', async () => {
        mockedReset.mockResolvedValue({} as never);
        const screen = await renderScreen();

        await submit(screen, '012345', 'NewPassword123!');

        await waitFor(() =>
            expect(navigation.navigate).toHaveBeenCalledWith('Login', {
                message: expect.stringContaining('Mot de passe modifié'),
            }),
        );
        expect(mockedReset).toHaveBeenCalledWith(
            'jane@test.com',
            '012345',
            'NewPassword123!',
        );
    });

    it('reports the error and stays on the screen when the code is refused', async () => {
        mockedReset.mockRejectedValue({ userMessage: 'Code expiré' });
        const screen = await renderScreen();

        await submit(screen, '000000', 'NewPassword123!');

        await waitFor(() =>
            expect(mockHandleError).toHaveBeenCalledWith('Code expiré'),
        );
        expect(navigation.navigate).not.toHaveBeenCalled();
    });

    it('does not call the API with a short code or a weak password', async () => {
        const screen = await renderScreen();

        await submit(screen, '123', 'weak');

        expect(mockedReset).not.toHaveBeenCalled();
    });

    it('requests a new code', async () => {
        mockedForgot.mockResolvedValue({} as never);
        const screen = await renderScreen();

        await fireEvent.press(
            screen.getByTestId('reset-password-resend-button'),
        );

        await waitFor(() =>
            expect(
                screen.getByTestId('reset-password-resend-confirmation'),
            ).toBeTruthy(),
        );
        expect(mockedForgot).toHaveBeenCalledWith('jane@test.com');
    });

    it('reports a failed resend', async () => {
        mockedForgot.mockRejectedValue({});
        const screen = await renderScreen();

        await fireEvent.press(
            screen.getByTestId('reset-password-resend-button'),
        );

        await waitFor(() => expect(mockHandleError).toHaveBeenCalled());
    });

    it('goes back to the login screen', async () => {
        const screen = await renderScreen();

        await fireEvent.press(
            screen.getByTestId('reset-password-back-to-login-button'),
        );

        expect(navigation.navigate).toHaveBeenCalledWith('Login');
    });
});

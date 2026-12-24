import React from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { ForgotPasswordScreen } from './ForgotPasswordScreen';

jest.mock('../../../infrastructure/api/auth.api', () => ({
    forgotPassword: jest.fn(),
}));

import { forgotPassword } from '../../../infrastructure/api/auth.api';

const mockedForgotPassword = forgotPassword as jest.MockedFunction<
    typeof forgotPassword
>;

const mockHandleError = jest.fn();
jest.mock('../../hooks/useError', () => ({
    useError: () => ({ handleError: mockHandleError }),
}));

const navigation = { navigate: jest.fn() };
const route = { params: undefined };

function renderScreen() {
    return render(
        <PaperProvider>
            <ForgotPasswordScreen
                navigation={navigation as never}
                route={route as never}
            />
        </PaperProvider>,
    );
}

describe('ForgotPasswordScreen (RNTL)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('sends the email and moves on to the code entry', async () => {
        mockedForgotPassword.mockResolvedValue({} as never);
        const { getByTestId } = await renderScreen();

        await fireEvent.changeText(
            getByTestId('forgot-password-email-input'),
            'jane@test.com',
        );
        await fireEvent.press(getByTestId('forgot-password-submit-button'));

        await waitFor(() =>
            expect(navigation.navigate).toHaveBeenCalledWith('ResetPassword', {
                email: 'jane@test.com',
            }),
        );
        expect(mockedForgotPassword).toHaveBeenCalledWith('jane@test.com');
    });

    it('reports the error and stays on the screen when the request fails', async () => {
        mockedForgotPassword.mockRejectedValue(new Error('network'));
        const { getByTestId } = await renderScreen();

        await fireEvent.changeText(
            getByTestId('forgot-password-email-input'),
            'jane@test.com',
        );
        await fireEvent.press(getByTestId('forgot-password-submit-button'));

        await waitFor(() => expect(mockHandleError).toHaveBeenCalled());
        expect(navigation.navigate).not.toHaveBeenCalled();
    });

    it('does not call the API with an invalid email', async () => {
        const { getByTestId } = await renderScreen();

        await fireEvent.changeText(
            getByTestId('forgot-password-email-input'),
            'not-an-email',
        );
        await fireEvent.press(getByTestId('forgot-password-submit-button'));

        expect(mockedForgotPassword).not.toHaveBeenCalled();
    });

    it('goes back to the login screen', async () => {
        const { getByTestId } = await renderScreen();

        await fireEvent.press(
            getByTestId('forgot-password-back-to-login-button'),
        );

        expect(navigation.navigate).toHaveBeenCalledWith('Login');
    });
});

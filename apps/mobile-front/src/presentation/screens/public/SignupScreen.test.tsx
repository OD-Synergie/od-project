import React from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { SignupScreen } from './SignupScreen';

jest.mock('../../../application/usecases/auth/signup.usecase', () => ({
    signupUseCase: jest.fn(),
}));

const mockHandleError = jest.fn();

jest.mock('../../hooks/useError', () => ({
    useError: () => ({ handleError: mockHandleError }),
}));

import { signupUseCase } from '../../../application/usecases/auth/signup.usecase';

const mockedSignupUseCase = signupUseCase as jest.MockedFunction<
    typeof signupUseCase
>;

const navigation = { navigate: jest.fn() };
const route = { params: {} };

function renderScreen() {
    return render(
        <PaperProvider>
            <SignupScreen
                navigation={navigation as never}
                route={route as never}
            />
        </PaperProvider>,
    );
}

async function fillValidForm(
    getByTestId: (id: string) => Parameters<typeof fireEvent.changeText>[0],
) {
    await fireEvent.changeText(getByTestId('signup-firstname-input'), 'Jane');
    await fireEvent.changeText(getByTestId('signup-lastname-input'), 'Doe');
    await fireEvent.changeText(
        getByTestId('signup-email-input'),
        'jane@test.com',
    );
    await fireEvent.changeText(
        getByTestId('signup-password-input'),
        'Password123!',
    );
    await fireEvent.changeText(
        getByTestId('signup-birthdate-input'),
        '1995-06-15',
    );
    // SegmentedButtons : on presse le segment correspondant à MALE
    await fireEvent.press(getByTestId('signup-gender-male'));
}

/** Message de chaque champ laissé vide, dans l'ordre de l'écran. */
const MESSAGES = {
    firstName: 'Le prénom est requis',
    lastName: 'Le nom est requis',
    gender: 'Le sexe est requis',
    birthdate: 'La date de naissance est requise',
    email: "Format d'email invalide",
    password:
        'Le mot de passe doit contenir au moins 12 caractères, dont une majuscule, une minuscule, un chiffre et un caractère spécial.',
};

function shownMessages(queryByText: (text: string) => unknown): string[] {
    return Object.values(MESSAGES).filter((m) => queryByText(m) !== null);
}

describe('SignupScreen (RNTL)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('renders all form fields and the submit button', async () => {
        const { getByTestId } = await renderScreen();

        expect(getByTestId('signup-firstname-input')).toBeTruthy();
        expect(getByTestId('signup-lastname-input')).toBeTruthy();
        expect(getByTestId('signup-email-input')).toBeTruthy();
        expect(getByTestId('signup-password-input')).toBeTruthy();
        expect(getByTestId('signup-birthdate-input')).toBeTruthy();
        expect(getByTestId('signup-submit-button')).toBeTruthy();
    });

    it('calls signupUseCase with form data when submitted with valid input', async () => {
        mockedSignupUseCase.mockResolvedValue(undefined);

        const { getByTestId } = await renderScreen();

        await fillValidForm(getByTestId);
        await fireEvent.press(getByTestId('signup-submit-button'));

        await waitFor(() => {
            expect(signupUseCase).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    email: 'jane@test.com',
                    password: 'Password123!',
                    firstName: 'Jane',
                    lastName: 'Doe',
                    gender: 'MALE',
                    birthdate: '1995-06-15',
                }),
            });
        });
    });

    it('opens the verification-code screen with the typed email after successful signup', async () => {
        mockedSignupUseCase.mockResolvedValue(undefined);

        const { getByTestId } = await renderScreen();

        await fillValidForm(getByTestId);
        await fireEvent.press(getByTestId('signup-submit-button'));

        await waitFor(() => {
            expect(navigation.navigate).toHaveBeenCalledWith(
                'VerifyEmailCode',
                {
                    email: 'jane@test.com',
                },
            );
        });
    });

    describe('form validation', () => {
        it('explains every empty field and does not sign up', async () => {
            const { getByTestId, findByText, queryByText } =
                await renderScreen();

            await fireEvent.press(getByTestId('signup-submit-button'));

            await findByText(MESSAGES.firstName);
            expect(shownMessages(queryByText)).toEqual(Object.values(MESSAGES));
            expect(signupUseCase).not.toHaveBeenCalled();
        });

        // Un seul champ incorrect à la fois, les autres étant valides : seul
        // son message s'affiche.
        it.each([
            {
                label: 'an email without domain',
                field: 'email',
                value: 'jane@',
                message: MESSAGES.email,
            },
            {
                label: 'an email without @',
                field: 'email',
                value: 'jane.test.com',
                message: MESSAGES.email,
            },
            {
                label: 'a password one character too short',
                field: 'password',
                value: 'Password12!',
                message: MESSAGES.password,
            },
            {
                label: 'a password without special character',
                field: 'password',
                value: 'Password1234',
                message: MESSAGES.password,
            },
            {
                label: 'a birthdate in the future',
                field: 'birthdate',
                value: '2999-01-01',
                message: 'La date de naissance ne peut pas être dans le futur',
            },
        ])(
            'refuses $label and does not sign up',
            async ({ field, value, message }) => {
                const { getByTestId, findByText, queryByText } =
                    await renderScreen();

                await fillValidForm(getByTestId);
                await fireEvent.changeText(
                    getByTestId(`signup-${field}-input`),
                    value,
                );
                await fireEvent.press(getByTestId('signup-submit-button'));

                await findByText(message);
                expect(
                    shownMessages(queryByText).filter((m) => m !== message),
                ).toEqual([]);
                expect(signupUseCase).not.toHaveBeenCalled();
            },
        );
    });

    it('calls handleError with the userMessage when signupUseCase throws', async () => {
        mockedSignupUseCase.mockRejectedValue({
            userMessage: 'Email déjà utilisé',
        });

        const { getByTestId } = await renderScreen();

        await fillValidForm(getByTestId);
        await fireEvent.press(getByTestId('signup-submit-button'));

        await waitFor(() => {
            expect(mockHandleError).toHaveBeenCalledWith('Email déjà utilisé');
        });
    });

    it('falls back to a generic message when the error has no userMessage', async () => {
        mockedSignupUseCase.mockRejectedValue(new Error('Network'));

        const { getByTestId } = await renderScreen();

        await fillValidForm(getByTestId);
        await fireEvent.press(getByTestId('signup-submit-button'));

        await waitFor(() => {
            expect(mockHandleError).toHaveBeenCalledWith(
                "Erreur lors de l'inscription",
            );
        });
    });

    it('navigates to the Login screen when the login link is tapped', async () => {
        const { getByTestId } = await renderScreen();

        await fireEvent.press(getByTestId('signup-login-link'));

        expect(navigation.navigate).toHaveBeenCalledWith('Login');
    });
});

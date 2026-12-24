import React from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { ProfileScreen } from './ProfileScreen';

jest.mock('../../../application/usecases/user/load-profile.usecase', () => ({
    loadProfileUseCase: jest.fn(),
}));
jest.mock('../../../infrastructure/api/users.api', () => ({
    deleteUser: jest.fn(),
    updateRgpdConsent: jest.fn(),
}));

const mockLogout = jest.fn();
const mockHandleError = jest.fn();
jest.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({
        user: {
            id: 'user-1',
            firstName: 'Jane',
            lastName: 'Doe',
            email: 'jane@test.com',
            role: 'USER',
        },
        logout: mockLogout,
    }),
}));
jest.mock('./ChangePasswordSection', () => ({
    ChangePasswordSection: () => null,
}));
jest.mock('../../hooks/useError', () => ({
    useError: () => ({ handleError: mockHandleError }),
}));

import { loadProfileUseCase } from '../../../application/usecases/user/load-profile.usecase';
import { deleteUser } from '../../../infrastructure/api/users.api';

const mockedLoadProfile = loadProfileUseCase as jest.MockedFunction<
    typeof loadProfileUseCase
>;
const mockedDeleteUser = deleteUser as jest.MockedFunction<typeof deleteUser>;

const profile = {
    id: 'user-1',
    firstName: 'Jane',
    lastName: 'Doe',
    email: 'jane@test.com',
    role: 'USER',
    userInfos: {
        gender: 'FEMALE',
        birthdate: '1995-06-15',
        rgpdConsent: true,
    },
};

// Aplatit le contenu textuel d'un nœud RN (children string ou tableau).
function nodeText(node: { props: Record<string, unknown> }): string {
    const children = node.props.children;
    if (Array.isArray(children)) {
        return children.map((c) => (c == null ? '' : String(c))).join('');
    }
    return children == null ? '' : String(children);
}

function renderScreen() {
    return render(
        <PaperProvider>
            <ProfileScreen />
        </PaperProvider>,
    );
}

describe('ProfileScreen (RNTL)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('loads and renders the profile (name, email, role, gender)', async () => {
        mockedLoadProfile.mockResolvedValue(profile as never);

        const { findByTestId, getByTestId } = await renderScreen();

        // Apparaît une fois le chargement terminé (ActivityIndicator -> contenu).
        await findByTestId('profile-screen');
        expect(nodeText(getByTestId('profile-name'))).toContain('Jane');
        expect(nodeText(getByTestId('profile-email'))).toContain(
            'jane@test.com',
        );
        expect(nodeText(getByTestId('profile-gender'))).toContain('Femme');
        // Date complète au format français (sans décalage de fuseau).
        expect(nodeText(getByTestId('profile-birthdate'))).toContain(
            '15/06/1995',
        );
    });

    it('reports a load failure through the error handler', async () => {
        mockedLoadProfile.mockRejectedValue({
            userMessage: 'Profil indisponible',
        });

        await renderScreen();

        await waitFor(() =>
            expect(mockHandleError).toHaveBeenCalledWith('Profil indisponible'),
        );
    });

    async function openDialogAndType(
        api: Awaited<ReturnType<typeof renderScreen>>,
        password: string,
    ) {
        await fireEvent.press(await api.findByTestId('profile-delete-button'));
        await fireEvent.changeText(
            await api.findByTestId('profile-delete-password-input'),
            password,
        );
    }

    it('asks for the password then deletes the account and logs out', async () => {
        mockedLoadProfile.mockResolvedValue(profile as never);
        mockedDeleteUser.mockResolvedValue(undefined as never);

        const screen = await renderScreen();
        await openDialogAndType(screen, 'Secret123!');
        await fireEvent.press(
            await screen.findByTestId('profile-delete-confirm-button'),
        );

        await waitFor(() =>
            expect(deleteUser).toHaveBeenCalledWith('user-1', 'Secret123!'),
        );
        expect(mockLogout).toHaveBeenCalled();
    });

    it('does not call the API when no password is typed', async () => {
        mockedLoadProfile.mockResolvedValue(profile as never);

        const screen = await renderScreen();
        await fireEvent.press(
            await screen.findByTestId('profile-delete-button'),
        );
        await fireEvent.press(
            await screen.findByTestId('profile-delete-confirm-button'),
        );

        expect(deleteUser).not.toHaveBeenCalled();
    });

    it.each([
        ['INVALID_PASSWORD', 'Mot de passe incorrect'],
        ['LAST_ADMIN', 'Impossible de supprimer le dernier administrateur'],
    ])(
        'shows %s inside the dialog without logging out',
        async (errorCode, userMessage) => {
            mockedLoadProfile.mockResolvedValue(profile as never);
            mockedDeleteUser.mockRejectedValue({ errorCode, userMessage });

            const screen = await renderScreen();
            await openDialogAndType(screen, 'wrong');
            await fireEvent.press(
                await screen.findByTestId('profile-delete-confirm-button'),
            );

            const errorNode = await screen.findByTestId('profile-delete-error');
            expect(nodeText(errorNode)).toBe(userMessage);
            expect(mockLogout).not.toHaveBeenCalled();
            expect(mockHandleError).not.toHaveBeenCalled();
        },
    );

    it('reports an unexpected failure through the error handler', async () => {
        mockedLoadProfile.mockResolvedValue(profile as never);
        mockedDeleteUser.mockRejectedValue({
            errorCode: 'OTHER',
            userMessage: 'Mot de passe incorrect',
        });

        const screen = await renderScreen();
        await openDialogAndType(screen, 'x');
        await fireEvent.press(
            await screen.findByTestId('profile-delete-confirm-button'),
        );

        await waitFor(() =>
            expect(mockHandleError).toHaveBeenCalledWith(
                'Mot de passe incorrect',
            ),
        );
        expect(mockLogout).not.toHaveBeenCalled();
    });
});

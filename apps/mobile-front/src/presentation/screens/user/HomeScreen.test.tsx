import React from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, fireEvent } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { HomeScreen } from './HomeScreen';
import { UserRole } from '../../../types/auth';

const mockLogout = jest.fn();
const mockAuth: {
    user: object | undefined;
    logout: ReturnType<typeof jest.fn>;
} = {
    user: undefined,
    logout: mockLogout,
};

jest.mock('../../hooks/useAuth', () => ({
    useAuth: () => mockAuth,
}));

const navigation = { navigate: jest.fn() };

const baseUser = {
    id: 'user-1',
    firstName: 'Jane',
    lastName: 'Doe',
    email: 'jane@test.com',
    role: UserRole.USER,
};

function renderScreen() {
    return render(
        <PaperProvider>
            <HomeScreen navigation={navigation as never} route={{} as never} />
        </PaperProvider>,
    );
}

describe('HomeScreen (RNTL)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockAuth.user = { ...baseUser };
    });

    it('greets the user with first name and email', async () => {
        const { getByTestId, getByText } = await renderScreen();

        expect(getByTestId('home-screen')).toBeTruthy();
        expect(getByText('Bienvenue, Jane !')).toBeTruthy();
        expect(getByText('jane@test.com')).toBeTruthy();
    });

    it('navigates to Profile when the profile button is pressed', async () => {
        const { getByTestId } = await renderScreen();

        await fireEvent.press(getByTestId('home-profile-button'));

        expect(navigation.navigate).toHaveBeenCalledWith('Profile');
    });

    it('logs out when the logout button is pressed', async () => {
        const { getByTestId } = await renderScreen();

        await fireEvent.press(getByTestId('home-logout-button'));

        expect(mockLogout).toHaveBeenCalled();
    });
});

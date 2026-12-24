import React, { useContext } from 'react';
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { View, Text, Pressable, Alert } from 'react-native';
import { AuthProvider, AuthContext } from './AuthProvider';
import { ErrorProvider } from './ErrorProvider';
import type { SecureStoragePort } from '../../domain/ports/secure-storage.port';
import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('../../infrastructure/api/auth.api', () => ({
    getMe: jest.fn(),
    logoutApi: jest.fn(),
}));

import * as authApi from '../../infrastructure/api/auth.api';

const mockedGetMe = authApi.getMe as jest.MockedFunction<typeof authApi.getMe>;
const mockedLogoutApi = authApi.logoutApi as jest.MockedFunction<
    typeof authApi.logoutApi
>;

const mockStorage: SecureStoragePort = {
    getAccessToken: jest
        .fn<() => Promise<string | null>>()
        .mockResolvedValue(null),
    setAccessToken: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    getRefreshToken: jest
        .fn<() => Promise<string | null>>()
        .mockResolvedValue(null),
    setRefreshToken: jest
        .fn<() => Promise<void>>()
        .mockResolvedValue(undefined),
    clearTokens: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    getDeviceId: jest
        .fn<() => Promise<string | null>>()
        .mockResolvedValue(null),
    setDeviceId: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    getTrustToken: jest.fn(() => Promise.resolve(null)),
    setTrustToken: jest.fn(() => Promise.resolve()),
    clearTrustToken: jest.fn(() => Promise.resolve()),
};

const mockUser = {
    id: '1',
    email: 'test@test.com',
    firstName: 'John',
    lastName: 'Doe',
    role: 'USER',
};

let lastRefreshResult: unknown = undefined;

function TestConsumer() {
    const ctx = useContext(AuthContext);
    return (
        <View>
            <Text testID="loading">{String(ctx?.loading)}</Text>
            <Text testID="authenticated">{String(ctx?.isAuthenticated)}</Text>
            <Text testID="unavailable">{String(ctx?.unavailable)}</Text>
            <Text testID="user">{ctx?.user?.firstName || 'null'}</Text>
            <Text testID="user-is-null">{String(ctx?.user === null)}</Text>
            <Pressable testID="logout" onPress={() => ctx?.logout()}>
                <Text>logout</Text>
            </Pressable>
            <Pressable
                testID="refresh"
                onPress={async () => {
                    lastRefreshResult = await ctx?.refresh();
                }}
            >
                <Text>refresh</Text>
            </Pressable>
        </View>
    );
}

function renderWithProviders() {
    return render(
        <ErrorProvider>
            <AuthProvider storage={mockStorage}>
                <TestConsumer />
            </AuthProvider>
        </ErrorProvider>,
    );
}

describe('AuthProvider', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(Alert, 'alert').mockImplementation(() => {});
        lastRefreshResult = undefined;
    });

    // ============================================
    // Mount + initial state
    // ============================================
    it('purges a session left by a previous install before reading the current one', async () => {
        await AsyncStorage.clear();
        mockedGetMe.mockResolvedValue(mockUser as never);

        const utils = await renderWithProviders();

        await waitFor(() => {
            expect(utils.getByTestId('loading').props.children).toBe('false');
        });
        const clearOrder = (mockStorage.clearTokens as jest.Mock).mock
            .invocationCallOrder[0]!;
        expect(clearOrder).toBeLessThan(
            mockedGetMe.mock.invocationCallOrder[0]!,
        );
    });

    it('starts with loading=true and resolves to authenticated when getMe succeeds', async () => {
        let resolveGetMe: (v: unknown) => void = () => {};
        mockedGetMe.mockReturnValue(
            new Promise((resolve) => {
                resolveGetMe = resolve;
            }) as never,
        );

        const utils = await renderWithProviders();

        expect(utils.getByTestId('loading').props.children).toBe('true');
        expect(utils.getByTestId('authenticated').props.children).toBe('false');
        expect(utils.getByTestId('unavailable').props.children).toBe('false');

        resolveGetMe(mockUser);

        await waitFor(() => {
            expect(utils.getByTestId('loading').props.children).toBe('false');
        });
        expect(utils.getByTestId('user').props.children).toBe('John');
        expect(utils.getByTestId('authenticated').props.children).toBe('true');
    });

    it('offers a retry, not a logout, when the server is unreachable on cold boot', async () => {
        mockedGetMe.mockRejectedValue(new Error('Network Error'));

        const { getByTestId } = await renderWithProviders();
        await waitFor(() => {
            expect(getByTestId('unavailable').props.children).toBe('true');
        });
        expect(getByTestId('loading').props.children).toBe('false');
        expect(getByTestId('authenticated').props.children).toBe('false');

        // Toujours en panne, puis rétabli.
        await act(async () => {
            fireEvent.press(getByTestId('refresh'));
        });
        await waitFor(() => {
            expect(getByTestId('loading').props.children).toBe('false');
        });
        expect(getByTestId('unavailable').props.children).toBe('true');

        mockedGetMe.mockResolvedValue(mockUser as never);
        await act(async () => {
            fireEvent.press(getByTestId('refresh'));
        });
        await waitFor(() => {
            expect(getByTestId('authenticated').props.children).toBe('true');
        });
        expect(getByTestId('unavailable').props.children).toBe('false');

        // La panne est oubliée : se déconnecter mène à la connexion, pas à
        // l'écran « serveur injoignable ».
        await fireEvent.press(getByTestId('logout'));
        expect(getByTestId('authenticated').props.children).toBe('false');
        expect(getByTestId('unavailable').props.children).toBe('false');
    });

    it('sends back to the login when the server refuses the session after an outage', async () => {
        mockedGetMe
            .mockRejectedValueOnce(new Error('Network Error'))
            .mockRejectedValueOnce({ response: { status: 401 } } as never);

        const { getByTestId } = await renderWithProviders();
        await waitFor(() => {
            expect(getByTestId('unavailable').props.children).toBe('true');
        });

        await fireEvent.press(getByTestId('refresh'));

        await waitFor(() => {
            expect(getByTestId('unavailable').props.children).toBe('false');
        });
        expect(getByTestId('authenticated').props.children).toBe('false');
    });

    it('sets user to null when the server refuses the session on cold boot', async () => {
        mockedGetMe.mockRejectedValue({ response: { status: 401 } });

        const { getByTestId } = await renderWithProviders();

        await waitFor(() => {
            expect(getByTestId('loading').props.children).toBe('false');
        });
        expect(getByTestId('user').props.children).toBe('null');
        expect(getByTestId('user-is-null').props.children).toBe('true');
        expect(getByTestId('authenticated').props.children).toBe('false');
        expect(getByTestId('unavailable').props.children).toBe('false');
    });

    // ============================================
    // logout
    // ============================================
    it('clears tokens and resets user on logout', async () => {
        mockedGetMe.mockResolvedValue(mockUser as never);
        mockedLogoutApi.mockResolvedValue({} as never);

        const { getByTestId } = await renderWithProviders();
        await waitFor(() =>
            expect(getByTestId('loading').props.children).toBe('false'),
        );

        await fireEvent.press(getByTestId('logout'));

        expect(mockStorage.clearTokens).toHaveBeenCalled();
        expect(getByTestId('user').props.children).toBe('null');
        expect(getByTestId('authenticated').props.children).toBe('false');
    });

    it('still clears tokens silently (no error alert) when logoutApi fails', async () => {
        // La déconnexion est un teardown : un échec serveur (token déjà invalide
        // après auto-suppression, réseau coupé…) ne doit PAS afficher d'erreur.
        mockedGetMe.mockResolvedValue(mockUser as never);
        mockedLogoutApi.mockRejectedValue({
            userMessage: 'Erreur réseau',
        });

        const { getByTestId } = await renderWithProviders();
        await waitFor(() =>
            expect(getByTestId('loading').props.children).toBe('false'),
        );

        await fireEvent.press(getByTestId('logout'));

        expect(mockStorage.clearTokens).toHaveBeenCalled();
        expect(getByTestId('user').props.children).toBe('null');
        expect(getByTestId('authenticated').props.children).toBe('false');
        expect(Alert.alert).not.toHaveBeenCalled();
    });

    it('retries the token removal when the keychain fails during the logout', async () => {
        mockedGetMe.mockResolvedValue(mockUser as never);
        mockedLogoutApi.mockResolvedValue({} as never);

        const { getByTestId } = await renderWithProviders();
        await waitFor(() =>
            expect(getByTestId('loading').props.children).toBe('false'),
        );
        (mockStorage.clearTokens as jest.Mock).mockClear();
        (
            mockStorage.clearTokens as jest.MockedFunction<() => Promise<void>>
        ).mockRejectedValueOnce(new Error('keychain'));

        await fireEvent.press(getByTestId('logout'));

        await waitFor(() =>
            expect(mockStorage.clearTokens).toHaveBeenCalledTimes(2),
        );
        expect(getByTestId('authenticated').props.children).toBe('false');
    });

    // ============================================
    // refresh
    // ============================================
    it('refresh() shows the loading state while the profile reloads', async () => {
        let resolveRefresh: (v: unknown) => void = () => {};
        mockedGetMe
            .mockResolvedValueOnce(mockUser as never)
            .mockReturnValueOnce(
                new Promise((resolve) => {
                    resolveRefresh = resolve;
                }) as never,
            );

        const { getByTestId } = await renderWithProviders();
        await waitFor(() =>
            expect(getByTestId('loading').props.children).toBe('false'),
        );

        // L'appui attend la fin du rechargement, retenue ici : pas d'await.
        const pressing = fireEvent.press(getByTestId('refresh'));
        await waitFor(() =>
            expect(getByTestId('loading').props.children).toBe('true'),
        );

        await act(async () => {
            resolveRefresh(mockUser);
            await pressing;
        });
        expect(getByTestId('loading').props.children).toBe('false');
    });

    it('refresh() returns the updated user and updates state', async () => {
        const updatedUser = { ...mockUser, firstName: 'Jane' };
        mockedGetMe
            .mockResolvedValueOnce(mockUser as never)
            .mockResolvedValueOnce(updatedUser as never);

        const { getByTestId } = await renderWithProviders();
        await waitFor(() =>
            expect(getByTestId('loading').props.children).toBe('false'),
        );

        await fireEvent.press(getByTestId('refresh'));

        await waitFor(() =>
            expect(getByTestId('user').props.children).toBe('Jane'),
        );
        expect(lastRefreshResult).toEqual(updatedUser);
    });

    it('refresh() keeps the user on a transient failure (network, 500)', async () => {
        mockedGetMe
            .mockResolvedValueOnce(mockUser as never)
            .mockRejectedValueOnce(new Error('Network Error'));

        const { getByTestId } = await renderWithProviders();
        await waitFor(() =>
            expect(getByTestId('loading').props.children).toBe('false'),
        );

        await fireEvent.press(getByTestId('refresh'));

        await waitFor(() =>
            expect(getByTestId('loading').props.children).toBe('false'),
        );
        expect(getByTestId('authenticated').props.children).toBe('true');
        expect(lastRefreshResult).toEqual(mockUser);
    });

    it('refresh() returns null and clears user when the session is rejected', async () => {
        mockedGetMe
            .mockResolvedValueOnce(mockUser as never)
            .mockRejectedValueOnce({ response: { status: 401 } } as never);

        const { getByTestId } = await renderWithProviders();
        await waitFor(() =>
            expect(getByTestId('loading').props.children).toBe('false'),
        );

        await fireEvent.press(getByTestId('refresh'));

        await waitFor(() =>
            expect(getByTestId('user').props.children).toBe('null'),
        );
        expect(lastRefreshResult).toBeNull();
        expect(getByTestId('authenticated').props.children).toBe('false');
    });
});

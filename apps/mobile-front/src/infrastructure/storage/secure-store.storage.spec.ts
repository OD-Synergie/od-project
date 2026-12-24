import { describe, it, expect, jest, beforeEach } from '@jest/globals';

// Spies explicites (plutôt que le mock in-memory par défaut) pour asserter les
// clés exactes et l'option de sécurité keychain — contrat load-bearing.
jest.mock('expo-secure-store', () => ({
    getItemAsync: jest.fn(),
    setItemAsync: jest.fn(),
    deleteItemAsync: jest.fn(),
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY',
}));

import * as SecureStore from 'expo-secure-store';
import { secureStorage } from './secure-store.storage';

const SECURE_OPTIONS = {
    keychainAccessible: 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY',
};

describe('secureStorage', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('access token', () => {
        it('reads the access token under the "accessToken" key', async () => {
            jest.mocked(SecureStore.getItemAsync).mockResolvedValue('access-1');

            const result = await secureStorage.getAccessToken();

            expect(SecureStore.getItemAsync).toHaveBeenCalledWith(
                'accessToken',
            );
            expect(result).toBe('access-1');
        });

        it('returns null when no access token is stored', async () => {
            jest.mocked(SecureStore.getItemAsync).mockResolvedValue(null);
            expect(await secureStorage.getAccessToken()).toBeNull();
        });

        it('writes the access token with the device-only keychain option', async () => {
            await secureStorage.setAccessToken('access-1');

            expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
                'accessToken',
                'access-1',
                SECURE_OPTIONS,
            );
        });
    });

    describe('refresh token', () => {
        it('reads the refresh token under the "refreshToken" key', async () => {
            jest.mocked(SecureStore.getItemAsync).mockResolvedValue(
                'refresh-1',
            );

            const result = await secureStorage.getRefreshToken();

            expect(SecureStore.getItemAsync).toHaveBeenCalledWith(
                'refreshToken',
            );
            expect(result).toBe('refresh-1');
        });

        it('writes the refresh token with the device-only keychain option', async () => {
            await secureStorage.setRefreshToken('refresh-1');

            expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
                'refreshToken',
                'refresh-1',
                SECURE_OPTIONS,
            );
        });
    });

    describe('clearTokens', () => {
        it('deletes both the access and refresh tokens', async () => {
            await secureStorage.clearTokens();

            expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(
                'accessToken',
            );
            expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(
                'refreshToken',
            );
            expect(SecureStore.deleteItemAsync).toHaveBeenCalledTimes(2);
        });

        it('keeps the device id (it must survive logout)', async () => {
            await secureStorage.clearTokens();

            expect(SecureStore.deleteItemAsync).not.toHaveBeenCalledWith(
                'deviceId',
            );
        });
    });

    describe('device id', () => {
        it('reads the device id under the "deviceId" key', async () => {
            jest.mocked(SecureStore.getItemAsync).mockResolvedValue('device-1');

            expect(await secureStorage.getDeviceId()).toBe('device-1');
            expect(SecureStore.getItemAsync).toHaveBeenCalledWith('deviceId');
        });

        it('returns null when no device id is stored', async () => {
            jest.mocked(SecureStore.getItemAsync).mockResolvedValue(null);
            expect(await secureStorage.getDeviceId()).toBeNull();
        });

        it('writes the device id with the device-only keychain option', async () => {
            await secureStorage.setDeviceId('device-1');

            expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
                'deviceId',
                'device-1',
                SECURE_OPTIONS,
            );
        });
    });

    describe('trust token (second facteur)', () => {
        it('reads, writes with the device-only option and deletes under "twoFactorTrust"', async () => {
            jest.mocked(SecureStore.getItemAsync).mockResolvedValue('trust-1');
            expect(await secureStorage.getTrustToken()).toBe('trust-1');
            expect(SecureStore.getItemAsync).toHaveBeenCalledWith(
                'twoFactorTrust',
            );

            await secureStorage.setTrustToken('trust-2');
            expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
                'twoFactorTrust',
                'trust-2',
                SECURE_OPTIONS,
            );

            await secureStorage.clearTrustToken();
            expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(
                'twoFactorTrust',
            );
        });

        it('survives the logout: clearTokens leaves it alone', async () => {
            await secureStorage.clearTokens();
            expect(SecureStore.deleteItemAsync).not.toHaveBeenCalledWith(
                'twoFactorTrust',
            );
        });
    });
});

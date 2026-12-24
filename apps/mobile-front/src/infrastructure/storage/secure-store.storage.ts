import * as SecureStore from 'expo-secure-store';
import type { SecureStoragePort } from '../../domain/ports/secure-storage.port';

const ACCESS_TOKEN_KEY = 'accessToken';
const REFRESH_TOKEN_KEY = 'refreshToken';
const DEVICE_ID_KEY = 'deviceId';
const TRUST_TOKEN_KEY = 'twoFactorTrust';

// AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY : token accessible aux tâches de fond
// après le premier unlock post-reboot, jamais synchronisé via iCloud ni
// restauré sur un autre appareil. Pour exiger une auth
// biométrique avant lecture, passer `requireAuthentication: true` (non activé
// ici car déclencherait un re-prompt à chaque accès au token).
const SECURE_OPTIONS: SecureStore.SecureStoreOptions = {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export const secureStorage: SecureStoragePort = {
    async getAccessToken(): Promise<string | null> {
        return SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
    },

    async setAccessToken(token: string): Promise<void> {
        await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, token, SECURE_OPTIONS);
    },

    async getRefreshToken(): Promise<string | null> {
        return SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
    },

    async setRefreshToken(token: string): Promise<void> {
        await SecureStore.setItemAsync(
            REFRESH_TOKEN_KEY,
            token,
            SECURE_OPTIONS,
        );
    },

    async clearTokens(): Promise<void> {
        await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY);
        await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
    },

    async getDeviceId(): Promise<string | null> {
        return SecureStore.getItemAsync(DEVICE_ID_KEY);
    },

    async setDeviceId(id: string): Promise<void> {
        await SecureStore.setItemAsync(DEVICE_ID_KEY, id, SECURE_OPTIONS);
    },

    async getTrustToken(): Promise<string | null> {
        return SecureStore.getItemAsync(TRUST_TOKEN_KEY);
    },

    async setTrustToken(token: string): Promise<void> {
        await SecureStore.setItemAsync(TRUST_TOKEN_KEY, token, SECURE_OPTIONS);
    },

    async clearTrustToken(): Promise<void> {
        await SecureStore.deleteItemAsync(TRUST_TOKEN_KEY);
    },
};

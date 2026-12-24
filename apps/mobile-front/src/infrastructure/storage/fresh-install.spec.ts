import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SecureStoragePort } from '../../domain/ports/secure-storage.port';
import { INSTALL_MARKER_KEY, purgeTokensOnFreshInstall } from './fresh-install';

function makeStorage() {
    return {
        getAccessToken: jest.fn(() => Promise.resolve('access')),
        setAccessToken: jest.fn(() => Promise.resolve()),
        getRefreshToken: jest.fn(() => Promise.resolve('refresh')),
        setRefreshToken: jest.fn(() => Promise.resolve()),
        clearTokens: jest.fn(() => Promise.resolve()),
        getDeviceId: jest.fn(() => Promise.resolve('device')),
        setDeviceId: jest.fn(() => Promise.resolve()),
        getTrustToken: jest.fn(() => Promise.resolve(null)),
        setTrustToken: jest.fn(() => Promise.resolve()),
        clearTrustToken: jest.fn(() => Promise.resolve()),
    } satisfies SecureStoragePort;
}

describe('purgeTokensOnFreshInstall', () => {
    beforeEach(async () => {
        await AsyncStorage.clear();
    });

    it('clears the tokens left in the Keychain on the first launch of a new install, then sets the marker', async () => {
        const storage = makeStorage();

        await purgeTokensOnFreshInstall(storage);

        expect(storage.clearTokens).toHaveBeenCalledTimes(1);
        expect(storage.clearTrustToken).toHaveBeenCalledTimes(1);
        await expect(AsyncStorage.getItem(INSTALL_MARKER_KEY)).resolves.toBe(
            '1',
        );
    });

    it('keeps the device identifier (same device)', async () => {
        const storage = makeStorage();

        await purgeTokensOnFreshInstall(storage);

        expect(storage.setDeviceId).not.toHaveBeenCalled();
    });

    it('keeps the marker key of the installs already in place', () => {
        // Renommer la clé ferait passer chaque appareil pour une installation
        // neuve à la mise à jour : toutes les sessions seraient fermées.
        expect(INSTALL_MARKER_KEY).toBe('od:installed');
    });

    it('does not touch the session on later launches', async () => {
        await AsyncStorage.setItem(INSTALL_MARKER_KEY, '1');
        const storage = makeStorage();

        await purgeTokensOnFreshInstall(storage);

        expect(storage.clearTokens).not.toHaveBeenCalled();
    });

    it('never throws when the storage fails: the app starts without purging', async () => {
        const storage = makeStorage();
        storage.clearTokens.mockImplementation(() =>
            Promise.reject(new Error('Keychain unavailable')),
        );

        await expect(
            purgeTokensOnFreshInstall(storage),
        ).resolves.toBeUndefined();
        // Le marqueur n'est pas posé : la purge sera retentée au prochain lancement.
        await expect(
            AsyncStorage.getItem(INSTALL_MARKER_KEY),
        ).resolves.toBeNull();
    });
});

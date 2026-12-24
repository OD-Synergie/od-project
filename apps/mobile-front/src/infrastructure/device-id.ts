import * as Crypto from 'expo-crypto';
import { secureStorage } from './storage/secure-store.storage';

let pending: Promise<string> | null = null;

async function loadOrCreate(): Promise<string> {
    const existing = await secureStorage.getDeviceId();
    if (existing) return existing;
    // UUID v4 (CSPRNG natif) : 122 bits d'aléa, format accepté par le back
    // (`X-Device-Id` : 16 à 128 caractères [A-Za-z0-9_-]).
    const id = Crypto.randomUUID();
    await secureStorage.setDeviceId(id);
    return id;
}

/**
 * Identifiant d'appareil, créé à la première utilisation puis conservé dans le
 * stockage sécurisé (il survit à la déconnexion). Mémorisé en mémoire pour que
 * des requêtes concurrentes ne créent pas deux identifiants.
 */
export function getDeviceId(): Promise<string> {
    if (!pending) {
        pending = loadOrCreate().catch((error: unknown) => {
            pending = null; // réessayer à la requête suivante
            throw error;
        });
    }
    return pending;
}

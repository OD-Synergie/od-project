import React, { createContext, useEffect, useState } from 'react';
import { getMe } from '../../infrastructure/api/auth.api';
import type { UserProfile, AuthContextType } from '../../types/auth';
import { logoutUseCase } from '../../application/usecases/auth/logout.usecase';
import type { SecureStoragePort } from '../../domain/ports/secure-storage.port';
import { purgeTokensOnFreshInstall } from '../../infrastructure/storage/fresh-install';
import { isSessionRejected } from '../../infrastructure/api/session-errors';

export const AuthContext = createContext<AuthContextType | null>(null);

interface AuthProviderProps {
    children: React.ReactNode;
    storage: SecureStoragePort;
}

/**
 * Utilisateur de la session au démarrage, `null` si le serveur la refuse. Une
 * panne passagère est relancée : elle ne dit rien de la session. Purge d'abord une session laissée dans le trousseau par une installation
 * précédente (iOS), avant que getMe() ne lise le jeton.
 */
async function loadInitialUser(
    storage: SecureStoragePort,
): Promise<UserProfile | null> {
    await purgeTokensOnFreshInstall(storage);
    try {
        return await getMe();
    } catch (error) {
        if (isSessionRejected(error)) return null;
        throw error;
    }
}

export function AuthProvider({ children, storage }: AuthProviderProps) {
    const [user, setUser] = useState<UserProfile | null>(null);
    const [loading, setLoading] = useState(true);
    const [unavailable, setUnavailable] = useState(false);

    // Stryker disable ArrayDeclaration: le stockage est un singleton (secureStorage, App.tsx), l'effet ne s'exécute qu'au montage
    useEffect(() => {
        loadInitialUser(storage)
            .then(setUser)
            .catch(() => setUnavailable(true))
            .finally(() => setLoading(false));
    }, [storage]);
    // Stryker restore ArrayDeclaration

    async function logout() {
        // La déconnexion est un teardown : on retire la session côté client quoi
        // qu'il arrive. Un échec de l'appel serveur (token déjà invalide après
        // une auto-suppression de compte, réseau coupé…) ne doit PAS alarmer
        // l'utilisateur — on nettoie silencieusement (aligné sur le web, dont le
        // logout onError redirige sans afficher d'erreur).
        setUser(null);
        try {
            await logoutUseCase({ storage });
        } catch {
            await storage.clearTokens();
        }
    }

    /**
     * Recharge le profil. Une session refusée par le serveur (401/403) déconnecte ;
     * une erreur passagère (réseau, 500) garde l'utilisateur affiché.
     */
    async function refresh() {
        try {
            setLoading(true);
            const userData = await getMe();
            setUser(userData);
            setUnavailable(false);
            return userData;
        } catch (error) {
            if (isSessionRejected(error)) {
                setUser(null);
                setUnavailable(false);
                return null;
            }
            setUnavailable(true);
            return user;
        } finally {
            setLoading(false);
        }
    }

    return (
        <AuthContext.Provider
            value={{
                user,
                loading,
                isAuthenticated: !!user,
                unavailable: unavailable && !user,
                logout,
                refresh,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}

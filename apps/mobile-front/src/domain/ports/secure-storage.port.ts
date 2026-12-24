/**
 * Port pour le stockage sécurisé des tokens
 * Implémenté par SecureStorage (expo-secure-store : iOS Keychain / Android Keystore)
 */
export interface SecureStoragePort {
    getAccessToken(): Promise<string | null>;
    setAccessToken(token: string): Promise<void>;
    getRefreshToken(): Promise<string | null>;
    setRefreshToken(token: string): Promise<void>;
    /** Efface les tokens de session. N'efface PAS l'identifiant d'appareil. */
    clearTokens(): Promise<void>;
    /**
     * Identifiant d'appareil (jeton aléatoire généré à la première utilisation) :
     * survit à la déconnexion pour que le back reconnaisse l'appareil.
     */
    getDeviceId(): Promise<string | null>;
    setDeviceId(id: string): Promise<void>;
    /**
     * Jeton d'appareil de confiance du second facteur (rendu après un code
     * réussi, renvoyé au login pour être dispensé du code pendant sa validité).
     * Survit à la déconnexion, comme le cookie côté web.
     */
    getTrustToken(): Promise<string | null>;
    setTrustToken(token: string): Promise<void>;
    clearTrustToken(): Promise<void>;
}

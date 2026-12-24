/**
 * Vrai si le serveur a refusé la session (401 ou 403) : les jetons ne
 * serviront plus. Une coupure réseau, un délai dépassé ou une erreur 500 ne le
 * prouvent pas : la session est gardée, le prochain appel retentera.
 */
export function isSessionRejected(error: unknown): boolean {
    const status = (error as { response?: { status?: number } } | null)
        ?.response?.status;
    return status === 401 || status === 403;
}

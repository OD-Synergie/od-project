/**
 * Vrai si le serveur a refusé la session (401 ou 403). Une coupure réseau, un
 * 429 ou une erreur 500 ne prouvent pas que l'utilisateur est déconnecté.
 */
export function isSessionRejected(error: unknown): boolean {
  const status = (error as { response?: { status?: number } } | null)?.response
    ?.status;
  return status === 401 || status === 403;
}

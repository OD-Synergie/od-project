/**
 * Port pour la gestion des erreurs utilisateur
 * Implémenté par ErrorProvider (redirection vers /error)
 */
export interface ErrorHandlerPort {
  handleError(message: string): void;
}

/**
 * Port pour la gestion des erreurs utilisateur
 * Implémenté par AlertErrorHandler (Alert native) ou tout autre mécanisme
 */
export interface ErrorHandlerPort {
    handleError(message: string): void;
}

/**
 * Petites assertions pour les valeurs (DB, etc.) dans les tests Detox.
 *
 * Pourquoi : dans les specs Detox on importe `expect` depuis `detox` (matchers
 * d'UI : `expect(element(...)).toBeVisible()`), ce qui masque le `expect` de Jest.
 * On ne peut donc pas faire `expect(valeur).toBe(...)`. Ces helpers comblent ce
 * besoin sans dépendre du runner.
 */

export function assertTrue(value: boolean, message: string): void {
    if (value !== true) {
        throw new Error(
            `Assertion échouée : ${message} (attendu true, reçu ${value})`,
        );
    }
}

export function assertEqual<T>(actual: T, expected: T, message: string): void {
    if (actual !== expected) {
        throw new Error(
            `Assertion échouée : ${message} (attendu ${String(expected)}, reçu ${String(actual)})`,
        );
    }
}

export function assertNull(value: unknown, message: string): void {
    if (value !== null) {
        throw new Error(
            `Assertion échouée : ${message} (attendu null, reçu ${String(value)})`,
        );
    }
}

/**
 * Garde des helpers E2E : ils vident et remplissent la base (`cleanDatabase`
 * supprime tous les comptes, l'outbox et le journal d'audit). Même règle que le
 * seed (`packages/db-schema/seed/lib/env.ts`) : jamais en production, jamais
 * une base qui n'est pas sur cette machine.
 */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function assertLocalTestDatabase(
    databaseUrl: string,
    env: NodeJS.ProcessEnv = process.env,
): void {
    if (env.NODE_ENV === 'production') {
        throw new Error('E2E helpers refuse to run with NODE_ENV=production');
    }
    const { hostname } = new URL(databaseUrl);
    if (!LOCAL_HOSTS.has(hostname)) {
        throw new Error(
            `E2E helpers refuse a non-local database (host "${hostname}"): they empty it between tests.`,
        );
    }
}

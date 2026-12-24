import { disconnectPrisma } from './tests/helpers/db';

/**
 * Global teardown pour Playwright
 * Ferme proprement la connexion Prisma à la fin de tous les tests
 */
async function globalTeardown() {
  console.log('🔌 Closing Prisma connection...');
  await disconnectPrisma();
  console.log('✅ Prisma connection closed');
}

export default globalTeardown;

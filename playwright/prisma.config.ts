import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * Configuration Prisma 7 pour Playwright.
 *
 * Le client Prisma utilisé par les tests E2E (cf. tests/helpers/db.ts) lit
 * DATABASE_URL et l'injecte via un driver adapter @prisma/adapter-pg.
 * Schema partagé via `packages/db-schema` (web-back est seul owner des migrations).
 */
export default defineConfig({
  schema: '../packages/db-schema/prisma/schema.prisma',
  datasource: {
    url: process.env.DATABASE_URL,
  },
});

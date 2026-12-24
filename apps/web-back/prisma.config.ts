import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * Configuration Prisma 7 — Migrate.
 *
 * Depuis Prisma 7, l'URL de connexion ne peut plus être dans schema.prisma.
 * Elle est lue ici (pour les commandes Migrate / Studio) et passée au
 * PrismaClient via un driver adapter (cf. src/prisma/prisma.service.ts).
 *
 * Schema + migrations partagés via `packages/db-schema` (cf. packages/db-schema/README.md).
 * Web-back reste seul exécuteur des migrations (`prisma migrate deploy` au boot).
 */
export default defineConfig({
  schema: '../../packages/db-schema/prisma/schema.prisma',
  migrations: {
    path: '../../packages/db-schema/prisma/migrations',
  },
  datasource: {
    url: process.env.DATABASE_URL,
  },
});

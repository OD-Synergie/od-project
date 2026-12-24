import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@od-project/db-schema';
import { PrismaPg } from '@prisma/adapter-pg';

/**
 * PrismaService — Prisma 7 avec driver adapter PostgreSQL.
 *
 * Depuis Prisma 7, le PrismaClient n'a plus accès à DATABASE_URL via le schéma.
 * On instancie un adapter @prisma/adapter-pg en lui passant la connection string,
 * puis on le passe au PrismaClient.
 *
 * L'app ne lit que DATABASE_URL. En production, docker-compose.prod.yml y
 * place le rôle Postgres restreint (`DATABASE_RUNTIME_URL` du serveur : DML
 * seul, ni DROP ni ALTER ni TRUNCATE) : le rôle de migration n'est jamais
 * présent dans l'environnement de l'app, seul le service `migrate` le reçoit.
 * En dev, DATABASE_URL est le rôle unique de la base locale. Voir
 * scripts/db-create-runtime-role.sql + docs/DEPLOYMENT.md §6.
 */
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    const adapter = new PrismaPg({
      connectionString: process.env.DATABASE_URL,
    });
    super({ adapter });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}

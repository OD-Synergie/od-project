import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/**
 * Module global pour exposer `PrismaService` à toutes les features sans
 * réimport. Indispensable pour les modules dynamiques externes (ex:
 * `@od-project/nest-outbox` `OutboxModule.forRoot({ prismaProvider: PrismaService })`)
 * qui résolvent PrismaService via `useExisting` — ce qui exige que la classe
 * soit visible dans le graphe DI au moment où le forRoot construit ses
 * providers.
 *
 * `@Global()` évite que chaque feature module qui utilise PrismaService
 * doive l'ajouter à ses propres providers : on le déclare une fois ici
 * et tout le monde y accède via injection.
 */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}

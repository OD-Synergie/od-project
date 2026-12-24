import { DynamicModule, Module, Provider, Type } from '@nestjs/common';
import { UsersService } from './users.service';
import { USERS_PRISMA_CLIENT } from './users.types';

export interface UsersModuleOptions {
  /**
   * Classe du PrismaService du consumer (typiquement `PrismaService` qui
   * étend `PrismaClient`). Le module l'injecte via `useExisting` pour
   * partager la même connexion que le reste de l'app.
   */
  prismaProvider: Type<unknown>;
}

/**
 * Module dynamique de la feature `users` mutualisée.
 *
 * N'expose que `UsersService` — le controller HTTP et les DTOs restent
 * locaux à chaque app (web-back / mobile-back), volontairement : ils
 * peuvent diverger dans le temps (pagination, filtres, etc.) sans que ça
 * force une réconciliation dans le package partagé.
 *
 * Usage côté app :
 * ```ts
 * @Module({
 *   imports: [UsersModule.forRoot({ prismaProvider: PrismaService })],
 *   controllers: [UsersController],
 *   exports: [UsersService],
 * })
 * export class UsersModule {}
 * ```
 *
 * Le module est `global: true` : `UsersService` (et `OutboxService`, déjà
 * global via `@od-project/nest-outbox`) est injectable partout sans réimport.
 */
@Module({})
export class UsersModule {
  static forRoot(options: UsersModuleOptions): DynamicModule {
    const prismaProvider: Provider = {
      provide: USERS_PRISMA_CLIENT,
      useExisting: options.prismaProvider,
    };

    return {
      module: UsersModule,
      providers: [UsersService, prismaProvider],
      exports: [UsersService],
      global: true,
    };
  }
}

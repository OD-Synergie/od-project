import type { User } from './entities/user';

/**
 * Token d'injection NestJS pour le `PrismaService` du consumer, fourni via
 * `UsersModule.forRoot({ prismaProvider })`. Même pattern que
 * `OUTBOX_PRISMA_CLIENT` dans `@od-project/nest-outbox`.
 */
export const USERS_PRISMA_CLIENT = 'USERS_PRISMA_CLIENT';

/** Comptes par page de la liste d'administration. */
export const USERS_PAGE_SIZE = 50;

export interface UsersPage {
  users: User[];
  /** Nombre total de comptes correspondant à la recherche. */
  total: number;
  page: number;
  pageSize: number;
}

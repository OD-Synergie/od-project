import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { User } from '@od-project/nest-users';

/**
 * L'utilisateur authentifié de la requête, attaché par la garde
 * d'authentification, sans ses `userInfos` (profil complet : `GET /auth/me`).
 *
 * ```ts
 * @UseGuards(AuthGuard)
 * @Get('something')
 * doSomething(@CurrentUser() user: User) {}
 * ```
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): User =>
    ctx.switchToHttp().getRequest().user,
);

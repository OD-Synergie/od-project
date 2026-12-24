import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { User } from '@od-project/nest-users';
import { SuperAdminRequiredException } from '@features/admin/admin.exceptions';

/**
 * Réserve une route aux super administrateurs : créer un admin, renvoyer son
 * invitation, le révoquer, réinitialiser son TOTP. À poser après `AuthGuard`
 * et `RolesGuard` (qui attache l'utilisateur et vérifie le rôle ADMIN).
 */
@Injectable()
export class SuperAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest<{ user?: User }>().user;
    if (!user?.isSuperAdmin) throw new SuperAdminRequiredException();
    return true;
  }
}

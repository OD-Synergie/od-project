import {
  Injectable,
  CanActivate,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role, User } from '@od-project/nest-users';
import { TotpEnrollmentRequiredException } from '@od-project/nest-two-factor';

/**
 * Guard pour vérifier les rôles utilisateur.
 *
 * Utilisation :
 *   @UseGuards(AuthGuard, RolesGuard)
 *   @Roles(Role.ADMIN)
 *
 * Note : `AuthGuard` doit être appliqué AVANT pour que `req.user` soit attaché.
 * Le rôle est lu depuis `req.user.role` (déjà chargé par AuthGuard) — pas de DB hit.
 *
 * Une route réservée aux administrateurs exige aussi qu'il ait activé son
 * application d'authentification (obligatoire pour lui) : sinon
 * `TOTP_ENROLLMENT_REQUIRED`, sur laquelle le front redirige vers l'activation.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.resolveRequiredRoles(context);
    if (!requiredRoles) return true;

    const request = context.switchToHttp().getRequest();
    if (!this.userHasRole(request.user, requiredRoles)) return false;
    this.assertTotpEnrolled(request.user, requiredRoles);
    return true;
  }

  private assertTotpEnrolled(user: User, requiredRoles: Role[]): void {
    const adminRoute = requiredRoles.includes(Role.ADMIN);
    if (
      adminRoute &&
      user.role === Role.ADMIN &&
      user.twoFactorMethod !== 'TOTP'
    ) {
      throw new TotpEnrollmentRequiredException();
    }
  }

  private resolveRequiredRoles(context: ExecutionContext): Role[] | undefined {
    const handlerRoles = this.reflector.get<Role[]>(
      'roles',
      context.getHandler(),
    );
    const classRoles = this.reflector.get<Role[]>('roles', context.getClass());
    return handlerRoles || classRoles;
  }

  private userHasRole(user: User | undefined, requiredRoles: Role[]): boolean {
    if (!user || !user.role) return false;
    return requiredRoles.includes(user.role);
  }
}

export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);

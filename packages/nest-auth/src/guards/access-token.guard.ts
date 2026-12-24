import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { User } from '@od-project/nest-users';
import { SessionService } from '../services/session.service';

/** Ce que la garde lit et écrit sur la requête. */
export interface AuthenticatedRequest {
  headers: Record<string, string | string[] | undefined>;
  cookies?: Record<string, unknown>;
  user?: User;
}

/**
 * Garde d'authentification : vérifie l'access token et attache `req.user`.
 * Chaque app dit où le jeton se trouve (`extractToken`).
 *
 * Seul un jeton refusé donne 401. Une panne (base injoignable) remonte telle
 * quelle et donne 5xx : le client ne doit pas la prendre pour une session
 * expirée et déconnecter l'utilisateur.
 */
@Injectable()
export abstract class AccessTokenGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  protected abstract extractToken(req: AuthenticatedRequest): string | null;

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = this.extractToken(req);
    if (!token) throw new UnauthorizedException('No auth token');
    req.user = await this.sessions.verifyAccessToken(token);
    return true;
  }
}

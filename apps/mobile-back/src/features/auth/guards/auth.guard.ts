import { Injectable } from '@nestjs/common';
import {
  AccessTokenGuard,
  type AuthenticatedRequest,
} from '@od-project/nest-auth';

/**
 * Garde du mobile : access token dans `Authorization: Bearer <token>`. Schéma
 * insensible à la casse (RFC 6750 §2.1), format strict pour le reste.
 */
@Injectable()
export class AuthGuard extends AccessTokenGuard {
  protected extractToken(req: AuthenticatedRequest): string | null {
    const header = req.headers.authorization;
    if (typeof header !== 'string') return null;
    return /^Bearer (.+)$/i.exec(header)?.[1].trim() || null;
  }
}

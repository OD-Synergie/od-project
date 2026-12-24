import { Injectable } from '@nestjs/common';
import {
  AccessTokenGuard,
  type AuthenticatedRequest,
} from '@od-project/nest-auth';

/** Garde du web : access token dans le cookie HttpOnly `__session`. */
@Injectable()
export class AuthGuard extends AccessTokenGuard {
  protected extractToken(req: AuthenticatedRequest): string | null {
    const token = req.cookies?.['__session'];
    return typeof token === 'string' ? token : null;
  }
}

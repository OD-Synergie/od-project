import { Injectable } from '@nestjs/common';
import { PerKeyRateLimiter, hashedEmailKey } from '@od-project/nest-mailer';

/**
 * Limiteur de `POST /auth/forgot-password`, par adresse mail cible.
 * Une demande par minute (cf. `PerKeyRateLimiter`).
 */
@Injectable()
export class PasswordResetRequestRateLimiter extends PerKeyRateLimiter {
  constructor() {
    super(hashedEmailKey);
  }
}

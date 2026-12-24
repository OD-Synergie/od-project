import { Injectable } from '@nestjs/common';
import { PerKeyRateLimiter, hashedEmailKey } from '@od-project/nest-mailer';

/**
 * Limiteur de `POST /auth/resend-login-code`, par adresse mail cible.
 * Une demande par minute (cf. `PerKeyRateLimiter`).
 */
@Injectable()
export class LoginRecoveryRequestRateLimiter extends PerKeyRateLimiter {
  constructor() {
    super(hashedEmailKey);
  }
}

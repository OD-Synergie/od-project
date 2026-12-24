import { Injectable } from '@nestjs/common';
import { PerKeyRateLimiter } from '@od-project/nest-mailer';

/**
 * Limiteur de `POST /auth/login/resend-2fa`, par compte (identifiant de
 * l'utilisateur). Complète le plafond quotidien de `TwoFactorCodeService`.
 * Une demande par minute (cf. `PerKeyRateLimiter`).
 */
@Injectable()
export class TwoFactorResendRateLimiter extends PerKeyRateLimiter {}

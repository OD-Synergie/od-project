import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Erreurs de la méthode TOTP. Chacune porte un `errorCode` stable : le front
 * réagit au code, jamais au texte de `userMessage`.
 */
abstract class TwoFactorHttpException extends HttpException {
  public readonly userMessage: string;
  public readonly errorCode: string;

  protected constructor(args: {
    message: string;
    userMessage: string;
    errorCode: string;
    status: HttpStatus;
  }) {
    super(
      {
        message: args.message,
        userMessage: args.userMessage,
        errorCode: args.errorCode,
        statusCode: args.status,
      },
      args.status,
    );
    this.userMessage = args.userMessage;
    this.errorCode = args.errorCode;
  }
}

/**
 * Code de l'application d'authentification refusé : incorrect, déjà utilisé,
 * hors de la fenêtre de ±30 s, ou activation (ou remplacement) non commencée.
 * Une seule réponse pour tous ces cas.
 */
export class InvalidTotpCodeException extends TwoFactorHttpException {
  constructor() {
    super({
      message: 'Invalid or already used TOTP code',
      userMessage:
        "Code incorrect ou déjà utilisé. Saisissez le code affiché par votre application d'authentification.",
      errorCode: 'INVALID_TOTP_CODE',
      status: HttpStatus.BAD_REQUEST,
    });
  }
}

/** Activation demandée alors qu'une application est déjà confirmée. */
export class TotpAlreadyEnabledException extends TwoFactorHttpException {
  constructor() {
    super({
      message: 'TOTP is already enabled for this account',
      userMessage:
        "Une application d'authentification est déjà activée pour ce compte.",
      errorCode: 'TOTP_ALREADY_ENABLED',
      status: HttpStatus.CONFLICT,
    });
  }
}

/** Remplacement ou réinitialisation sans application active. */
export class TotpNotEnabledException extends TwoFactorHttpException {
  constructor() {
    super({
      message: 'TOTP is not enabled for this account',
      userMessage:
        "Aucune application d'authentification n'est activée pour ce compte.",
      errorCode: 'TOTP_NOT_ENABLED',
      status: HttpStatus.CONFLICT,
    });
  }
}

/**
 * Administrateur qui n'a pas encore activé son application
 * d'authentification : les routes d'administration (et la connexion mobile)
 * lui sont refusées tant qu'il ne l'a pas fait sur le site web.
 */
export class TotpEnrollmentRequiredException extends TwoFactorHttpException {
  constructor() {
    super({
      message: 'Administrators must enroll an authenticator app first',
      userMessage:
        "Activez d'abord votre application d'authentification sur le site web, puis reconnectez-vous.",
      errorCode: 'TOTP_ENROLLMENT_REQUIRED',
      status: HttpStatus.FORBIDDEN,
    });
  }
}

/** Le TOTP est réservé aux administrateurs. */
export class TotpAdminOnlyException extends TwoFactorHttpException {
  constructor() {
    super({
      message: 'TOTP is reserved to administrators',
      userMessage:
        "L'application d'authentification est réservée aux administrateurs.",
      errorCode: 'TOTP_ADMIN_ONLY',
      status: HttpStatus.FORBIDDEN,
    });
  }
}

/** Renvoi de code demandé par un compte en TOTP : aucun mail ne part. */
export class TwoFactorResendUnavailableException extends TwoFactorHttpException {
  constructor() {
    super({
      message: 'No code is sent for the TOTP method',
      userMessage:
        "Aucun code n'est envoyé par mail : ouvrez votre application d'authentification.",
      errorCode: 'TWO_FACTOR_RESEND_UNAVAILABLE',
      status: HttpStatus.BAD_REQUEST,
    });
  }
}

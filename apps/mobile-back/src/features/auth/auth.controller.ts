import {
  Controller,
  Post,
  Body,
  HttpCode,
  Get,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import {
  AuditService,
  AuditAction,
  LoginTracker,
} from '@od-project/nest-audit';
import { LoginRecoveryRequiredException } from '@od-project/nest-login-recovery';
import { auditContext } from '@shared/audit/audit-context';
import {
  EqualizedResponseTime,
  logger,
  throttleLimit,
} from '@od-project/nest-common';
import {
  CurrentUser,
  type SessionResult,
  SessionService,
} from '@od-project/nest-auth';
import { AuthService } from '@features/auth/auth.service';
import {
  LoginDto,
  SignupDto,
  RefreshDto,
  VerifyEmailCodeDto,
  ResendVerificationDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  LoginWithCodeDto,
  ResendLoginCodeDto,
  VerifyTwoFactorDto,
  ResendTwoFactorDto,
  SetTwoFactorDto,
  ChangePasswordDto,
} from '@features/auth/auth.dto';
import { AuthGuard } from '@features/auth/guards/auth.guard';
import { Gender, User } from '@od-project/nest-users';
import {
  ApiOperation,
  ApiResponse,
  ApiBody,
  ApiTags,
  ApiBearerAuth,
} from '@nestjs/swagger';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly loginTracker: LoginTracker,
  ) {}

  /**
   * Compte que la requête vient de bloquer (seuil d'échecs du mot de passe ou
   * du TOTP) : `ACCOUNT_BLOCKED`, avec l'IP et l'appareil de la requête.
   */
  private async auditAccountBlocked(
    error: unknown,
    req: Request,
  ): Promise<void> {
    if (
      error instanceof LoginRecoveryRequiredException &&
      error.blockedUserId
    ) {
      await this.audit.record({
        action: AuditAction.ACCOUNT_BLOCKED,
        targetUserId: error.blockedUserId,
        ...auditContext(req),
      });
    }
  }

  /** Journalise la connexion réussie et rend les jetons dans le corps. */
  private async completeSession(
    session: SessionResult,
    action:
      | typeof AuditAction.LOGIN_SUCCESS
      | typeof AuditAction.LOGIN_RECOVERY_SUCCESS,
    req: Request,
  ) {
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('Signin success', { userId: session.user.id, action });
    await this.loginTracker.recordLogin({
      action,
      user: session.user,
      ...auditContext(req),
    });
    return {
      user: session.user,
      accessToken: session.token,
      refreshToken: session.refreshToken,
    };
  }

  @Throttle({
    global: {
      ttl: 60000,
      limit: throttleLimit('THROTTLE_AUTH_LIMIT'),
    },
  })
  @EqualizedResponseTime()
  @Post('signup')
  @ApiOperation({
    summary: 'Créer un compte utilisateur',
    description:
      "Crée un nouveau compte utilisateur. Réponse identique que l'email soit déjà utilisé ou non, pour éviter l'énumération.",
  })
  @ApiResponse({ status: 201, description: 'Demande de création reçue.' })
  @ApiResponse({ status: 400, description: 'Données invalides.' })
  async signup(@Body() dto: SignupDto, @Req() req: Request) {
    await this.authService.signup({
      email: dto.email,
      password: dto.password,
      firstName: dto.firstName,
      lastName: dto.lastName,
      gender: dto.gender as Gender,
      birthdate: dto.birthdate,
    });
    await this.audit.record({
      action: AuditAction.SIGNUP,
      ...auditContext(req),
    });
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('Signup attempt processed');
    return {
      message:
        'Inscription reçue. Si cette adresse est valide, un code de vérification vient d’être envoyé par email.',
    };
  }

  @Throttle({
    global: {
      ttl: 60000,
      limit: throttleLimit('THROTTLE_AUTH_LIMIT'),
    },
  })
  @HttpCode(200)
  @EqualizedResponseTime()
  @Post('login')
  @ApiOperation({
    summary: 'Connexion — retourne user, accessToken et refreshToken',
    description:
      "Authentifie l'utilisateur et retourne les tokens dans le body. " +
      'Le client mobile doit stocker les tokens dans le secure storage (Keychain iOS / Keystore Android) ' +
      'et les transmettre via le header `Authorization: Bearer <accessToken>`.',
  })
  @ApiBody({ description: 'Credentials (email et password).', type: LoginDto })
  @ApiResponse({
    status: 200,
    description:
      "Connexion réussie ({ user, accessToken, refreshToken }), ou second facteur exigé ({ twoFactorRequired: true, challengeToken, method }) : method EMAIL, un code est parti par mail ; TOTP, le code est dans l'application d'authentification.",
  })
  @ApiResponse({ status: 401, description: 'Identifiants invalides.' })
  @ApiResponse({
    status: 403,
    description:
      "Administrateur sans application d'authentification : l'activer d'abord sur le site web (TOTP_ENROLLMENT_REQUIRED).",
  })
  @ApiResponse({ status: 400, description: 'Données invalides.' })
  async login(@Body() dto: LoginDto, @Req() req: Request) {
    const result = await this.authService
      .login({ email: dto.email, password: dto.password }, dto.trustToken)
      .catch(async (error: unknown) => {
        await this.audit.record({
          action: AuditAction.LOGIN_FAILED,
          ...auditContext(req),
        });
        await this.auditAccountBlocked(error, req);
        throw error;
      });
    if (result.kind === 'two-factor') {
      return {
        twoFactorRequired: true,
        challengeToken: result.challengeToken,
        method: result.method,
        ...(result.codeDelivery && { codeDelivery: result.codeDelivery }),
      };
    }
    return this.completeSession(result, AuditAction.LOGIN_SUCCESS, req);
  }

  @Throttle({
    global: {
      ttl: 60000,
      limit: throttleLimit('THROTTLE_AUTH_LIMIT'),
    },
  })
  @HttpCode(200)
  @EqualizedResponseTime()
  @Post('login/verify-2fa')
  @ApiOperation({
    summary: 'Saisie du code du second facteur',
    description:
      "Termine la connexion avec le jeton de défi rendu par /auth/login et le code : reçu par mail (5 min, 3 essais), ou affiché par l'application d'authentification (5 échecs consécutifs : récupération de connexion). Rend les jetons de session et le jeton d'appareil de confiance (trustToken, à garder dans le trousseau et à renvoyer au login : dispense du code pendant TWO_FACTOR_TRUST_HOURS, TWO_FACTOR_ADMIN_TRUST_HOURS pour un administrateur).",
  })
  @ApiBody({ type: VerifyTwoFactorDto })
  @ApiResponse({ status: 200, description: 'Connexion réussie.' })
  @ApiResponse({
    status: 400,
    description:
      'Code ou jeton invalide ou expiré (INVALID_TWO_FACTOR_CODE, INVALID_TOTP_CODE).',
  })
  @ApiResponse({
    status: 403,
    description:
      'Trop d’échecs du TOTP : compte en récupération de connexion (LOGIN_RECOVERY_REQUIRED).',
  })
  async verifyTwoFactor(@Body() dto: VerifyTwoFactorDto, @Req() req: Request) {
    const result = await this.authService
      .verifyTwoFactor(dto.challengeToken, dto.otp)
      .catch(async (error: unknown) => {
        await this.audit.record({
          action: AuditAction.TWO_FACTOR_FAILED,
          ...auditContext(req),
        });
        await this.auditAccountBlocked(error, req);
        throw error;
      });
    const body = await this.completeSession(
      result,
      AuditAction.LOGIN_SUCCESS,
      req,
    );
    return { ...body, trustToken: result.trustToken };
  }

  @Throttle({
    global: {
      ttl: 60000,
      limit: throttleLimit('THROTTLE_AUTH_LIMIT'),
    },
  })
  @HttpCode(200)
  @EqualizedResponseTime()
  @Post('login/resend-2fa')
  @ApiOperation({
    summary: 'Renvoyer le code du second facteur',
    description:
      "Un renvoi par minute et par compte, 5 codes par jour au plus. Réponse identique qu'un code parte ou non.",
  })
  @ApiBody({ type: ResendTwoFactorDto })
  @ApiResponse({ status: 200, description: 'Demande de renvoi reçue.' })
  @ApiResponse({
    status: 400,
    description:
      "Compte en TOTP : aucun code n'est envoyé (TWO_FACTOR_RESEND_UNAVAILABLE).",
  })
  async resendTwoFactor(@Body() dto: ResendTwoFactorDto) {
    await this.authService.resendTwoFactor(dto.challengeToken);
    return { ok: true };
  }

  @ApiBearerAuth('access-token')
  @UseGuards(AuthGuard)
  @Throttle({
    global: {
      ttl: 60000,
      limit: throttleLimit('THROTTLE_AUTH_LIMIT'),
    },
  })
  @Patch('two-factor')
  @ApiOperation({
    summary: 'Activer ou désactiver le second facteur',
    description:
      'Activer ne demande rien ; désactiver demande le mot de passe (INVALID_PASSWORD, 400) et retire les appareils de confiance. Obligatoire pour un administrateur (TWO_FACTOR_MANDATORY).',
  })
  @ApiBody({ type: SetTwoFactorDto })
  @ApiResponse({ status: 200, description: 'Réglage enregistré.' })
  @ApiResponse({ status: 400, description: 'Mot de passe incorrect.' })
  @ApiResponse({ status: 403, description: 'Obligatoire pour ce compte.' })
  async setTwoFactor(
    @CurrentUser() user: User,
    @Body() dto: SetTwoFactorDto,
    @Req() req: Request,
  ) {
    const changed = await this.authService.setTwoFactor(
      user.id,
      dto.enabled,
      dto.password,
    );
    if (changed) {
      await this.audit.record({
        action: dto.enabled
          ? AuditAction.TWO_FACTOR_ENABLED
          : AuditAction.TWO_FACTOR_DISABLED,
        actorUserId: user.id,
        targetUserId: user.id,
        ...auditContext(req),
      });
    }
    return { twoFactorEnabled: dto.enabled };
  }

  @ApiBearerAuth('access-token')
  @UseGuards(AuthGuard)
  @Post('logout')
  @ApiOperation({
    summary: "Déconnexion de l'utilisateur",
    description:
      "Révoque tous les refresh tokens de l'utilisateur en DB et incrémente la version du token (les access tokens en circulation deviennent invalides).",
  })
  @ApiResponse({ status: 200, description: 'Déconnexion réussie.' })
  @ApiResponse({ status: 401, description: 'Non authentifié.' })
  async logout(@CurrentUser() user: User, @Req() req: Request) {
    await this.authService.logout(user.id);
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('Logout', { userId: user.id });
    await this.audit.record({
      action: AuditAction.LOGOUT,
      actorUserId: user.id,
      ...auditContext(req),
    });
    return { ok: true };
  }

  @Throttle({
    global: {
      ttl: 60000,
      limit: throttleLimit('THROTTLE_REFRESH_LIMIT'),
    },
  })
  @HttpCode(200)
  @Post('refresh')
  @ApiOperation({
    summary: "Renouveler les tokens d'authentification",
    description:
      'Le client envoie le refresh token dans le body. Le back vérifie la signature, ' +
      "la révocation et l'expiration en DB, révoque l'ancien (rotation) et émet un nouveau couple.",
  })
  @ApiBody({ description: 'Refresh token courant', type: RefreshDto })
  @ApiResponse({ status: 200, description: 'Tokens renouvelés.' })
  @ApiResponse({
    status: 401,
    description: 'Refresh token invalide ou expiré.',
  })
  @ApiResponse({ status: 400, description: 'Body invalide.' })
  async refresh(@Body() dto: RefreshDto, @Req() req: Request) {
    const { accessToken, refreshToken } = await this.sessions.refresh(
      dto.refreshToken,
      auditContext(req),
    );
    return { accessToken, refreshToken };
  }

  @Throttle({
    global: {
      ttl: 60000,
      limit: throttleLimit('THROTTLE_AUTH_LIMIT'),
    },
  })
  @HttpCode(200)
  @EqualizedResponseTime()
  @Post('verify-email-code')
  @ApiOperation({
    summary: 'Vérifier un compte via le code à 6 chiffres reçu par mail',
    description:
      "Consomme le code saisi dans l'app (5 min de validité, 3 mauvais essais maximum par code). Email inconnu et mauvais code donnent la même erreur (anti-énumération).",
  })
  @ApiBody({
    description: 'Email et code à 6 chiffres.',
    type: VerifyEmailCodeDto,
  })
  @ApiResponse({ status: 200, description: 'Compte activé.' })
  @ApiResponse({
    status: 400,
    description:
      'Code invalide, expiré ou épuisé (errorCode INVALID_VERIFICATION_CODE).',
  })
  async verifyEmailCode(@Body() dto: VerifyEmailCodeDto, @Req() req: Request) {
    const { userId } = await this.authService.verifyEmailCode(
      dto.email,
      dto.code,
    );
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('Email verification (code) success', { userId });
    await this.audit.record({
      action: AuditAction.EMAIL_VERIFIED,
      actorUserId: userId,
      ...auditContext(req),
    });
    return { ok: true };
  }

  @Throttle({
    global: {
      ttl: 60000,
      limit: throttleLimit('THROTTLE_AUTH_LIMIT'),
    },
  })
  @HttpCode(200)
  @EqualizedResponseTime()
  @Post('resend-verification')
  @ApiOperation({
    summary: "Renvoyer un code de vérification d'email",
    description:
      "Génère un nouveau code à 6 chiffres (les anciens sont invalidés). Réponse identique que l'email existe, soit inconnu, soit déjà vérifié, soit throttlé (anti-énumération). Rate-limité par email cible (1 req/60s) en plus du throttle IP global.",
  })
  @ApiResponse({ status: 200, description: 'Demande de renvoi reçue.' })
  async resendVerification(@Body() dto: ResendVerificationDto) {
    await this.authService.resendVerification(dto.email);
    return { ok: true };
  }

  @Throttle({
    global: {
      ttl: 60000,
      limit: throttleLimit('THROTTLE_AUTH_LIMIT'),
    },
  })
  @HttpCode(200)
  @EqualizedResponseTime()
  @Post('forgot-password')
  @ApiOperation({
    summary: 'Demander la réinitialisation du mot de passe',
    description:
      "Envoie un code à 6 chiffres. Réponse identique que l'email existe ou non (anti-énumération). Rate-limité par email cible (1 req/60s, 5 codes par 24h) en plus du throttle IP global.",
  })
  @ApiResponse({ status: 200, description: 'Demande de reset reçue.' })
  async forgotPassword(@Body() dto: ForgotPasswordDto, @Req() req: Request) {
    await this.authService.forgotPassword(dto.email);
    // Pas d'acteur : réponse anti-énumération identique que l'email existe ou non.
    await this.audit.record({
      action: AuditAction.PASSWORD_RESET_REQUESTED,
      ...auditContext(req),
    });
    return { ok: true };
  }

  @Throttle({
    global: {
      ttl: 60000,
      limit: throttleLimit('THROTTLE_AUTH_LIMIT'),
    },
  })
  @HttpCode(200)
  @EqualizedResponseTime()
  @Post('reset-password')
  @ApiOperation({
    summary: 'Réinitialiser le mot de passe avec le code reçu par mail',
    description:
      'Consomme le code à 6 chiffres (5 minutes, 3 essais) et applique le nouveau mot de passe. Déconnecte toutes les sessions existantes.',
  })
  @ApiResponse({ status: 200, description: 'Mot de passe réinitialisé.' })
  @ApiResponse({ status: 400, description: 'Code invalide ou expiré.' })
  async resetPassword(@Body() dto: ResetPasswordDto, @Req() req: Request) {
    const { userId, activatedAdmin } = await this.authService.resetPassword(
      dto.email,
      dto.code,
      dto.newPassword,
    );
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('Password reset success', { userId });
    await this.audit.record({
      action: activatedAdmin
        ? AuditAction.ADMIN_ACTIVATED
        : AuditAction.PASSWORD_RESET,
      actorUserId: userId,
      ...auditContext(req),
    });
    return { ok: true };
  }

  @ApiBearerAuth('access-token')
  @UseGuards(AuthGuard)
  @Throttle({
    global: {
      ttl: 60000,
      limit: throttleLimit('THROTTLE_AUTH_LIMIT'),
    },
  })
  @HttpCode(200)
  @Post('change-password')
  @ApiOperation({
    summary: 'Changer son mot de passe',
    description:
      'Mot de passe actuel exigé (INVALID_PASSWORD sinon). Ferme toutes les sessions et rend les jetons de la nouvelle ({ accessToken, refreshToken }), à garder à la place des précédents. Retire les appareils de confiance et prévient le titulaire par mail.',
  })
  @ApiBody({ type: ChangePasswordDto })
  @ApiResponse({ status: 200, description: 'Mot de passe changé.' })
  @ApiResponse({
    status: 400,
    description: 'Mot de passe actuel incorrect, ou nouveau trop faible.',
  })
  async changePassword(
    @CurrentUser() user: User,
    @Body() dto: ChangePasswordDto,
    @Req() req: Request,
  ) {
    const session = await this.authService.changePassword(
      user.id,
      dto.currentPassword,
      dto.newPassword,
    );
    await this.audit.record({
      action: AuditAction.PASSWORD_CHANGED,
      actorUserId: user.id,
      ...auditContext(req),
    });
    return {
      accessToken: session.token,
      refreshToken: session.refreshToken,
    };
  }

  @Throttle({
    global: {
      ttl: 60000,
      limit: throttleLimit('THROTTLE_AUTH_LIMIT'),
    },
  })
  @HttpCode(200)
  @EqualizedResponseTime()
  @Post('login-with-code')
  @ApiOperation({
    summary: 'Connexion via un code de récupération reçu par mail',
    description:
      "Consomme le code (6 chiffres, 5min de validité) envoyé après trop d'échecs de mot de passe et débloque le compte. Sans second facteur, le code seul reconnecte ({ user, accessToken, refreshToken }). Avec second facteur, il ne fait que débloquer ({ passwordLoginRequired: true }) : reconnexion par mot de passe puis code.",
  })
  @ApiBody({
    description: 'Email et code de récupération.',
    type: LoginWithCodeDto,
  })
  @ApiResponse({ status: 200, description: 'Compte débloqué.' })
  @ApiResponse({ status: 400, description: 'Code invalide ou expiré.' })
  async loginWithCode(@Body() dto: LoginWithCodeDto, @Req() req: Request) {
    const result = await this.authService
      .loginWithCode(dto.email, dto.otp)
      .catch(async (error: unknown) => {
        await this.audit.record({
          action: AuditAction.LOGIN_RECOVERY_FAILED,
          ...auditContext(req),
        });
        throw error;
      });
    if (result.kind === 'password-login-required') {
      return { passwordLoginRequired: true };
    }
    return this.completeSession(
      result,
      AuditAction.LOGIN_RECOVERY_SUCCESS,
      req,
    );
  }

  @Throttle({
    global: {
      ttl: 60000,
      limit: throttleLimit('THROTTLE_AUTH_LIMIT'),
    },
  })
  @HttpCode(200)
  @EqualizedResponseTime()
  @Post('resend-login-code')
  @ApiOperation({
    summary: 'Renvoyer un code de récupération de connexion',
    description:
      "Réponse identique que l'email existe ou non, ou que le compte ne soit pas en attente de récupération (anti-énumération). Rate-limité par email cible (1 req/60s) en plus du throttle IP global.",
  })
  @ApiResponse({ status: 200, description: 'Demande de renvoi reçue.' })
  async resendLoginCode(@Body() dto: ResendLoginCodeDto, @Req() req: Request) {
    await this.authService.resendLoginCode(dto.email);
    await this.audit.record({
      action: AuditAction.LOGIN_RECOVERY_CODE_REQUESTED,
      ...auditContext(req),
    });
    return { ok: true };
  }

  @ApiBearerAuth('access-token')
  @UseGuards(AuthGuard)
  @Get('me')
  @ApiOperation({
    summary: 'Récupérer le profil utilisateur connecté',
    description:
      "Retourne les informations de l'utilisateur actuellement authentifié",
  })
  @ApiResponse({ status: 200, description: 'Profil utilisateur.' })
  @ApiResponse({ status: 401, description: 'Non authentifié.' })
  async me(@CurrentUser() user: User) {
    const userProfile = await this.authService.getUserProfile(user.id);
    return { user: userProfile };
  }
}

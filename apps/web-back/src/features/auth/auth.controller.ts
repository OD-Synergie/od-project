import {
  Controller,
  Post,
  Body,
  Res,
  Req,
  HttpCode,
  Get,
  Patch,
  UseGuards,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  AuditService,
  AuditAction,
  LoginTracker,
} from '@od-project/nest-audit';
import { LoginRecoveryRequiredException } from '@od-project/nest-login-recovery';
import { auditContext, ensureDeviceId } from '@shared/audit/audit-context';
import {
  EqualizedResponseTime,
  logger,
  throttleLimit,
} from '@od-project/nest-common';
import {
  CurrentUser,
  type SessionResult,
  SessionService,
  tokenLifetimes,
} from '@od-project/nest-auth';
import { Request, Response } from 'express';
import { AuthService } from '@features/auth/auth.service';
import {
  LoginDto,
  SignupDto,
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
  StartTotpDto,
  ConfirmTotpDto,
  ReplaceTotpDto,
} from '@features/auth/auth.dto';
import { AuthGuard } from '@features/auth/guards/auth.guard';
import { AdminInvitationService } from '@features/auth/services/admin-invitation.service';
import { TotpEnrollmentService } from '@features/auth/services/totp-enrollment.service';
import { User, Gender } from '@od-project/nest-users';
import { ApiOperation, ApiResponse, ApiBody, ApiTags } from '@nestjs/swagger';

/** Cookie du jeton d'appareil de confiance (second facteur). */
const TRUST_COOKIE = '__2fa-trust';
const TRUST_TOKEN_PATTERN = /^[0-9a-f]{64}$/;

/** Jeton d'appareil de confiance du cookie, s'il est bien formé. */
function readTrustToken(req: Request): string | undefined {
  const value: unknown = req.cookies?.[TRUST_COOKIE];
  return typeof value === 'string' && TRUST_TOKEN_PATTERN.test(value)
    ? value
    : undefined;
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly sessions: SessionService,
    private readonly totpEnrollment: TotpEnrollmentService,
    private readonly adminInvitation: AdminInvitationService,
    private readonly audit: AuditService,
    private readonly loginTracker: LoginTracker,
  ) {}

  /** Journalise un échec de connexion (IP + appareil) puis relance l'erreur. */
  private async auditLoginFailure(req: Request): Promise<void> {
    await this.audit.record({
      action: AuditAction.LOGIN_FAILED,
      ...auditContext(req),
    });
  }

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

  private accessCookieOptions() {
    const domain = process.env.COOKIE_DOMAIN ?? undefined;
    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: true,
      path: '/',
      domain,
      maxAge: tokenLifetimes().accessMs,
    };
  }

  private refreshCookieOptions() {
    const domain = process.env.COOKIE_DOMAIN ?? undefined;
    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: true,
      path: '/api/auth',
      domain,
      maxAge: tokenLifetimes().refreshMs,
    };
  }

  /**
   * Jeton d'appareil de confiance (dispense du second facteur). Envoyé
   * seulement à `/api/auth/login` et `/api/auth/login/*`, jamais lisible par
   * le JavaScript de la page.
   */
  private trustCookieOptions(maxAgeMs: number) {
    return {
      httpOnly: true,
      sameSite: 'strict' as const,
      secure: true,
      path: '/api/auth/login',
      domain: process.env.COOKIE_DOMAIN ?? undefined,
      maxAge: maxAgeMs,
    };
  }

  private setSessionCookies(
    res: Response,
    accessToken: string,
    refreshToken: string,
  ): void {
    res.cookie('__session', accessToken, this.accessCookieOptions());
    res.cookie('__refresh', refreshToken, this.refreshCookieOptions());
  }

  /** Ouvre la session côté navigateur et journalise la connexion réussie. */
  private async completeSession(
    session: SessionResult,
    action:
      | typeof AuditAction.LOGIN_SUCCESS
      | typeof AuditAction.LOGIN_RECOVERY_SUCCESS,
    req: Request,
    res: Response,
  ) {
    this.setSessionCookies(res, session.token, session.refreshToken);
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('Signin success', { userId: session.user.id, action });
    await this.loginTracker.recordLogin({
      action,
      user: session.user,
      ip: req.ip,
      deviceId: ensureDeviceId(req, res),
    });
    return { user: session.user };
  }

  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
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
    // Pas d'email en clair dans les logs (PII) — anti-énumération : signup ne
    // renvoie pas d'id (no-op silencieux si l'email existe déjà), rien de plus
    // à logger ici.
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('Signup attempt processed');
    return {
      message:
        'Inscription reçue. Si cette adresse est valide, un code de vérification vient d’être envoyé par email.',
    };
  }

  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
  })
  @HttpCode(200)
  @EqualizedResponseTime()
  @Post('login')
  @ApiOperation({
    summary: "Connexion (signin) - crée une session et renvoie l'utilisateur",
    description:
      'Authentifie un utilisateur et retourne un JWT dans un cookie httpOnly',
  })
  @ApiBody({ description: 'Credentials (email et password).', type: LoginDto })
  @ApiResponse({
    status: 200,
    description:
      "Connexion réussie ({ user }), ou second facteur exigé ({ twoFactorRequired: true, challengeToken, method }) : method EMAIL, un code est parti par mail ; TOTP, le code est dans l'application d'authentification.",
  })
  @ApiResponse({ status: 401, description: 'Identifiants invalides.' })
  @ApiResponse({ status: 400, description: 'Données invalides.' })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService
      .login(dto, readTrustToken(req))
      .catch(async (error: unknown) => {
        await this.auditLoginFailure(req);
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
    return this.completeSession(result, AuditAction.LOGIN_SUCCESS, req, res);
  }

  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
  })
  @HttpCode(200)
  @EqualizedResponseTime()
  @Post('login/verify-2fa')
  @ApiOperation({
    summary: 'Saisie du code du second facteur',
    description:
      "Termine la connexion avec le jeton de défi rendu par /auth/login et le code : reçu par mail (5 min, 3 essais), ou affiché par l'application d'authentification (5 échecs consécutifs : récupération de connexion). Ouvre la session et rend l'appareil de confiance (cookie HttpOnly) pour TWO_FACTOR_TRUST_HOURS, TWO_FACTOR_ADMIN_TRUST_HOURS pour un administrateur.",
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
  async verifyTwoFactor(
    @Body() dto: VerifyTwoFactorDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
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
    res.cookie(
      TRUST_COOKIE,
      result.trustToken,
      this.trustCookieOptions(result.trustTokenTtlMs),
    );
    return this.completeSession(result, AuditAction.LOGIN_SUCCESS, req, res);
  }

  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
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

  @UseGuards(AuthGuard)
  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
  })
  @Patch('two-factor')
  @ApiOperation({
    summary: 'Activer ou désactiver le second facteur',
    description:
      'Activer ne demande rien ; désactiver demande le mot de passe (INVALID_PASSWORD sinon) et retire les appareils de confiance. Obligatoire pour un administrateur (TWO_FACTOR_MANDATORY).',
  })
  @ApiBody({ type: SetTwoFactorDto })
  @ApiResponse({ status: 200, description: 'Réglage enregistré.' })
  @ApiResponse({ status: 400, description: 'Mot de passe incorrect.' })
  @ApiResponse({ status: 403, description: 'Obligatoire pour ce compte.' })
  async setTwoFactor(
    @CurrentUser() user: User,
    @Body() dto: SetTwoFactorDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const changed = await this.authService.setTwoFactor(
      user.id,
      dto.enabled,
      dto.password,
    );
    if (!dto.enabled) res.clearCookie(TRUST_COOKIE, this.trustCookieOptions(0));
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

  @UseGuards(AuthGuard)
  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
  })
  @HttpCode(200)
  @Post('two-factor/totp/setup')
  @ApiOperation({
    summary: "Activer une application d'authentification (étape 1)",
    description:
      "Administrateur seulement (TOTP_ADMIN_ONLY). Mot de passe confirmé (INVALID_PASSWORD sinon), puis nouveau secret rendu une seule fois avec l'URI otpauth:// à afficher en QR code. Rien ne change tant que l'étape 2 n'est pas faite.",
  })
  @ApiBody({ type: StartTotpDto })
  @ApiResponse({ status: 200, description: '{ secret, otpauthUri }.' })
  @ApiResponse({ status: 400, description: 'Mot de passe incorrect.' })
  @ApiResponse({ status: 403, description: 'Réservé aux administrateurs.' })
  @ApiResponse({
    status: 409,
    description: 'Déjà activée (TOTP_ALREADY_ENABLED).',
  })
  async startTotpEnrollment(
    @CurrentUser() user: User,
    @Body() dto: StartTotpDto,
  ) {
    return this.totpEnrollment.startEnrollment(user.id, dto.password);
  }

  @UseGuards(AuthGuard)
  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
  })
  @HttpCode(200)
  @Post('two-factor/totp/confirm')
  @ApiOperation({
    summary: "Activer une application d'authentification (étape 2)",
    description:
      "Premier code affiché par l'application : le compte passe en TOTP et les appareils de confiance sont retirés.",
  })
  @ApiBody({ type: ConfirmTotpDto })
  @ApiResponse({ status: 200, description: "{ twoFactorMethod: 'TOTP' }." })
  @ApiResponse({
    status: 400,
    description:
      'Code incorrect ou activation non commencée (INVALID_TOTP_CODE).',
  })
  async confirmTotpEnrollment(
    @CurrentUser() user: User,
    @Body() dto: ConfirmTotpDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.totpEnrollment.confirmEnrollment(user.id, dto.otp);
    res.clearCookie(TRUST_COOKIE, this.trustCookieOptions(0));
    await this.audit.record({
      action: AuditAction.TOTP_ENABLED,
      actorUserId: user.id,
      targetUserId: user.id,
      ...auditContext(req),
    });
    return { twoFactorMethod: 'TOTP' as const };
  }

  @UseGuards(AuthGuard)
  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
  })
  @HttpCode(200)
  @Post('two-factor/totp/replace')
  @ApiOperation({
    summary: "Remplacer l'application d'authentification (étape 1)",
    description:
      "Changement de téléphone : mot de passe (INVALID_PASSWORD) et code de l'application ACTUELLE (INVALID_TOTP_CODE), puis nouveau secret rendu une seule fois avec l'URI otpauth://. L'ancienne application reste valable jusqu'à l'étape 2.",
  })
  @ApiBody({ type: ReplaceTotpDto })
  @ApiResponse({ status: 200, description: '{ secret, otpauthUri }.' })
  @ApiResponse({ status: 400, description: 'Mot de passe ou code incorrect.' })
  @ApiResponse({
    status: 409,
    description: 'Pas de TOTP actif (TOTP_NOT_ENABLED).',
  })
  async startTotpReplacement(
    @CurrentUser() user: User,
    @Body() dto: ReplaceTotpDto,
  ) {
    return this.totpEnrollment.startReplacement(user.id, dto.password, dto.otp);
  }

  @UseGuards(AuthGuard)
  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
  })
  @HttpCode(200)
  @Post('two-factor/totp/replace/confirm')
  @ApiOperation({
    summary: "Remplacer l'application d'authentification (étape 2)",
    description:
      'Code de la NOUVELLE application : elle remplace l’ancienne, les appareils de confiance sont retirés.',
  })
  @ApiBody({ type: ConfirmTotpDto })
  @ApiResponse({ status: 200, description: "{ twoFactorMethod: 'TOTP' }." })
  @ApiResponse({
    status: 400,
    description: 'Code incorrect ou rien en attente (INVALID_TOTP_CODE).',
  })
  async confirmTotpReplacement(
    @CurrentUser() user: User,
    @Body() dto: ConfirmTotpDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.totpEnrollment.confirmReplacement(user.id, dto.otp);
    res.clearCookie(TRUST_COOKIE, this.trustCookieOptions(0));
    await this.audit.record({
      action: AuditAction.TOTP_REPLACED,
      actorUserId: user.id,
      targetUserId: user.id,
      ...auditContext(req),
    });
    return { twoFactorMethod: 'TOTP' as const };
  }

  @UseGuards(AuthGuard)
  @Post('logout')
  @ApiOperation({
    summary: "Déconnexion de l'utilisateur",
    description: 'Invalide les tokens et supprime les cookies',
  })
  @ApiResponse({ status: 200, description: 'Déconnexion réussie.' })
  @ApiResponse({ status: 401, description: 'Non authentifié.' })
  async logout(
    @CurrentUser() user: User,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.logout(user.id);
    // Stryker disable next-line StringLiteral,ObjectLiteral,CallExpression: appel, message et méta de log, non assertés (anti-bruit)
    logger.info('Logout', { userId: user.id });
    await this.audit.record({
      action: AuditAction.LOGOUT,
      actorUserId: user.id,
      ...auditContext(req),
    });

    const accessOpts = this.accessCookieOptions();
    const refreshOpts = this.refreshCookieOptions();
    res.clearCookie('__session', {
      path: accessOpts.path,
      domain: accessOpts.domain,
    });
    res.clearCookie('__refresh', {
      path: refreshOpts.path,
      domain: refreshOpts.domain,
    });

    return { ok: true };
  }

  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_REFRESH_LIMIT') },
  })
  @HttpCode(200)
  @Post('refresh')
  @ApiOperation({
    summary: "Renouveler les tokens d'authentification",
    description:
      'Utilise le refresh token pour générer un nouveau couple access + refresh token',
  })
  @ApiResponse({ status: 200, description: 'Tokens renouvelés.' })
  @ApiResponse({
    status: 401,
    description: 'Refresh token invalide ou expiré.',
  })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const currentRefreshToken = req.cookies?.['__refresh'];
    if (!currentRefreshToken) {
      throw new UnauthorizedException('No refresh token');
    }
    const { accessToken, refreshToken } = await this.sessions.refresh(
      currentRefreshToken,
      auditContext(req),
    );
    this.setSessionCookies(res, accessToken, refreshToken);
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
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
  })
  @HttpCode(200)
  @EqualizedResponseTime()
  @Post('resend-verification')
  @ApiOperation({
    summary: "Renvoyer un nouveau code de vérification d'email",
    description:
      "Réponse identique que l'email existe ou non (anti-énumération). Rate-limité par email cible (1 req/60s) en plus du throttle IP global.",
  })
  @ApiResponse({ status: 200, description: 'Demande de renvoi reçue.' })
  async resendVerification(@Body() dto: ResendVerificationDto) {
    // Anti-énumération + rate-limit par email cible : la logique est consolidée
    // dans `AuthService.resendVerification` (no-op silencieux si throttle,
    // user inconnu, ou déjà vérifié — réponse identique côté client).
    await this.authService.resendVerification(dto.email);
    return { ok: true };
  }

  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
  })
  @HttpCode(200)
  @EqualizedResponseTime()
  @Post('forgot-password')
  @ApiOperation({
    summary: 'Demander la réinitialisation du mot de passe',
    description:
      "Réponse identique que l'email existe ou non (anti-énumération). Rate-limité par email cible (1 req/60s) en plus du throttle IP global.",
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
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
  })
  @HttpCode(200)
  @EqualizedResponseTime()
  @Post('admin-invitation/verify-code')
  @ApiOperation({
    summary: "Vérifier le code d'invitation d'un administrateur",
    description:
      'Échange le code reçu par mail contre un jeton à usage unique, à présenter à `reset-password` pour définir le mot de passe.',
  })
  @ApiResponse({ status: 200, description: 'Code accepté, jeton renvoyé.' })
  @ApiResponse({ status: 400, description: 'Code invalide ou expiré.' })
  async verifyAdminInvitationCode(@Body() dto: VerifyEmailCodeDto) {
    return this.adminInvitation.verifyCode(dto.email, dto.code);
  }

  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
  })
  @HttpCode(200)
  @EqualizedResponseTime()
  @Post('admin-invitation/resend-code')
  @ApiOperation({ summary: "Renvoyer un code d'invitation administrateur" })
  @ApiResponse({ status: 200, description: 'Réponse toujours identique.' })
  async resendAdminInvitationCode(@Body() dto: ResendVerificationDto) {
    await this.adminInvitation.resendCode(dto.email);
    return { ok: true };
  }

  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
  })
  @HttpCode(200)
  @Post('reset-password')
  @ApiOperation({
    summary: 'Réinitialiser le mot de passe via le token reçu par mail',
    description:
      'Consomme le token de reset (1h de validité) et applique le nouveau mot de passe. Déconnecte toutes les sessions existantes.',
  })
  @ApiResponse({ status: 200, description: 'Mot de passe réinitialisé.' })
  @ApiResponse({ status: 400, description: 'Lien invalide ou expiré.' })
  async resetPassword(@Body() dto: ResetPasswordDto, @Req() req: Request) {
    const { userId, activatedAdmin } = await this.authService.resetPassword(
      dto.token,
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

  @UseGuards(AuthGuard)
  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
  })
  @HttpCode(200)
  @Post('change-password')
  @ApiOperation({
    summary: 'Changer son mot de passe',
    description:
      'Mot de passe actuel exigé (INVALID_PASSWORD sinon). Ferme toutes les sessions, en rouvre une pour ce navigateur, retire les appareils de confiance et prévient le titulaire par mail.',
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
    @Res({ passthrough: true }) res: Response,
  ) {
    const session = await this.authService.changePassword(
      user.id,
      dto.currentPassword,
      dto.newPassword,
    );
    this.setSessionCookies(res, session.token, session.refreshToken);
    res.clearCookie(TRUST_COOKIE, this.trustCookieOptions(0));
    await this.audit.record({
      action: AuditAction.PASSWORD_CHANGED,
      actorUserId: user.id,
      ...auditContext(req),
    });
    return { ok: true };
  }

  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
  })
  @HttpCode(200)
  @EqualizedResponseTime()
  @Post('login-with-code')
  @ApiOperation({
    summary: 'Connexion via un code de récupération reçu par mail',
    description:
      "Consomme le code (6 chiffres, 5min de validité) envoyé après trop d'échecs de mot de passe et débloque le compte. Sans second facteur, le code seul reconnecte ({ user }). Avec second facteur, il ne fait que débloquer ({ passwordLoginRequired: true }) : reconnexion par mot de passe puis code.",
  })
  @ApiBody({
    description: 'Email et code de récupération.',
    type: LoginWithCodeDto,
  })
  @ApiResponse({ status: 200, description: 'Compte débloqué.' })
  @ApiResponse({ status: 400, description: 'Code invalide ou expiré.' })
  async loginWithCode(
    @Body() dto: LoginWithCodeDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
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
      res,
    );
  }

  @Throttle({
    global: { ttl: 60000, limit: throttleLimit('THROTTLE_AUTH_LIMIT') },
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

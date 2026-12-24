import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@od-project/db-schema';
import { SecurityNotifier, SecurityNoticeKind } from '@od-project/nest-audit';
import {
  EmailResendRateLimiter,
  EmailVerificationService,
  InvalidVerificationCodeException,
} from '@od-project/nest-email-verification';
import {
  InvalidLoginRecoveryCodeException,
  LoginRecoveryRequestRateLimiter,
  LoginRecoveryRequiredException,
  LoginRecoveryService,
} from '@od-project/nest-login-recovery';
import {
  PasswordResetRequestRateLimiter,
  PasswordResetService,
} from '@od-project/nest-password-reset';
import {
  InvalidTotpCodeException,
  InvalidTwoFactorCodeException,
  TrustedDeviceService,
  TwoFactorMandatoryException,
  TwoFactorResendRateLimiter,
  TwoFactorResendUnavailableException,
  TwoFactorService,
} from '@od-project/nest-two-factor';
import {
  DuplicateEmailException,
  Gender,
  Role,
  User,
  UserAdapter,
  UserNotFoundException,
  UsersService,
} from '@od-project/nest-users';
import {
  AUTH_PRISMA_CLIENT,
  type AuthenticatedProfile,
  type LoginResult,
  type MailRecipient,
  type PasswordResetResult,
  type SessionResult,
  type TwoFactorChallengeResult,
  type TwoFactorStatus,
  type VerifiedSessionResult,
} from '../auth.types';
import { InvalidCredentialsException } from '../exceptions/auth.exceptions';
import type { PasswordService } from '../ports/password-service.port';
import type { JwtPayload, TokenService } from '../ports/token-service.port';
import { PasswordConfirmationService } from './password-confirmation.service';
import { SessionService } from './session.service';

/**
 * Parcours d'authentification communs à web-back et mobile-back : inscription,
 * vérification d'email, connexion et second facteur, récupération de connexion,
 * mots de passe, profil.
 *
 * Chaque app l'étend pour ce qui lui est propre : la forme de la
 * réinitialisation du mot de passe (`sendPasswordReset` : lien ou code) et ses
 * conditions d'ouverture de session (`assertMayOpenSession`).
 */
@Injectable()
export abstract class AuthCoreService {
  private readonly LOGIN_RECOVERY_THRESHOLD: number;
  private dummyHash?: Promise<string>;

  constructor(
    protected readonly usersService: UsersService,
    @Inject('TokenService') private readonly tokenService: TokenService,
    @Inject('PasswordService')
    protected readonly passwordService: PasswordService,
    private readonly passwordConfirmation: PasswordConfirmationService,
    private readonly sessions: SessionService,
    private readonly emailVerification: EmailVerificationService,
    private readonly emailResendRateLimiter: EmailResendRateLimiter,
    protected readonly passwordReset: PasswordResetService,
    private readonly passwordResetRateLimiter: PasswordResetRequestRateLimiter,
    private readonly loginRecovery: LoginRecoveryService,
    private readonly loginRecoveryRateLimiter: LoginRecoveryRequestRateLimiter,
    @Inject(AUTH_PRISMA_CLIENT) private readonly prisma: PrismaClient,
    protected readonly twoFactor: TwoFactorService,
    private readonly trustedDevices: TrustedDeviceService,
    private readonly twoFactorResendRateLimiter: TwoFactorResendRateLimiter,
    private readonly notifier: SecurityNotifier,
  ) {
    // Validé et complété par `createEnvValidator` au démarrage.
    this.LOGIN_RECOVERY_THRESHOLD = parseInt(
      process.env.LOGIN_RECOVERY_THRESHOLD!,
      10,
    );
  }

  /** Envoie le mail de réinitialisation : lien (web) ou code (mobile). */
  protected abstract sendPasswordReset(recipient: MailRecipient): Promise<void>;

  /**
   * Condition propre à l'app, vérifiée après un mot de passe correct et un
   * email vérifié, avant toute session ou tout défi. Aucune par défaut.
   */
  protected assertMayOpenSession?(user: User): void;

  // ============================================
  // Login
  // ============================================

  /**
   * Anti-énumération : sans mot de passe correct, un email inconnu et un
   * compte existant donnent la même réponse (`InvalidCredentialsException`)
   * dans le même temps (Argon2 est calculé dans les deux cas). Seules
   * exceptions : un compte en récupération répond `LOGIN_RECOVERY_REQUIRED`,
   * indispensable au parcours, et `EMAIL_NOT_VERIFIED` n'est révélé qu'à qui
   * connaît le mot de passe.
   *
   * Second facteur : exigé pour un administrateur, ou un utilisateur qui l'a
   * activé, sauf depuis un appareil de confiance (`trustToken`). Le code n'est
   * envoyé qu'après un mot de passe correct.
   */
  async login(
    input: { email: string; password: string },
    trustToken?: string,
  ): Promise<LoginResult> {
    const userWithPassword =
      await this.usersService.findUserByEmailWithPassword(input.email);
    if (!userWithPassword) {
      await this.passwordService.verify(
        await this.timingDummyHash(),
        input.password,
      );
      throw new InvalidCredentialsException();
    }

    // Compte en attente de récupération (seuil LOGIN_RECOVERY_THRESHOLD déjà
    // atteint lors d'une tentative précédente) : le mot de passe n'est plus
    // du tout vérifié tant qu'un code valide n'a pas été saisi via
    // `POST /auth/login-with-code`. Pas de renvoi automatique de code ici —
    // si le code initial a expiré, l'utilisateur en redemande un explicitement
    // via `POST /auth/resend-login-code` (même UX que resend-verification).
    if (userWithPassword.isBlocked) {
      throw new LoginRecoveryRequiredException();
    }

    await this.assertPassword(userWithPassword, input.password);
    // Le mot de passe est bon : le compteur repart à zéro AVANT le contrôle
    // de l'email, sinon un compte non vérifié basculerait en récupération à
    // force de tentatives correctes.
    await this.resetFailedAttempts(userWithPassword.id);
    await this.emailVerification.assertVerified(userWithPassword.id);
    this.assertMayOpenSession?.(userWithPassword);

    return this.openSessionOrChallenge(userWithPassword, trustToken);
  }

  // ============================================
  // Second facteur — /auth/login/verify-2fa, /auth/login/resend-2fa
  // ============================================

  /**
   * Après un mot de passe correct : session directe, sauf si le second
   * facteur est exigé et que l'appareil n'est pas de confiance.
   */
  private async openSessionOrChallenge(
    user: User,
    trustToken: string | undefined,
  ): Promise<LoginResult> {
    const skipSecondFactor =
      !this.twoFactor.isRequired(user) ||
      (await this.trustedDevices.isTrusted(user.id, trustToken));
    return skipSecondFactor
      ? this.sessions.open(user)
      : this.startTwoFactor(user);
  }

  /**
   * Envoie le code (méthode EMAIL seulement) et signe le jeton de défi qui
   * permettra de le saisir.
   */
  private async startTwoFactor(user: User): Promise<TwoFactorChallengeResult> {
    const method = this.twoFactor.methodFor(user);
    // Un code encore valable n'est pas remplacé (un nouveau login ne doit pas
    // annuler celui que le titulaire est en train de saisir). Plafond atteint :
    // rien n'est envoyé, mais le défi est rendu quand même (le mot de passe est
    // correct, il n'y a rien à cacher) ; l'écran le dit (`codeDelivery`).
    const codeDelivery =
      method === 'EMAIL'
        ? await this.twoFactor.issueLoginCode({
            userId: user.id,
            email: user.email,
            firstName: user.firstName,
          })
        : undefined;
    const challengeToken = await this.tokenService.signTwoFactorChallenge({
      sub: user.id,
      tokenVersion: user.tokenVersion,
    });
    return { kind: 'two-factor', challengeToken, method, codeDelivery };
  }

  /**
   * Vérifie le jeton de défi et le code (mail ou application
   * d'authentification selon la méthode), puis ouvre la session et rend un
   * jeton d'appareil de confiance (dispense du second facteur : 18 h pour un
   * utilisateur, 9 h pour un administrateur). Jeton invalide ou expiré,
   * session révoquée depuis (`tokenVersion` changé : déconnexion, mot de passe
   * réinitialisé) : `InvalidTwoFactorCodeException`.
   */
  async verifyTwoFactor(
    challengeToken: string,
    otp: string,
  ): Promise<VerifiedSessionResult> {
    const user = await this.findChallengedUser(challengeToken);
    if (!user) throw new InvalidTwoFactorCodeException();
    // Compte passé en récupération entre-temps : le code ne suffit plus.
    if (user.isBlocked) throw new LoginRecoveryRequiredException();

    const outcome = await this.twoFactor.verify(user, otp);
    if (outcome.status === 'valid') {
      return this.openVerifiedSession(user, outcome.via);
    }
    return this.rejectSecondFactor(user, outcome.status);
  }

  private async openVerifiedSession(
    user: User,
    via: VerifiedSessionResult['via'],
  ): Promise<VerifiedSessionResult> {
    const trust = await this.trustedDevices.trust(user);
    const session = await this.sessions.open(user);
    return {
      ...session,
      trustToken: trust.token,
      trustTokenTtlMs: trust.ttlMs,
      via,
    };
  }

  /**
   * Code refusé. Au plafond d'échecs du TOTP, le compte passe en
   * récupération de connexion (même mécanisme que pour le mot de passe : un
   * code par mail le débloque, puis il faut repasser mot de passe et TOTP).
   */
  private async rejectSecondFactor(
    user: User,
    status: 'invalid' | 'locked',
  ): Promise<never> {
    if (status === 'locked') {
      await this.blockForRecovery(user);
    }
    throw this.twoFactor.methodFor(user) === 'TOTP'
      ? new InvalidTotpCodeException()
      : new InvalidTwoFactorCodeException();
  }

  /**
   * Renvoie un code (1 par minute et par compte, et dans la limite du plafond
   * quotidien). Jeton invalide ou renvoi trop rapproché : aucun envoi, sans
   * erreur. Méthode TOTP : rien à envoyer, `TWO_FACTOR_RESEND_UNAVAILABLE`.
   */
  async resendTwoFactor(challengeToken: string): Promise<void> {
    const user = await this.findChallengedUser(challengeToken);
    if (!user || user.isBlocked) return;
    this.assertCodeIsEmailed(user);
    if (!this.twoFactorResendRateLimiter.tryAcquire(user.id)) return;
    await this.twoFactor.issueCode({
      userId: user.id,
      email: user.email,
      firstName: user.firstName,
    });
  }

  private assertCodeIsEmailed(user: User): void {
    if (this.twoFactor.methodFor(user) === 'TOTP') {
      throw new TwoFactorResendUnavailableException();
    }
  }

  /** Le compte désigné par un jeton de défi encore valable, sinon `null`. */
  private async findChallengedUser(
    challengeToken: string,
  ): Promise<User | null> {
    let payload: JwtPayload;
    try {
      payload =
        await this.tokenService.verifyTwoFactorChallenge(challengeToken);
    } catch {
      return null;
    }
    const user = await this.usersService.findUserById(payload.sub);
    if (!user || user.tokenVersion !== payload.tokenVersion) return null;
    return user;
  }

  /**
   * Réglage du second facteur par l'utilisateur connecté. Activer ne demande
   * rien ; désactiver demande le mot de passe (une session volée ne doit pas
   * retirer la protection) et retire les appareils de confiance. Refusé pour
   * un administrateur, pour qui il est obligatoire. Renvoie `true` si l'état
   * a changé.
   */
  async setTwoFactor(
    userId: string,
    enabled: boolean,
    password?: string,
  ): Promise<boolean> {
    const user = await this.usersService.findUserById(userId);
    if (!user) throw new UserNotFoundException(userId);
    if (!enabled) await this.assertMayDisableTwoFactor(user, password);

    const { count } = await this.prisma.user.updateMany({
      where: { id: userId, twoFactorEnabled: !enabled },
      data: { twoFactorEnabled: enabled },
    });
    if (!enabled) await this.afterTwoFactorDisabled(user, count === 1);
    return count === 1;
  }

  /**
   * Après une désactivation : plus aucun appareil dispensé du code, et le
   * titulaire est prévenu si elle a eu lieu (une session volée ne doit pas
   * retirer la protection en silence).
   */
  private async afterTwoFactorDisabled(
    user: User,
    changed: boolean,
  ): Promise<void> {
    await this.trustedDevices.revokeAll(user.id);
    if (changed) {
      await this.notifier.notify(user, SecurityNoticeKind.TWO_FACTOR_DISABLED);
    }
  }

  /** Désactivation : refusée à un administrateur, sinon confirmée par mot de passe. */
  private async assertMayDisableTwoFactor(
    user: User,
    password: string | undefined,
  ): Promise<void> {
    if (this.twoFactor.isMandatory(user)) {
      throw new TwoFactorMandatoryException();
    }
    await this.passwordConfirmation.assert(user.id, password);
  }

  /**
   * Hash Argon2 d'un secret aléatoire, calculé une seule fois : vérifier un
   * mot de passe contre lui coûte le même temps qu'une vraie vérification.
   */
  private timingDummyHash(): Promise<string> {
    this.dummyHash ??= Promise.resolve(
      this.passwordService.hash(randomBytes(32).toString('hex')),
    );
    return this.dummyHash;
  }

  /**
   * Décompte l'essai AVANT de comparer le mot de passe : des requêtes
   * simultanées ne peuvent pas en tester plus que le seuil. Un succès remet
   * ensuite le compteur à zéro (cf. `login`).
   *
   * Échec : bascule en recovery une fois le seuil atteint, sinon même erreur
   * générique qu'un email inconnu. Au-delà du seuil, le mot de passe n'est
   * pas comparé.
   */
  private async assertPassword(
    user: { id: string; email: string; firstName: string; password: string },
    password: string,
  ): Promise<void> {
    const attempt = await this.incrementFailedAttempts(user.id);
    const isValid =
      attempt <= this.LOGIN_RECOVERY_THRESHOLD &&
      (await this.passwordService.verify(user.password, password));
    if (isValid) return;

    if (attempt >= this.LOGIN_RECOVERY_THRESHOLD) {
      await this.blockForRecovery(user);
    }
    throw new InvalidCredentialsException();
  }

  /**
   * Seuil d'échecs atteint : bloque le compte (récupération de connexion) et
   * lève `LoginRecoveryRequiredException`, qui porte l'identifiant du compte
   * si CETTE requête l'a bloqué (journalisé `ACCOUNT_BLOCKED` par le
   * contrôleur).
   */
  private async blockForRecovery(user: {
    id: string;
    email: string;
    firstName: string;
  }): Promise<never> {
    const blocked = await this.startLoginRecovery(user);
    throw new LoginRecoveryRequiredException(blocked ? user.id : undefined);
  }

  /**
   * Bloque le compte et envoie le code de récupération. L'écriture
   * conditionnelle garantit un seul code même si plusieurs requêtes basculent
   * en même temps. Renvoie `true` si CETTE requête a bloqué le compte.
   */
  private async startLoginRecovery(user: {
    id: string;
    email: string;
    firstName: string;
  }): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({
        where: { id: user.id, isBlocked: false },
        data: { isBlocked: true },
      });
      if (count === 0) return false;
      await this.sendLoginRecovery(
        { userId: user.id, email: user.email, firstName: user.firstName },
        tx,
      );
      return true;
    });
  }

  /**
   * Code de récupération par mail ; au quota journalier de codes, un lien de
   * réinitialisation du mot de passe à la place (il débloque aussi le compte).
   * Un lien ne se devine pas : épuiser les codes d'un compte ne prive donc pas
   * son titulaire de tout moyen de se reconnecter.
   */
  private async sendLoginRecovery(
    recipient: MailRecipient,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const sent = await this.loginRecovery.issueCode(recipient, tx);
    if (!sent) {
      await this.passwordReset.requestReset(
        { ...recipient, reason: 'code-quota' },
        tx,
      );
    }
  }

  // ============================================
  // Signup (anti-énumération)
  // ============================================

  /**
   * Crée un compte non-vérifié et enqueue le mail de vérification (code à 6
   * chiffres).
   *
   * Atomicité : la création du user + userInfos + emailVerificationCode +
   * outbox.enqueue se fait dans une seule transaction Prisma. Si l'enqueue
   * échoue, tout est rollback — pas de user fantôme sans mail.
   *
   * Anti-énumération : si l'email existe déjà, no-op silencieux.
   */
  async signup(input: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    gender: Gender;
    birthdate: string;
  }): Promise<void> {
    // Hasher systématiquement (égaliser le timing entre nouveau / existant).
    const passwordHash = await this.passwordService.hash(input.password);

    const existing = await this.usersService.findUserByEmail(input.email);
    if (existing) return; // no-op silencieux

    try {
      await this.prisma.$transaction(async (tx) => {
        const createdUser = await this.usersService.createUserTx(
          tx,
          {
            firstName: input.firstName,
            lastName: input.lastName,
            email: input.email,
            role: Role.USER,
            isBlocked: false,
          },
          passwordHash,
        );

        // UserInfos (date complète chiffrée + mois en clair, via UsersService)
        await this.usersService.createUserInfosTx(tx, {
          userId: createdUser.id,
          gender: input.gender,
          birthdate: input.birthdate,
          rgpdConsent: false,
        });

        // Code de vérification + enqueue outbox mail (atomique dans tx).
        await this.emailVerification.issueCode({
          userId: createdUser.id,
          email: input.email,
          firstName: input.firstName,
          tx,
        });
      });
    } catch (e) {
      // Même email inscrit par une autre requête entre la vérification et
      // l'insertion : erreur ignorée, pour ne pas révéler que le compte existe.
      if (e instanceof DuplicateEmailException) return;
      throw e;
    }
  }

  // ============================================
  // Vérification email par CODE — endpoint /auth/verify-email-code
  // ============================================

  /**
   * Consomme le code à 6 chiffres reçu par mail (saisi dans l'app).
   *
   * Anti-énumération : un email inconnu lève la MÊME exception qu'un mauvais code
   * (`INVALID_VERIFICATION_CODE`, même message) — on ne révèle pas si le compte
   * existe. Le plafond de 3 mauvais essais par code est appliqué par le package.
   */
  async verifyEmailCode(
    email: string,
    code: string,
  ): Promise<{ userId: string }> {
    const user = await this.usersService.findUserByEmail(email);
    if (!user) throw new InvalidVerificationCodeException();
    return this.emailVerification.verifyCode({ userId: user.id, code });
  }

  // ============================================
  // Resend verification — endpoint /auth/resend-verification
  // ============================================

  /**
   * Régénère un code à 6 chiffres et enqueue un nouveau mail (les anciens codes
   * sont invalidés).
   *
   * Anti-énumération : réponse identique que l'email soit inconnu, déjà vérifié
   * ou throttlé (no-op silencieux). Le rate-limit par email (en complément du
   * `@Throttle` IP) est appliqué ici pour partager la même politique entre les
   * apps consommant cette feature.
   */
  async resendVerification(email: string): Promise<void> {
    if (!this.emailResendRateLimiter.tryAcquire(email)) return;

    const user = await this.findUnverifiedUserByEmail(email);
    if (!user) return;

    await this.emailVerification.resendCode({
      userId: user.id,
      email,
      firstName: user.firstName,
    });
  }

  private async findUnverifiedUserByEmail(
    email: string,
  ): Promise<{ id: string; firstName: string } | null> {
    const user = await this.usersService.findUserByEmail(email);
    if (!user) return null;

    // Lookup additionnel pour récupérer emailVerifiedAt (pas dans le User domain).
    const userRow = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { emailVerifiedAt: true },
    });
    if (userRow?.emailVerifiedAt) return null;

    return user;
  }

  // ============================================
  // Mot de passe : oublié, réinitialisé, changé
  // ============================================

  /**
   * Envoie de quoi réinitialiser le mot de passe (`sendPasswordReset`).
   *
   * Anti-énumération : réponse identique que l'email existe, soit inconnu,
   * soit throttlé (no-op silencieux) — même contrat que resendVerification.
   * Le rate-limit par email (en complément du `@Throttle` IP) protège aussi
   * le crédit Brevo et la boîte mail d'une victime.
   */
  async forgotPassword(email: string): Promise<void> {
    if (!this.tryAcquirePasswordMail(email)) return;

    const user = await this.usersService.findUserByEmail(email);
    if (!user) return;

    await this.sendPasswordReset({
      userId: user.id,
      email,
      firstName: user.firstName,
    });
  }

  /** Limite les mails de mot de passe demandés pour un même email. */
  protected tryAcquirePasswordMail(email: string): boolean {
    return this.passwordResetRateLimiter.tryAcquire(email);
  }

  /**
   * Suites d'une réinitialisation : toutes les sessions sont fermées (un
   * attaquant connecté avec l'ancien mot de passe ne le reste pas), plus aucun
   * appareil n'est dispensé du second facteur, les échecs TOTP repartent de
   * zéro et le titulaire est prévenu, sauf s'il vient d'activer son compte.
   */
  protected async afterPasswordReset(
    result: PasswordResetResult,
  ): Promise<PasswordResetResult> {
    const { userId, activatedAdmin } = result;
    await this.sessions.closeAll(userId);
    await this.trustedDevices.revokeAll(userId);
    await this.twoFactor.onAccountUnblocked(userId);
    if (!activatedAdmin) await this.notifyPasswordChanged(userId);
    return result;
  }

  /**
   * Changement par l'utilisateur connecté, son mot de passe actuel confirmé.
   * Toutes les sessions sont fermées et une nouvelle est rendue pour l'appareil
   * qui agit ; les liens et codes de réinitialisation en circulation et les
   * appareils de confiance ne valent plus.
   */
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<SessionResult> {
    await this.passwordConfirmation.assert(userId, currentPassword);
    const passwordHash = await this.passwordService.hash(newPassword);
    await this.passwordReset.replacePassword(userId, passwordHash);
    await this.sessions.closeAll(userId);
    await this.trustedDevices.revokeAll(userId);

    const user = await this.notifyPasswordChanged(userId);
    if (!user) throw new UserNotFoundException(userId);
    return this.sessions.open(user);
  }

  private async notifyPasswordChanged(userId: string): Promise<User | null> {
    const user = await this.usersService.findUserById(userId);
    if (user) {
      await this.notifier.notify(user, SecurityNoticeKind.PASSWORD_CHANGED);
    }
    return user;
  }

  // ============================================
  // Login with code — endpoint /auth/login-with-code
  // ============================================

  /**
   * Consomme un code de récupération. Délègue la validation au package, qui
   * débloque le compte (`isBlocked = false`) atomiquement avec la
   * consommation du code, puis remet `LoginAttempt.failedAttempts` à zéro.
   *
   * Sans second facteur, ouvre la session sans revérifier le mot de passe.
   * Avec second facteur, le code ne fait que débloquer le compte
   * (`password-login-required`) : il ne prouve que l'accès à la boîte mail,
   * comme le second facteur lui-même ; l'utilisateur se reconnecte avec son
   * mot de passe, puis le code du second facteur.
   */
  async loginWithCode(
    email: string,
    otp: string,
  ): Promise<SessionResult | { kind: 'password-login-required' }> {
    const user = await this.usersService.findUserByEmail(email);
    // Email inconnu : on lève la même exception qu'un code invalide (pas de
    // distinction de message/errorCode entre les deux, aucune fuite d'info).
    if (!user) throw new InvalidLoginRecoveryCodeException();

    const { userId } = await this.loginRecovery.verifyCode({
      userId: user.id,
      otp,
    });
    await this.resetFailedAttempts(userId);
    await this.twoFactor.onAccountUnblocked(userId);

    if (this.twoFactor.isRequired(user)) {
      return { kind: 'password-login-required' };
    }
    return this.sessions.open(user);
  }

  // ============================================
  // Resend login code — endpoint /auth/resend-login-code
  // ============================================

  /**
   * Régénère un code de récupération et enqueue un nouveau mail.
   *
   * Anti-énumération : réponse identique que l'email existe, soit inconnu,
   * soit le compte n'est pas en attente de récupération, soit throttlé
   * (no-op silencieux) — même contrat que resendVerification/forgotPassword.
   * Ne réémet **que** si le compte est actuellement `isBlocked` : un compte
   * qui n'a jamais échoué de mot de passe ne doit pas pouvoir être basculé en
   * recovery par un tiers qui spammerait cet endpoint.
   */
  async resendLoginCode(email: string): Promise<void> {
    if (!this.loginRecoveryRateLimiter.tryAcquire(email)) return;

    const user = await this.usersService.findUserByEmail(email);
    if (!user || !user.isBlocked) return;

    await this.sendLoginRecovery({
      userId: user.id,
      email,
      firstName: user.firstName,
    });
  }

  // ============================================
  // Logout
  // ============================================

  /** Déconnexion : ferme toutes les sessions du compte, sur tous les appareils. */
  async logout(userId: string): Promise<void> {
    await this.sessions.closeAll(userId);
  }

  // ============================================
  // Profil utilisateur (/me)
  // ============================================

  async getUserProfile(userId: string): Promise<AuthenticatedProfile> {
    const user = await this.usersService.findUserById(userId);
    if (!user) throw new UserNotFoundException(userId);

    // Seul un USER a un profil détaillé (`userInfos`) ; un ADMIN n'en a pas.
    const userInfos =
      user.role === Role.USER
        ? await this.usersService.findUserInfosByUserId(user.id)
        : null;

    return {
      ...UserAdapter.toPublic(user),
      userInfos: userInfos || null,
      ...this.twoFactorStatus(user),
    };
  }

  private twoFactorStatus(user: User): TwoFactorStatus {
    return {
      twoFactorEnabled: this.twoFactor.isRequired(user),
      twoFactorMandatory: this.twoFactor.isMandatory(user),
      twoFactorMethod: this.twoFactor.methodFor(user),
      totpEnrollmentRequired: this.twoFactor.requiresTotpEnrollment(user),
      isSuperAdmin: user.isSuperAdmin,
    };
  }

  // ============================================
  // Login attempts (helpers internes, queries Prisma direct)
  // ============================================

  private async incrementFailedAttempts(userId: string): Promise<number> {
    const loginAttempt = await this.prisma.loginAttempt.upsert({
      where: { userId },
      update: { failedAttempts: { increment: 1 } },
      create: { userId, failedAttempts: 1 },
    });
    return loginAttempt.failedAttempts;
  }

  private async resetFailedAttempts(userId: string): Promise<void> {
    await this.prisma.loginAttempt.updateMany({
      where: { userId },
      data: { failedAttempts: 0 },
    });
  }
}

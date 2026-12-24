import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@od-project/db-schema';
import { OutboxService } from '@od-project/nest-outbox';
import {
  PASSWORD_RESET_PRISMA_CLIENT,
  OutboxEventType,
  UserPasswordResetPayload,
  UserPasswordResetCodePayload,
  UserAdminInvitationPayload,
  PrismaLikeClient,
  type LinkDelivery,
  type ResetCodeDelivery,
} from '../password-reset.types';
import { InvalidPasswordResetTokenException } from '../exceptions/invalid-password-reset-token.exception';
import { InvalidPasswordResetCodeException } from '../exceptions/invalid-password-reset-code.exception';
import { PasswordResetTokenService } from './password-reset-token.service';
import { PasswordResetCodeService } from './password-reset-code.service';

/**
 * Service épais qui orchestre le flow reset de mot de passe pour les apps.
 *
 * Deux variantes du même flow : lien par mail (web, `requestReset` /
 * `resetPassword`) et code à 6 chiffres saisi dans l'application (mobile,
 * `requestCode` / `resetPasswordWithCode`). Un reset réussi invalide les liens
 * ET les codes du compte.
 *
 * Conçu pour être consommé par l'`AuthService` de chaque app :
 * - `requestReset` : pour l'endpoint `POST /auth/forgot-password` (invalidate
 *   + new token + enqueue mail). L'app est responsable du lookup user et de
 *   l'anti-énumération (même contrat que `EmailVerificationService.resendCode`) —
 *   ce service ne sait pas si un user existe.
 * - `resetPassword` : pour l'endpoint `POST /auth/reset-password`. Valide le
 *   token et écrit `User.password` directement (le hash est déjà calculé par
 *   l'app via son `PasswordService` — ce package ne fait pas de hashing).
 *   Ne touche PAS `tokenVersion` ni les refresh tokens : c'est à l'app
 *   d'invalider les sessions après coup (même geste qu'au logout), car
 *   `RefreshTokenService` est local à chaque app.
 */
@Injectable()
export class PasswordResetService {
  constructor(
    @Inject(PASSWORD_RESET_PRISMA_CLIENT)
    private readonly prisma: PrismaClient,
    private readonly outbox: OutboxService,
    private readonly tokens: PasswordResetTokenService,
    private readonly codes: PasswordResetCodeService,
  ) {}

  /**
   * Envoie un lien de réinitialisation (256 bits, 1 h), sauf si un lien encore
   * valide est déjà en circulation : il n'est alors ni annulé ni remplacé
   * (`none`). Sinon, qui redemanderait sans cesse annulerait le lien du
   * titulaire à chaque fois. Sert au « mot de passe oublié » du web et au repli
   * quand le quota de codes est atteint (`reason: 'code-quota'`). L'app doit
   * avoir vérifié que le compte existe (anti-énumération : ne pas appeler
   * cette méthode pour un email inconnu, répondre silencieusement).
   */
  async requestReset(
    args: {
      userId: string;
      email: string;
      firstName: string;
      reason?: 'code-quota';
    },
    tx?: PrismaLikeClient,
  ): Promise<LinkDelivery> {
    const issue = async (client: PrismaLikeClient): Promise<LinkDelivery> => {
      if (await this.tokens.hasUsableToken(args.userId, client)) return 'none';
      const { token, tokenHash } = this.tokens.generateToken();
      const expiresAt = await this.tokens.create(
        args.userId,
        tokenHash,
        client,
      );
      const payload: UserPasswordResetPayload = {
        userId: args.userId,
        email: args.email,
        firstName: args.firstName,
        token,
        expiresAt: expiresAt.toISOString(),
        ...(args.reason && { reason: args.reason }),
      };
      await this.outbox.enqueue(
        OutboxEventType.USER_PASSWORD_RESET,
        payload,
        client,
      );
      return 'link';
    };
    return tx ? issue(tx) : this.prisma.$transaction(issue);
  }

  /**
   * Consomme un token et écrit le nouveau mot de passe (déjà hashé par
   * l'appelant). Invalide aussi tous les autres tokens de reset encore vivants
   * pour ce user. Retourne le `userId` pour que l'app puisse enchaîner
   * l'invalidation des sessions (`incrementTokenVersion` + révocation des
   * refresh tokens).
   *
   * Throw `InvalidPasswordResetTokenException` si token inconnu, expiré, ou
   * déjà utilisé, y compris par une requête simultanée. Un token
   * consommé ne redevient jamais valable.
   */
  async resetPassword(args: {
    token: string;
    newPasswordHash: string;
  }): Promise<{ userId: string; activatedAdmin: boolean }> {
    const tokenHash = this.tokens.hash(args.token);
    const stored = await this.tokens.findByHash(tokenHash);
    if (!stored) throw new InvalidPasswordResetTokenException();
    if (stored.usedAt) throw new InvalidPasswordResetTokenException();
    if (stored.expiresAt < new Date())
      throw new InvalidPasswordResetTokenException();

    const activatedAdmin = await this.prisma.$transaction(async (tx) => {
      if (!(await this.tokens.markUsed(stored.id, tx))) {
        throw new InvalidPasswordResetTokenException();
      }
      await this.writeNewPassword(stored.userId, args.newPasswordHash, tx);
      await this.tokens.invalidateAllForUser(stored.userId, tx);
      await this.codes.invalidateAllForUser(stored.userId, tx);
      return this.markEmailVerified(stored.userId, tx);
    });

    return { userId: stored.userId, activatedAdmin };
  }

  /**
   * Invalide le code précédent, en émet un nouveau et enqueue le mail. Mêmes
   * prérequis que `requestReset`. Quand le quota journalier de codes du compte
   * est atteint, envoie un lien à la place (`requestReset`, `code-quota`) :
   * un lien ne se devine pas, épuiser les codes ne bloque donc pas le titulaire.
   */
  async requestCode(args: {
    userId: string;
    email: string;
    firstName: string;
  }): Promise<ResetCodeDelivery> {
    if (await this.codes.isDailyQuotaReached(args.userId)) {
      return this.requestReset({ ...args, reason: 'code-quota' });
    }

    await this.prisma.$transaction(async (tx) => {
      const { code, expiresAt } = await this.codes.issue(args.userId, tx);
      const payload: UserPasswordResetCodePayload = {
        userId: args.userId,
        email: args.email,
        firstName: args.firstName,
        code,
        expiresAt: expiresAt.toISOString(),
      };
      await this.outbox.enqueue(
        OutboxEventType.USER_PASSWORD_RESET_CODE,
        payload,
        tx,
      );
    });
    return 'code';
  }

  /**
   * Consomme un code et écrit le nouveau mot de passe (déjà hashé). Lève
   * `InvalidPasswordResetCodeException` si aucun code actif, expiré, épuisé ou
   * faux ; chaque essai est décompté avant la comparaison.
   */
  async resetPasswordWithCode(args: {
    userId: string;
    code: string;
    newPasswordHash: string;
  }): Promise<{ userId: string; activatedAdmin: boolean }> {
    const active = await this.assertCode(args.userId, args.code);

    const activatedAdmin = await this.prisma.$transaction(async (tx) => {
      await this.consumeCode(active.id, tx);
      await this.writeNewPassword(args.userId, args.newPasswordHash, tx);
      await this.codes.invalidateAllForUser(args.userId, tx);
      await this.tokens.invalidateAllForUser(args.userId, tx);
      return this.markEmailVerified(args.userId, tx);
    });

    return { userId: args.userId, activatedAdmin };
  }

  /**
   * Émet le code d'activation d'un admin et enqueue l'invitation, dans la
   * transaction de l'appelant s'il en fournit une. Renvoie `false` sans rien
   * envoyer quand le quota journalier de codes du compte est atteint.
   */
  async sendInvitationCode(
    args: { userId: string; email: string; firstName: string },
    tx?: PrismaLikeClient,
  ): Promise<boolean> {
    if (await this.codes.isDailyQuotaReached(args.userId)) return false;

    const issue = async (client: PrismaLikeClient): Promise<void> => {
      const { code, expiresAt } = await this.codes.issue(args.userId, client);
      const payload: UserAdminInvitationPayload = {
        ...args,
        code,
        expiresAt: expiresAt.toISOString(),
      };
      await this.outbox.enqueue(
        OutboxEventType.USER_ADMIN_INVITATION,
        payload,
        client,
      );
    };
    await (tx ? issue(tx) : this.prisma.$transaction(issue));
    return true;
  }

  /**
   * Échange un code valide contre un jeton de reset à usage unique, à présenter
   * à `resetPassword` pour définir le mot de passe.
   */
  async exchangeCodeForToken(args: {
    userId: string;
    code: string;
  }): Promise<{ token: string }> {
    const active = await this.assertCode(args.userId, args.code);
    const { token, tokenHash } = this.tokens.generateToken();

    await this.prisma.$transaction(async (tx) => {
      await this.consumeCode(active.id, tx);
      await this.codes.invalidateAllForUser(args.userId, tx);
      await this.tokens.invalidateAllForUser(args.userId, tx);
      await this.tokens.create(args.userId, tokenHash, tx);
    });

    return { token };
  }

  /**
   * Remplace le mot de passe (déjà hashé) d'un utilisateur connecté, qui a
   * confirmé l'actuel, et annule les liens et codes en circulation : ils
   * permettraient de le changer de nouveau.
   */
  async replacePassword(userId: string, passwordHash: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { password: passwordHash },
      });
      await this.codes.invalidateAllForUser(userId, tx);
      await this.tokens.invalidateAllForUser(userId, tx);
    });
  }

  /**
   * Un reset réussi prouve l'accès à la boîte mail : l'email est marqué vérifié.
   * Renvoie `true` si cela active un compte admin en attente.
   */
  private async markEmailVerified(
    userId: string,
    tx: PrismaLikeClient,
  ): Promise<boolean> {
    const data = { emailVerifiedAt: new Date() };
    const admin = await tx.user.updateMany({
      where: { id: userId, role: 'ADMIN', emailVerifiedAt: null },
      data,
    });
    await tx.user.updateMany({
      where: { id: userId, emailVerifiedAt: null },
      data,
    });
    return admin.count === 1;
  }

  /**
   * Écrit le nouveau mot de passe et lève le blocage anti-essais : le reset
   * prouve l'accès à la boîte mail, comme un code de récupération de
   * connexion. Le compteur d'échecs repart à zéro, sinon la prochaine
   * connexion rebasculerait aussitôt en récupération.
   */
  private async writeNewPassword(
    userId: string,
    passwordHash: string,
    tx: PrismaLikeClient,
  ): Promise<void> {
    await tx.user.update({
      where: { id: userId },
      data: { password: passwordHash, isBlocked: false },
    });
    await tx.loginAttempt.updateMany({
      where: { userId },
      data: { failedAttempts: 0 },
    });
  }

  /** Consomme le code ; une requête simultanée l'a déjà fait : même erreur qu'un code faux. */
  private async consumeCode(id: string, tx: PrismaLikeClient): Promise<void> {
    if (!(await this.codes.markUsed(id, tx))) {
      throw new InvalidPasswordResetCodeException();
    }
  }

  private async assertCode(userId: string, code: string) {
    const active = await this.codes.match(userId, code);
    if (!active) throw new InvalidPasswordResetCodeException();
    return active;
  }
}

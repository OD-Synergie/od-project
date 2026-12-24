import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient, Prisma } from '@od-project/db-schema';
import { OutboxService } from '@od-project/nest-outbox';
import {
  EMAIL_VERIFICATION_PRISMA_CLIENT,
  OutboxEventType,
  UserEmailVerificationCodePayload,
} from '../email-verification.types';
import { EmailNotVerifiedException } from '../exceptions/email-not-verified.exception';
import { InvalidVerificationCodeException } from '../exceptions/invalid-verification-code.exception';
import { EmailVerificationCodeService } from './email-verification-code.service';

/**
 * Service épais qui orchestre la vérification d'email PAR CODE (web et mobile).
 *
 * - `issueCode` : dans la transaction du signup (code + enqueue mail)
 * - `verifyCode` : `POST /auth/verify-email-code` (3 essais max, 5 min)
 * - `resendCode` : `POST /auth/resend-verification` (invalide + nouveau code)
 * - `assertVerified` : bloque le login d'un compte non vérifié
 *
 * Le lookup user (anti-énumération) et le rate-limit restent côté app.
 */
@Injectable()
export class EmailVerificationService {
  constructor(
    @Inject(EMAIL_VERIFICATION_PRISMA_CLIENT)
    private readonly prisma: PrismaClient,
    private readonly outbox: OutboxService,
    private readonly codes: EmailVerificationCodeService,
  ) {}

  /**
   * Génère un code à 6 chiffres, le persiste (hash) et enqueue le mail outbox. Atomique avec la création du user (même transaction).
   */
  async issueCode(args: {
    userId: string;
    email: string;
    firstName: string;
    tx: Prisma.TransactionClient;
  }): Promise<void> {
    await this.createAndEnqueueCode(args, args.tx);
  }

  /**
   * Redemande un code : invalide les anciens codes encore vivants, en génère un
   * nouveau et enqueue le mail. L'app a déjà vérifié que l'envoi
   * est légitime (compte non vérifié, rate-limit) — anti-énumération côté app.
   * Au-delà de `MAX_CODES_PER_DAY` codes sur 24 h, n'émet rien et renvoie
   * `false`, sans erreur : l'app répond à l'identique.
   */
  async resendCode(args: {
    userId: string;
    email: string;
    firstName: string;
  }): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      if (await this.codes.isDailyQuotaReached(args.userId, tx)) return false;
      await this.createAndEnqueueCode(args, tx);
      return true;
    });
  }

  private async createAndEnqueueCode(
    args: { userId: string; email: string; firstName: string },
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const { code, expiresAt } = await this.codes.issue(args.userId, tx);
    const payload: UserEmailVerificationCodePayload = {
      userId: args.userId,
      email: args.email,
      firstName: args.firstName,
      code,
      expiresAt: expiresAt.toISOString(),
    };
    await this.outbox.enqueue(
      OutboxEventType.USER_EMAIL_VERIFICATION_CODE,
      payload,
      tx,
    );
  }

  /**
   * Consomme un code : marque le compte vérifié et le code utilisé, atomiquement.
   * Lève `InvalidVerificationCodeException` si aucun code actif, expiré, épuisé
   * (3 essais) ou faux. Chaque essai est décompté sur CE code avant la comparaison.
   * Un code déjà consommé par une requête simultanée lève la même exception.
   */
  async verifyCode(args: {
    userId: string;
    code: string;
  }): Promise<{ userId: string }> {
    const active = await this.codes.match(args.userId, args.code);
    if (!active) throw new InvalidVerificationCodeException();

    await this.prisma.$transaction(async (tx) => {
      if (!(await this.codes.markUsed(active.id, tx))) {
        throw new InvalidVerificationCodeException();
      }
      await tx.user.update({
        where: { id: args.userId },
        data: { emailVerifiedAt: new Date() },
      });
    });
    return { userId: args.userId };
  }

  /**
   * Throw `EmailNotVerifiedException` si le user n'a pas `emailVerifiedAt`.
   * À appeler dans `AuthService.login` avant la vérification du password
   * (un compte non-activé n'est pas un mauvais password — pas d'incrément
   * de failedAttempts).
   */
  async assertVerified(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { emailVerifiedAt: true },
    });
    if (!user?.emailVerifiedAt) throw new EmailNotVerifiedException();
  }
}

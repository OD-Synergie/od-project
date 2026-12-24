import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@od-project/db-schema';
import { OutboxService } from '@od-project/nest-outbox';
import {
  LOGIN_RECOVERY_PRISMA_CLIENT,
  PrismaLikeClient,
  OutboxEventType,
  UserLoginRecoveryCodePayload,
} from '../login-recovery.types';
import { InvalidLoginRecoveryCodeException } from '../exceptions/invalid-login-recovery-code.exception';
import { LoginRecoveryCodeService } from './login-recovery-code.service';

/**
 * Service épais qui orchestre le flow de récupération de connexion par code
 * email pour les apps.
 *
 * Conçu pour être consommé par l'`AuthService` de chaque app :
 * - `issueCode` : émission d'un nouveau code (bascule au seuil d'échecs, ou
 *   renvoi explicite via `POST /auth/resend-login-code`). Accepte une
 *   transaction optionnelle pour rester atomique avec l'écriture
 *   `User.isBlocked = true` faite par l'app au moment de la bascule
 *   (même contrat que `EmailVerificationService.issueCode`).
 * - `verifyCode` : pour l'endpoint `POST /auth/login-with-code`. Valide le
 *   code et débloque le compte (`isBlocked = false`) atomiquement avec la
 *   consommation du code. Ne touche PAS `tokenVersion`/`failedAttempts` côté
 *   `LoginAttempt` ni les tokens d'auth : c'est à l'app d'émettre les tokens
 *   et de remettre `LoginAttempt.failedAttempts` à zéro, comme pour un login
 *   classique réussi.
 */
@Injectable()
export class LoginRecoveryService {
  constructor(
    @Inject(LOGIN_RECOVERY_PRISMA_CLIENT)
    private readonly prisma: PrismaClient,
    private readonly outbox: OutboxService,
    private readonly codes: LoginRecoveryCodeService,
  ) {}

  /**
   * Invalide les anciens codes encore vivants + génère un nouveau + enqueue
   * le mail. L'app est responsable d'avoir vérifié au préalable que le user
   * existe et qu'une émission est légitime (seuil atteint, ou renvoi demandé
   * sur un compte déjà en recovery). Le seul contrôle fait ici est le plafond
   * de `MAX_CODES_PER_DAY` codes par compte sur 24 h : au-delà, rien n'est
   * émis et la méthode renvoie `false`, sans erreur (l'app répond à
   * l'identique, pour ne pas révéler l'état du compte).
   */
  async issueCode(
    args: { userId: string; email: string; firstName: string },
    tx?: PrismaLikeClient,
  ): Promise<boolean> {
    const run = async (client: PrismaLikeClient): Promise<boolean> => {
      if (await this.codes.isDailyQuotaReached(args.userId, client)) {
        return false;
      }
      const { code, expiresAt } = await this.codes.issue(args.userId, client);
      const payload: UserLoginRecoveryCodePayload = {
        userId: args.userId,
        email: args.email,
        firstName: args.firstName,
        otp: code,
        expiresAt: expiresAt.toISOString(),
      };
      await this.outbox.enqueue(
        OutboxEventType.USER_LOGIN_RECOVERY_CODE,
        payload,
        client,
      );
      return true;
    };

    return tx ? run(tx) : this.prisma.$transaction((t) => run(t));
  }

  /**
   * Vérifie le code fourni pour ce user. Throw
   * `InvalidLoginRecoveryCodeException` si aucun code actif, code expiré,
   * code épuisé (3 essais), ou code incorrect. Chaque essai est décompté dans
   * `failedAttempts` avant la comparaison.
   *
   * Succès : marque le code utilisé et débloque le compte
   * (`User.isBlocked = false`) dans la même transaction. Si une requête
   * simultanée a consommé le code entre-temps, lève la même exception
   * qu'un code invalide : un code ne connecte qu'une seule fois.
   */
  async verifyCode(args: {
    userId: string;
    otp: string;
  }): Promise<{ userId: string }> {
    const active = await this.codes.match(args.userId, args.otp);
    if (!active) throw new InvalidLoginRecoveryCodeException();

    await this.prisma.$transaction(async (tx) => {
      if (!(await this.codes.markUsed(active.id, tx))) {
        throw new InvalidLoginRecoveryCodeException();
      }
      await tx.user.update({
        where: { id: args.userId },
        data: { isBlocked: false },
      });
    });

    return { userId: args.userId };
  }
}

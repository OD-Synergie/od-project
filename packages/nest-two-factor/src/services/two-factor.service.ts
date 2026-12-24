import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@od-project/db-schema';
import { OutboxService } from '@od-project/nest-outbox';
import {
  TWO_FACTOR_PRISMA_CLIENT,
  OutboxEventType,
  PrismaLikeClient,
  CodeDelivery,
  TwoFactorMethod,
  TwoFactorRecipient,
  TwoFactorSubject,
  TwoFactorVerification,
  UserTwoFactorCodePayload,
} from '../two-factor.types';
import { InvalidTwoFactorCodeException } from '../exceptions/invalid-two-factor-code.exception';
import { TwoFactorCodeService } from './two-factor-code.service';
import { TotpService } from './totp.service';

/**
 * Second facteur de connexion : orchestration consommée par l'`AuthService`
 * de chaque app.
 *
 * - `isRequired` : un ADMIN y est toujours soumis, un USER s'il l'a activé.
 * - `methodFor` : TOTP pour un ADMIN qui a confirmé une application
 *   d'authentification, EMAIL sinon.
 * - `issueCode` (EMAIL) : invalide les codes précédents, en émet un et
 *   enqueue le mail. L'app ne l'appelle qu'après un mot de passe correct.
 * - `verify` : vérifie le code selon la méthode du compte. N'ouvre pas de
 *   session : c'est le rôle de l'app.
 */
@Injectable()
export class TwoFactorService {
  constructor(
    @Inject(TWO_FACTOR_PRISMA_CLIENT)
    private readonly prisma: PrismaClient,
    private readonly outbox: OutboxService,
    private readonly codes: TwoFactorCodeService,
    private readonly totp: TotpService,
  ) {}

  isRequired(subject: TwoFactorSubject): boolean {
    return subject.role === 'ADMIN' || subject.twoFactorEnabled;
  }

  /** Vrai pour un compte qui ne peut pas désactiver son second facteur. */
  isMandatory(subject: Pick<TwoFactorSubject, 'role'>): boolean {
    return subject.role === 'ADMIN';
  }

  /**
   * Vrai pour un ADMIN qui n'a pas encore activé d'application
   * d'authentification : obligatoire pour lui, il doit le faire avant toute
   * action d'administration.
   */
  requiresTotpEnrollment(
    subject: Pick<TwoFactorSubject, 'role' | 'twoFactorMethod'>,
  ): boolean {
    return subject.role === 'ADMIN' && subject.twoFactorMethod !== 'TOTP';
  }

  /** Méthode appliquée à la connexion : le TOTP n'existe que pour un ADMIN. */
  methodFor(
    subject: Pick<TwoFactorSubject, 'role' | 'twoFactorMethod'>,
  ): TwoFactorMethod {
    return subject.role === 'ADMIN' && subject.twoFactorMethod === 'TOTP'
      ? 'TOTP'
      : 'EMAIL';
  }

  /**
   * Vérifie le code saisi à la connexion selon la méthode du compte : code
   * reçu par mail, ou code TOTP.
   */
  async verify(
    subject: { id: string } & Pick<
      TwoFactorSubject,
      'role' | 'twoFactorMethod'
    >,
    otp: string,
  ): Promise<TwoFactorVerification> {
    if (this.methodFor(subject) === 'TOTP') {
      return this.totp.verify(subject.id, otp);
    }
    try {
      await this.verifyCode({ userId: subject.id, otp });
      return { status: 'valid', via: 'email' };
    } catch (error) {
      if (error instanceof InvalidTwoFactorCodeException) {
        return { status: 'invalid' };
      }
      throw error;
    }
  }

  /**
   * Compte débloqué (code de récupération, mot de passe réinitialisé,
   * administrateur) : les échecs TOTP repartent de zéro, sinon le compte
   * serait de nouveau bloqué au premier code.
   */
  async onAccountUnblocked(
    userId: string,
    tx?: PrismaLikeClient,
  ): Promise<void> {
    await this.totp.resetFailures(userId, tx);
  }

  /**
   * Code du login (méthode EMAIL). Si un code envoyé plus tôt est encore
   * utilisable, rien de nouveau ne part : des logins répétés (y compris avec un
   * mot de passe volé) n'annulent pas le code que le titulaire est en train de
   * saisir et n'entament pas le plafond quotidien. Sinon, comme `issueCode`.
   */
  async issueLoginCode(recipient: TwoFactorRecipient): Promise<CodeDelivery> {
    return this.prisma.$transaction(async (client) => {
      if (await this.codes.hasUsableCode(recipient.userId, client)) {
        return 'already-sent';
      }
      return (await this.issueCode(recipient, client))
        ? 'sent'
        : 'quota-reached';
    });
  }

  /**
   * Émet un code et enqueue le mail (renvoi demandé par l'utilisateur, ou
   * login sans code en cours). Invalide les codes précédents. Au-delà de
   * `MAX_CODES_PER_DAY` codes sur 24 h, n'émet rien et renvoie `false`, sans
   * erreur.
   */
  async issueCode(
    recipient: TwoFactorRecipient,
    tx?: PrismaLikeClient,
  ): Promise<boolean> {
    const run = async (client: PrismaLikeClient): Promise<boolean> => {
      if (await this.codes.isDailyQuotaReached(recipient.userId, client)) {
        return false;
      }
      const { code, expiresAt } = await this.codes.issue(
        recipient.userId,
        client,
      );
      const payload: UserTwoFactorCodePayload = {
        ...recipient,
        otp: code,
        expiresAt: expiresAt.toISOString(),
      };
      await this.outbox.enqueue(
        OutboxEventType.USER_TWO_FACTOR_CODE,
        payload,
        client,
      );
      return true;
    };

    return tx ? run(tx) : this.prisma.$transaction((t) => run(t));
  }

  /**
   * Vérifie et consomme le code du compte. Lève
   * `InvalidTwoFactorCodeException` si aucun code actif, code expiré, épuisé
   * ou incorrect, ou déjà consommé par une requête simultanée.
   */
  async verifyCode(args: { userId: string; otp: string }): Promise<void> {
    const active = await this.codes.match(args.userId, args.otp);
    if (!active || !(await this.codes.markUsed(active.id))) {
      throw new InvalidTwoFactorCodeException();
    }
  }
}

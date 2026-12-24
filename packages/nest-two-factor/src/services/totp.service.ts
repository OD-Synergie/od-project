import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@od-project/db-schema';
import { createEncryption, type Encryption } from '@od-project/encryption';
import {
  TWO_FACTOR_OPTIONS,
  TWO_FACTOR_PRISMA_CLIENT,
  PrismaLikeClient,
  TwoFactorOptions,
} from '../two-factor.types';
import { findMatchingStep, generateTotpSecret, otpauthUri } from '../totp/totp';
import { removeTotp } from '../totp/remove-totp';
import {
  InvalidTotpCodeException,
  TotpAdminOnlyException,
  TotpAlreadyEnabledException,
  TotpNotEnabledException,
} from '../exceptions/totp.exceptions';

/** Résultat d'une vérification de code TOTP. */
export type TotpVerification =
  | { status: 'valid'; via: 'totp' }
  | { status: 'invalid' }
  | { status: 'locked' };

/** Secret à afficher en QR code (rendu une seule fois). */
export interface TotpEnrollment {
  secret: string;
  otpauthUri: string;
}

interface Credential {
  userId: string;
  secret: string;
  pendingSecret: string | null;
  confirmedAt: Date | null;
  lastUsedStep: number | null;
}

const CREDENTIAL_SELECT = {
  userId: true,
  secret: true,
  pendingSecret: true,
  confirmedAt: true,
  lastUsedStep: true,
} as const;

/** Erreur Prisma « enregistrement introuvable » (update conditionnel sans cible). */
function isRecordNotFound(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2025';
}

/** Erreur Prisma « contrainte d'unicité » (ligne déjà présente). */
function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2002';
}

/**
 * Application d'authentification (TOTP), obligatoire pour les administrateurs.
 *
 * - Activation en deux temps : `startEnrollment` crée le secret (chiffré en
 *   base) et rend l'URI du QR code ; `confirmEnrollment` exige un premier
 *   code correct et passe le compte en méthode TOTP.
 * - Remplacement (changement de téléphone) : `startReplacement` exige un code
 *   de l'application actuelle et prépare un nouveau secret ;
 *   `confirmReplacement` exige un code de la nouvelle et l'installe.
 * - Pas de code de secours ni de retour au mail : un téléphone perdu se règle
 *   par une réinitialisation (`remove`) faite par un super administrateur.
 * - Anti-rejeu : le dernier pas accepté est enregistré par écriture
 *   conditionnelle, un même code ne passe jamais deux fois.
 * - Échecs : décomptés AVANT la comparaison par une écriture conditionnelle
 *   atomique, plafonnés à `MAX_FAILED_ATTEMPTS` consécutifs ; au plafond,
 *   `locked` (l'app fait passer le compte en récupération de connexion).
 */
@Injectable()
export class TotpService {
  static readonly MAX_FAILED_ATTEMPTS = 5;
  private readonly cipher: Encryption;

  constructor(
    @Inject(TWO_FACTOR_PRISMA_CLIENT)
    private readonly prisma: PrismaClient,
    @Inject(TWO_FACTOR_OPTIONS)
    private readonly options: TwoFactorOptions,
  ) {
    this.cipher = createEncryption(options.encryption);
  }

  /**
   * Crée un secret pour un administrateur qui n'a pas encore d'application.
   * Une activation commencée et non confirmée est remplacée ; une activation
   * confirmée ne l'est jamais (écriture conditionnelle, puis création qui
   * échoue sur l'unicité si une requête simultanée a confirmé entre-temps).
   */
  async startEnrollment(subject: {
    id: string;
    role: string;
    email: string;
  }): Promise<TotpEnrollment> {
    if (subject.role !== 'ADMIN') throw new TotpAdminOnlyException();

    const secret = generateTotpSecret();
    const sealed = this.cipher.encrypt(secret);
    const { count } = await this.prisma.totpCredential.updateMany({
      where: { userId: subject.id, confirmedAt: null },
      data: {
        secret: sealed,
        pendingSecret: null,
        lastUsedStep: null,
        failedAttempts: 0,
      },
    });
    if (count === 0) await this.createCredential(subject.id, sealed);
    return this.enrollmentFor(secret, subject.email);
  }

  /**
   * Termine l'activation avec un premier code correct : le compte passe en
   * méthode TOTP. Au plafond d'échecs, l'activation en cours est abandonnée.
   */
  async confirmEnrollment(userId: string, otp: string): Promise<void> {
    const credential = await this.findCredential(userId, false);
    const check = await this.check(credential, otp, this.acceptCurrent);
    if (check.status === 'locked') {
      await this.prisma.totpCredential.deleteMany({
        where: { userId, confirmedAt: null },
      });
    }
    if (check.status !== 'valid') throw new InvalidTotpCodeException();

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.totpCredential.updateMany({
        where: { userId, confirmedAt: null },
        data: { confirmedAt: new Date() },
      });
      // Confirmée entre-temps par une requête simultanée.
      if (count !== 1) throw new InvalidTotpCodeException();
      await tx.user.update({
        where: { id: userId },
        data: { twoFactorMethod: 'TOTP' },
      });
    });
  }

  /**
   * Début du remplacement de l'application (changement de téléphone) : un
   * code de l'application ACTUELLE est exigé, puis un nouveau secret est mis
   * en attente. L'ancienne application reste valable jusqu'à la confirmation.
   */
  async startReplacement(
    subject: { id: string; email: string },
    otp: string,
  ): Promise<TotpEnrollment> {
    const credential = await this.findCredential(subject.id, true);
    if (!credential) throw new TotpNotEnabledException();
    const check = await this.check(credential, otp, this.acceptCurrent);
    if (check.status !== 'valid') throw new InvalidTotpCodeException();

    const secret = generateTotpSecret();
    await this.prisma.totpCredential.updateMany({
      where: { userId: subject.id, confirmedAt: { not: null } },
      data: { pendingSecret: this.cipher.encrypt(secret) },
    });
    return this.enrollmentFor(secret, subject.email);
  }

  /**
   * Fin du remplacement : un code de la NOUVELLE application l'installe à la
   * place de l'ancienne. Au plafond d'échecs, le remplacement est abandonné.
   */
  async confirmReplacement(userId: string, otp: string): Promise<void> {
    const credential = await this.findPendingReplacement(userId);
    const check = await this.check(credential, otp, this.acceptPending);
    if (check.status === 'locked') {
      await this.prisma.totpCredential.updateMany({
        where: { userId },
        data: { pendingSecret: null },
      });
    }
    if (check.status !== 'valid') throw new InvalidTotpCodeException();
  }

  /** L'application confirmée, si un remplacement est en attente. */
  private async findPendingReplacement(userId: string): Promise<Credential> {
    const credential = await this.findCredential(userId, true);
    if (!credential?.pendingSecret) throw new InvalidTotpCodeException();
    return credential;
  }

  /** Code de connexion : code de l'application confirmée. */
  async verify(userId: string, otp: string): Promise<TotpVerification> {
    const credential = await this.findCredential(userId, true);
    return this.check(credential, otp, this.acceptCurrent);
  }

  /**
   * Retire le TOTP sans code (réinitialisation par un super administrateur).
   * `true` si une application confirmée a été retirée.
   */
  async remove(userId: string, tx?: PrismaLikeClient): Promise<boolean> {
    return tx
      ? removeTotp(tx, userId)
      : this.prisma.$transaction((t) => removeTotp(t, userId));
  }

  /** Remet le compteur d'échecs à zéro (compte débloqué). */
  async resetFailures(userId: string, tx?: PrismaLikeClient): Promise<void> {
    const client = tx ?? this.prisma;
    await client.totpCredential.updateMany({
      where: { userId },
      data: { failedAttempts: 0 },
    });
  }

  /** Vrai si le compte a une application d'authentification confirmée. */
  async isEnabled(userId: string): Promise<boolean> {
    return (await this.findCredential(userId, true)) !== null;
  }

  private async createCredential(userId: string, sealed: string) {
    try {
      await this.prisma.totpCredential.create({
        data: { userId, secret: sealed },
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new TotpAlreadyEnabledException();
      throw error;
    }
  }

  private enrollmentFor(secret: string, account: string): TotpEnrollment {
    return {
      secret,
      otpauthUri: otpauthUri({
        secret,
        issuer: this.options.totpIssuer,
        account,
      }),
    };
  }

  /** La ligne du compte si elle est dans l'état attendu (confirmée ou non). */
  private async findCredential(
    userId: string,
    confirmed: boolean,
  ): Promise<Credential | null> {
    const credential = await this.prisma.totpCredential.findUnique({
      where: { userId },
      select: CREDENTIAL_SELECT,
    });
    return credential && (credential.confirmedAt !== null) === confirmed
      ? credential
      : null;
  }

  /**
   * Décompte l'essai, puis compare le code avec `accept` : au secret actuel
   * (`acceptCurrent`), ou à celui en attente d'un remplacement (`acceptPending`).
   */
  private async check(
    credential: Credential | null,
    otp: string,
    accept: (credential: Credential, otp: string) => Promise<boolean>,
  ): Promise<TotpVerification> {
    if (!credential) return { status: 'invalid' };
    const attempt = await this.consumeAttempt(credential.userId);
    if (attempt === null) return { status: 'locked' };

    return (await accept(credential, otp))
      ? { status: 'valid', via: 'totp' }
      : this.failure(attempt);
  }

  /** Échec : `locked` si cet essai atteint le plafond. */
  private failure(attempt: number): TotpVerification {
    return attempt >= TotpService.MAX_FAILED_ATTEMPTS
      ? { status: 'locked' }
      : { status: 'invalid' };
  }

  /**
   * Incrémente le compteur d'échecs par une écriture conditionnelle qui rend
   * la nouvelle valeur (atomique : des requêtes simultanées ne dépassent pas
   * le plafond et lisent chacune leur propre numéro d'essai) ; `null` si le
   * plafond était déjà atteint.
   */
  private async consumeAttempt(userId: string): Promise<number | null> {
    try {
      const row = await this.prisma.totpCredential.update({
        where: {
          userId,
          failedAttempts: { lt: TotpService.MAX_FAILED_ATTEMPTS },
        },
        data: { failedAttempts: { increment: 1 } },
        select: { failedAttempts: true },
      });
      return row.failedAttempts;
    } catch (error) {
      if (isRecordNotFound(error)) return null;
      throw error;
    }
  }

  /** Code de l'application confirmée (ou de l'activation en cours). */
  private readonly acceptCurrent = async (
    credential: Credential,
    otp: string,
  ): Promise<boolean> => {
    const step = findMatchingStep({
      secret: this.cipher.decrypt(credential.secret),
      otp,
      nowMs: Date.now(),
      lastUsedStep: credential.lastUsedStep,
    });
    return step !== null && this.markStepUsed(credential.userId, step);
  };

  /**
   * Code de la nouvelle application : installe le secret en attente, par une
   * écriture conditionnelle sur la valeur lue (une requête simultanée ne
   * l'installe pas deux fois). Le dernier pas accepté de l'ANCIENNE
   * application ne compte pas : c'est un autre secret.
   */
  private readonly acceptPending = async (
    credential: Credential,
    otp: string,
  ): Promise<boolean> => {
    const pending = credential.pendingSecret as string;
    const step = findMatchingStep({
      secret: this.cipher.decrypt(pending),
      otp,
      nowMs: Date.now(),
      lastUsedStep: null,
    });
    if (step === null) return false;
    const { count } = await this.prisma.totpCredential.updateMany({
      where: { userId: credential.userId, pendingSecret: pending },
      data: {
        secret: pending,
        pendingSecret: null,
        lastUsedStep: step,
        failedAttempts: 0,
      },
    });
    return count === 1;
  };

  /**
   * Enregistre le pas accepté et remet les échecs à zéro, seulement s'il est
   * postérieur au dernier accepté : une requête simultanée avec le même code
   * échoue.
   */
  private async markStepUsed(userId: string, step: number): Promise<boolean> {
    const { count } = await this.prisma.totpCredential.updateMany({
      where: {
        userId,
        OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: step } }],
      },
      data: { lastUsedStep: step, failedAttempts: 0 },
    });
    return count === 1;
  }
}

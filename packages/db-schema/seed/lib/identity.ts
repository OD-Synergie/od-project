import * as argon2 from 'argon2';
import {
  createEncryption,
  encryptionOptionsFromEnv,
  normalizeForIndex,
} from '@od-project/encryption';
import { birthMonthOf } from '@od-project/shared';
import type { SeedAccount } from '../data';

/** Mêmes paramètres Argon2id que le backend (`Argon2PasswordService`). */
export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    timeCost: 3,
    memoryCost: 65536,
    parallelism: 4,
  });
}

export interface Identity {
  /** Blind index de l'email : clé de recherche du login, TOUJOURS calculé. */
  emailHash(email: string): string;
  /**
   * Date de naissance prête à insérer : complète (chiffrée si le flag est actif)
   * + mois en clair, TOUJOURS le 1er du mois (comme le backend, qui utilise la
   * même fonction `birthMonthOf`).
   */
  birthFields(account: SeedAccount): { birthdate: string; birthMonth: Date };
  /** Secret TOTP prêt à insérer (chiffré si le flag est actif, comme le back). */
  totpSecret(secret: string): string;
  /** Champs `User` prêts à être insérés (en clair, ou chiffrés si le flag est actif). */
  userFields(account: SeedAccount): {
    email: string;
    emailHash: string;
    firstName: string;
    lastName: string;
  };
}

/**
 * Les comptes de seed sont stockés EN CLAIR, sauf si `ENABLE_DATA_ENCRYPTION=true`
 * : le backend déchiffrerait alors des valeurs en clair et planterait. Dans ce
 * cas on chiffre comme lui, pour que les comptes restent utilisables.
 * Le blind index, lui, est toujours réel (le login cherche par `emailHash`).
 */
export function createIdentity(env: NodeJS.ProcessEnv = process.env): Identity {
  const enabled = env.ENABLE_DATA_ENCRYPTION === 'true';
  const stored = createEncryption(encryptionOptionsFromEnv(env, enabled));
  const indexer = createEncryption(encryptionOptionsFromEnv(env, true));

  return {
    emailHash: (email) => indexer.blindIndex(email),
    totpSecret: (secret) => stored.encrypt(secret),
    birthFields: (account) => {
      const [year, month] = birthMonthOf(account.birthdate)
        .split('-')
        .map(Number);
      return {
        birthdate: stored.encrypt(account.birthdate),
        birthMonth: new Date(Date.UTC(year, month - 1, 1)),
      };
    },
    userFields: (account) => ({
      email: stored.encrypt(normalizeForIndex(account.email)),
      emailHash: indexer.blindIndex(account.email),
      firstName: stored.encrypt(account.firstName),
      lastName: stored.encrypt(account.lastName),
    }),
  };
}

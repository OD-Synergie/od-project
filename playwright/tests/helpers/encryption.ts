import * as argon2 from 'argon2';
import { birthMonthOf } from '@od-project/shared';
import {
  createEncryption,
  encryptionOptionsFromEnv,
  normalizeForIndex,
} from '@od-project/encryption';

/**
 * Helpers crypto pour les tests Playwright. Reprend la logique du back via le
 * factory `@od-project/encryption` pour que les helpers DB puissent écrire des
 * users chiffrés (insert direct via Prisma) et lire les valeurs en clair.
 *
 * `ENABLE_DATA_ENCRYPTION=false` → factory en pass-through, mêmes helpers
 * utilisables en mode dev clair.
 */

export function isEncryptionEnabled(): boolean {
  return process.env.ENABLE_DATA_ENCRYPTION === 'true';
}

const encryption = createEncryption(
  encryptionOptionsFromEnv(process.env, isEncryptionEnabled()),
);

export const encrypt = (plaintext: string): string =>
  encryption.encrypt(plaintext);

/**
 * Valeurs `UserInfos` d'une date de naissance, comme le back : date complète
 * chiffrée (ou en clair si le chiffrement est désactivé) + mois en clair, le 1er.
 */
export function birthFields(birthdate: string): {
  birthdate: string;
  birthMonth: Date;
} {
  const [year, month] = birthMonthOf(birthdate).split('-').map(Number);
  return {
    birthdate: encryption.encrypt(birthdate),
    birthMonth: new Date(Date.UTC(year, month - 1, 1)),
  };
}

export const decrypt = (encrypted: string): string =>
  encryption.decrypt(encrypted);

// Le back calcule TOUJOURS un vrai blind index (indépendamment de
// ENABLE_DATA_ENCRYPTION) : instance dédiée `enabled: true`.
const indexer = createEncryption(encryptionOptionsFromEnv(process.env, true));

/** Blind index (HMAC) d'un email — clé de recherche/unicité en DB. */
export const emailHash = (email: string): string => indexer.blindIndex(email);

/** Valeur stockée dans `User.email` : GCM de l'email normalisé, ou clair. */
export const storedEmail = (email: string): string =>
  isEncryptionEnabled() ? encryption.encrypt(normalizeForIndex(email)) : email;

export const decryptEmail = (stored: string): string =>
  encryption.decrypt(stored);

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password);
}

/**
 * Décode le payload d'un event outbox : si le back l'a chiffré (enveloppe
 * `{ userId, __enc }`), le déchiffre ; sinon (chiffrement désactivé) le renvoie tel quel.
 */
export function decodeOutboxPayload<T>(stored: unknown): T {
  const enc = (stored as { __enc?: unknown } | null)?.__enc;
  if (typeof enc !== 'string') return stored as T;
  return JSON.parse(encryption.decrypt(enc)) as T;
}

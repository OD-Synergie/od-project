import * as path from 'path';
import * as dotenv from 'dotenv';

// Charge `e2e/.env` AU MOMENT du module init, AVANT que `createEncryption`
// ci-dessous ne lise process.env. Les imports ES6 sont hoisted : faire
// `dotenv.config()` depuis le caller (db.ts) ne fonctionne PAS car ce module-ci
// serait évalué avant que `process.env` soit peuplé → ENCRYPTION_KEY vide →
// mismatch silencieux avec le back qui chiffre avec la vraie clé.
dotenv.config({ path: path.join(__dirname, '..', '.env') });

import {
    createEncryption,
    encryptionOptionsFromEnv,
    normalizeForIndex,
} from '@od-project/encryption';
import { birthMonthOf } from '@od-project/shared';

/**
 * Helpers crypto pour les tests Detox.
 *
 * Reprend la logique du back via le factory `@od-project/encryption` pour que
 * les helpers DB puissent écrire des users chiffrés (insert direct via Prisma)
 * et lire les valeurs en clair.
 *
 * `ENABLE_DATA_ENCRYPTION=false` → factory en pass-through, mêmes helpers
 * utilisables en mode clair (dev) et chiffré (tests E2E par défaut).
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
 * Valeurs `UserInfos` d'une date de naissance, comme le back : date complete
 * chiffree (ou en clair si le chiffrement est desactive) + mois en clair, le 1er.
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
    isEncryptionEnabled()
        ? encryption.encrypt(normalizeForIndex(email))
        : email;

export const decryptEmail = (stored: string): string =>
    encryption.decrypt(stored);

/**
 * Décode le payload d'un event outbox : si le back l'a chiffré (enveloppe
 * `{ userId, __enc }`), le déchiffre ; sinon (chiffrement désactivé) le renvoie tel quel.
 */
export function decodeOutboxPayload<T>(stored: unknown): T {
    const enc = (stored as { __enc?: unknown } | null)?.__enc;
    if (typeof enc !== 'string') return stored as T;
    return JSON.parse(encryption.decrypt(enc)) as T;
}

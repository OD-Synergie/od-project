import {
  createEncryption,
  encryptionOptionsFromEnv,
  normalizeForIndex,
} from '@od-project/encryption';
import { User as PrismaUser } from '@od-project/db-schema';
import { birthMonthOf } from '@od-project/shared';
import { User } from '../entities/user';

/**
 * Feature Flag : ENABLE_DATA_ENCRYPTION
 * - 'true' : Active le chiffrement (production recommandée)
 * - 'false' ou absent : Désactive le chiffrement (dev local)
 *
 * Note: Utilisation de === 'true' car les variables d'env sont toujours des strings.
 * 'false' (string) serait truthy sans la comparaison explicite !
 *
 * Le service chiffre toujours dès qu'il est appelé : c'est cet adapter qui
 * décide via ENABLE_DATA_ENCRYPTION s'il route vers le chiffrement réel ou
 * bypasse. Le factory est donc instancié avec `enabled: true` : une clé
 * invalide arrête le démarrage dans tous les cas.
 */
const IS_ENCRYPTION_ENABLED = process.env.ENABLE_DATA_ENCRYPTION === 'true';

const encryption = createEncryption(
  encryptionOptionsFromEnv(process.env, true),
);

/**
 * Adapter pour chiffrer/déchiffrer les données utilisateur
 * Responsabilité : Transformation des données entre format clair et chiffré
 */
export class UserEncryptionAdapter {
  /**
   * Chiffre les données sensibles d'un utilisateur avant stockage
   * - Email, FirstName, LastName : AES-GCM (non déterministe, authentifié)
   * - emailHash : blind index HMAC (recherche + unicité), toujours calculé,
   *   même en mode clair, pour garder l'unicité insensible à la casse
   * - Gender : NON chiffré (dans userInfos). La date de naissance est traitée à part
   *   (`toEncryptedBirthdate`) : complète chiffrée + mois en clair.
   *
   * Si ENABLE_DATA_ENCRYPTION=false, retourne les données en clair
   */
  static toEncrypted(user: Pick<User, 'firstName' | 'lastName' | 'email'>): {
    firstName: string;
    lastName: string;
    email: string;
    emailHash: string;
  } {
    const emailHash = encryption.blindIndex(user.email);

    if (!IS_ENCRYPTION_ENABLED) {
      return {
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        emailHash,
      };
    }

    return {
      firstName: encryption.encrypt(user.firstName),
      lastName: encryption.encrypt(user.lastName),
      email: encryption.encrypt(normalizeForIndex(user.email)),
      emailHash,
    };
  }

  /**
   * Blind index d'un email pour la recherche (findByEmail) et l'unicité.
   * Identique quel que soit ENABLE_DATA_ENCRYPTION.
   */
  static emailHashForSearch(email: string): string {
    return encryption.blindIndex(email);
  }

  /**
   * UNIQUE point d'écriture de la date de naissance : renvoie à la fois la date
   * complète (chiffrée comme le nom, ou en clair si le chiffrement est désactivé)
   * ET le mois de naissance en clair (1er du mois, pour les statistiques SQL).
   * Dériver les deux ici garantit qu'elles ne divergent jamais.
   * Lève si la date est invalide (bug en amont : la saisie est validée avant).
   */
  static toEncryptedBirthdate(birthdate: string): {
    birthdate: string;
    birthMonth: Date;
  } {
    const [year, month] = birthMonthOf(birthdate).split('-').map(Number);
    return {
      birthdate: IS_ENCRYPTION_ENABLED
        ? encryption.encrypt(birthdate)
        : birthdate,
      birthMonth: new Date(Date.UTC(year, month - 1, 1)),
    };
  }

  /** Date de naissance complète en clair, depuis la valeur stockée. */
  static fromEncryptedBirthdate(stored: string): string {
    return IS_ENCRYPTION_ENABLED ? encryption.decrypt(stored) : stored;
  }

  /**
   * Déchiffre les données sensibles après lecture depuis la DB
   * Retourne un objet avec les données déchiffrées
   *
   * Si ENABLE_DATA_ENCRYPTION=false, retourne les données telles quelles
   */
  static fromEncrypted(
    user: Pick<PrismaUser, 'firstName' | 'lastName' | 'email'>,
  ): Pick<PrismaUser, 'firstName' | 'lastName' | 'email'> {
    if (!IS_ENCRYPTION_ENABLED) {
      return user;
    }

    return {
      firstName: encryption.decrypt(user.firstName),
      lastName: encryption.decrypt(user.lastName),
      email: encryption.decrypt(user.email),
    };
  }
}

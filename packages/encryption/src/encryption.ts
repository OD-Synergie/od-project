import * as crypto from 'node:crypto';

const ALGORITHM_GCM = 'aes-256-gcm';
const IV_LENGTH = 16;
/**
 * Longueur du tag d'authentification GCM, imposée au déchiffrement : sans elle,
 * Node accepterait un tag tronqué (jusqu'à 4 octets), qui rendrait une donnée
 * chiffrée bien plus facile à falsifier.
 */
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32;
const KEY_HEX_LENGTH = KEY_LENGTH * 2;

// Labels HKDF des blind index : NE PAS changer sans ré-indexer la DB (toutes les
// valeurs indexées deviendraient introuvables). Le suffixe `/v1` permet une
// rotation future explicite. Un label par usage = séparation de domaine : deux
// usages (ex. email / IP) ne produisent jamais le même index pour la même valeur.
const BLIND_INDEX_INFO = {
  email: 'od-project/email-blind-index/v1',
  ip: 'od-project/ip-blind-index/v1',
  device: 'od-project/device-blind-index/v1',
} as const;

export type BlindIndexPurpose = keyof typeof BLIND_INDEX_INFO;

/** Normalisation contractuelle des valeurs indexées : `lowercase + trim`. */
export function normalizeForIndex(text: string): string {
  return text.toLowerCase().trim();
}

/** Version de clé utilisée quand aucune n'est précisée. */
export const DEFAULT_KEY_VERSION = 1;

export interface EncryptionOptions {
  /** Clé de chiffrement courante, hex 64 chars (32 bytes). Ignorée si `enabled=false`. */
  key: string;
  /** Si `false`, toutes les fonctions sont pass-through (mode dev clair). */
  enabled: boolean;
  /** Version de la clé courante (préfixe `v<n>` du chiffré). Défaut : 1. */
  keyVersion?: number;
  /**
   * Anciennes clés (version → hex), conservées uniquement pour déchiffrer les
   * valeurs pas encore ré-chiffrées pendant une rotation. Jamais utilisées pour chiffrer.
   */
  previousKeys?: Record<number, string>;
  /**
   * Clé dédiée aux blind index (hex 64 chars), INDÉPENDANTE de la clé de
   * chiffrement : tourner `key` ne doit pas changer les index. Requise pour
   * appeler `blindIndex` quand `enabled=true`.
   */
  indexKey?: string;
}

export interface Encryption {
  /**
   * AES-256-GCM non déterministe — IV aléatoire, format
   * `v<version>:iv:authTag:ciphertext` (hex).
   */
  encrypt(plaintext: string): string;
  /** Déchiffre avec la clé de la version portée par le préfixe. */
  decrypt(encrypted: string): string;
  /** Version de clé portée par un chiffré (pour repérer ce qu'il reste à ré-chiffrer). */
  keyVersionOf(encrypted: string): number;
  /**
   * Blind index : HMAC-SHA256 (hex) de la valeur normalisée (`lowercase + trim`),
   * avec une clé dérivée par HKDF de `indexKey` et du `purpose` (séparation de
   * domaine). Déterministe (recherche + unicité) mais non réversible sans clé.
   * Ne chiffre rien : la valeur elle-même se stocke via `encrypt` (GCM).
   * Piège : avec `enabled=false` ce n'est qu'une normalisation (pas de hash) —
   * instancier avec `enabled: true` pour obtenir l'index réel du back.
   */
  blindIndex(text: string, purpose?: BlindIndexPurpose): string;
}

function toKeyBuffer(hex: string, name: string): Buffer {
  const key = Buffer.from(hex, 'hex');
  // Stryker disable next-line Regex: sans l'ancre `^`, une clé précédée d'un caractère non hexadécimal reste refusée (Buffer.from s'arrête dessus, la clé n'atteint pas 32 octets)
  if (key.length !== KEY_LENGTH || !/^[0-9a-fA-F]+$/.test(hex)) {
    throw new Error(
      `${name} must be ${KEY_HEX_LENGTH} hex characters (${KEY_LENGTH} bytes)`,
    );
  }
  return key;
}

/**
 * Refuse une clé hex manifestement faible (garde-fou grossier, pas une preuve
 * d'entropie : la vraie garantie est de la générer avec un CSPRNG, ex.
 * `openssl rand -hex 32`). Rejette : trop peu de chiffres hex distincts, ou une
 * clé qui n'est que la répétition d'un bloc plus court (`aaaa…`, `0123…`×n).
 */
export function assertStrongKey(hex: string, name: string): void {
  toKeyBuffer(hex, name);
  // Stryker disable next-line MethodExpression: toUpperCase donnerait les mêmes classes de caractères hexadécimaux
  const lower = hex.toLowerCase();
  if (new Set(lower).size < 10) {
    throw new Error(`${name} looks weak: too few distinct characters`);
  }
  for (const period of [1, 2, 4, 8, 16, 32]) {
    if (lower === lower.slice(0, period).repeat(KEY_HEX_LENGTH / period)) {
      throw new Error(`${name} looks weak: repeating pattern`);
    }
  }
}

const PREVIOUS_KEY_ENTRY = /^([1-9]\d*):([^:]+)$/;

/**
 * Parse `ENCRYPTION_PREVIOUS_KEYS` : liste `version:hex` séparée par des
 * virgules (ex. `1:ab…,2:cd…`). Chaîne vide/absente → aucune ancienne clé.
 */
export function parsePreviousKeys(
  raw: string | undefined,
): Record<number, string> {
  const keys: Record<number, string> = {};
  const entries = (raw ?? '').split(',').map((e) => e.trim());
  for (const entry of entries.filter(Boolean)) {
    const match = PREVIOUS_KEY_ENTRY.exec(entry);
    if (!match) {
      throw new Error(
        'ENCRYPTION_PREVIOUS_KEYS must be a comma-separated list of "version:hexkey"',
      );
    }
    keys[Number(match[1])] = match[2];
  }
  return keys;
}

function parseKeyVersion(raw: string | undefined): number {
  return raw ? Number(raw) : DEFAULT_KEY_VERSION;
}

/**
 * Construit les options depuis l'environnement (source unique pour le back, les
 * modules et les helpers E2E). `enabled` peut être forcé (ex. blind index
 * toujours réel).
 */
export function encryptionOptionsFromEnv(
  env: Record<string, string | undefined> = process.env,
  enabled: boolean = env.ENABLE_DATA_ENCRYPTION === 'true',
): EncryptionOptions {
  return {
    key: env.ENCRYPTION_KEY ?? '',
    enabled,
    keyVersion: parseKeyVersion(env.ENCRYPTION_KEY_VERSION),
    previousKeys: parsePreviousKeys(env.ENCRYPTION_PREVIOUS_KEYS),
    indexKey: env.BLIND_INDEX_KEY,
  };
}

function passThrough(options: EncryptionOptions): Encryption {
  return {
    encrypt: (t) => t,
    decrypt: (t) => t,
    keyVersionOf: () => options.keyVersion ?? DEFAULT_KEY_VERSION,
    blindIndex: (t) => normalizeForIndex(t),
  };
}

interface Keyring {
  currentVersion: number;
  key: Buffer;
  keys: Map<number, Buffer>;
}

function assertKeyVersion(version: number): void {
  if (!Number.isInteger(version) || version < 1) {
    throw new Error('ENCRYPTION_KEY_VERSION must be a positive integer');
  }
}

function loadPreviousKeys(
  previousKeys: Record<number, string>,
  currentVersion: number,
): Map<number, Buffer> {
  const keys = new Map<number, Buffer>();
  for (const [version, hex] of Object.entries(previousKeys)) {
    keys.set(Number(version), toKeyBuffer(hex, `previous key v${version}`));
  }
  if (keys.has(currentVersion)) {
    throw new Error(
      `ENCRYPTION_PREVIOUS_KEYS must not contain the current version (v${currentVersion})`,
    );
  }
  return keys;
}

function buildKeyring(options: EncryptionOptions): Keyring {
  const currentVersion = options.keyVersion ?? DEFAULT_KEY_VERSION;
  assertKeyVersion(currentVersion);
  const keys = loadPreviousKeys(options.previousKeys ?? {}, currentVersion);
  const key = toKeyBuffer(options.key, 'ENCRYPTION_KEY');
  keys.set(currentVersion, key);
  return { currentVersion, key, keys };
}

interface ParsedCiphertext {
  version: number;
  iv: Buffer;
  authTag: Buffer;
  ciphertext: string;
}

function parseCiphertext(encrypted: string): ParsedCiphertext {
  const parts = encrypted.split(':');
  const match = /^v(\d+)$/.exec(parts[0]);
  if (parts.length !== 4 || !match) {
    throw new Error(
      'Invalid encrypted format. Expected: v<version>:iv:authTag:encrypted',
    );
  }
  const authTag = Buffer.from(parts[2], 'hex');
  if (authTag.length !== AUTH_TAG_LENGTH) {
    throw new Error(
      `Invalid authentication tag: expected ${AUTH_TAG_LENGTH} bytes`,
    );
  }
  return {
    version: Number(match[1]),
    iv: Buffer.from(parts[1], 'hex'),
    authTag,
    ciphertext: parts[3],
  };
}

function buildBlindIndexer(
  indexKeyHex: string | undefined,
  encryptionKey: Buffer,
): Encryption['blindIndex'] {
  const indexKey = indexKeyHex
    ? toKeyBuffer(indexKeyHex, 'BLIND_INDEX_KEY')
    : undefined;
  if (indexKey?.equals(encryptionKey)) {
    throw new Error('BLIND_INDEX_KEY must differ from ENCRYPTION_KEY');
  }
  const derived = new Map<BlindIndexPurpose, Buffer>();

  const keyFor = (purpose: BlindIndexPurpose, root: Buffer): Buffer => {
    const cached = derived.get(purpose);
    // Stryker disable next-line ConditionalExpression: cache seulement, HKDF recalculerait la même clé
    if (cached) return cached;
    const fresh = Buffer.from(
      crypto.hkdfSync(
        'sha256',
        root,
        Buffer.alloc(0),
        BLIND_INDEX_INFO[purpose],
        KEY_LENGTH,
      ),
    );
    // Stryker disable next-line CallExpression: cache seulement, HKDF recalculerait la même clé
    derived.set(purpose, fresh);
    return fresh;
  };

  return (text, purpose = 'email') => {
    if (!indexKey) {
      throw new Error('BLIND_INDEX_KEY is required to compute a blind index');
    }
    return crypto
      .createHmac('sha256', keyFor(purpose, indexKey))
      .update(normalizeForIndex(text))
      .digest('hex');
  };
}

export function createEncryption(options: EncryptionOptions): Encryption {
  if (!options.enabled) return passThrough(options);

  const { currentVersion, key, keys } = buildKeyring(options);

  return {
    encrypt(plaintext) {
      const iv = crypto.randomBytes(IV_LENGTH);
      const cipher = crypto.createCipheriv(ALGORITHM_GCM, key, iv);
      const encrypted = Buffer.concat([
        cipher.update(plaintext),
        cipher.final(),
      ]).toString('hex');
      const authTag = cipher.getAuthTag();
      return `v${currentVersion}:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
    },

    decrypt(encrypted) {
      const { version, iv, authTag, ciphertext } = parseCiphertext(encrypted);
      const versionKey = keys.get(version);
      if (!versionKey) {
        throw new Error(`No encryption key available for version v${version}`);
      }
      // Stryker disable next-line ObjectLiteral: défense en profondeur, la longueur du tag est déjà refusée par parseCiphertext
      const decipher = crypto.createDecipheriv(ALGORITHM_GCM, versionKey, iv, {
        authTagLength: AUTH_TAG_LENGTH,
      });
      decipher.setAuthTag(authTag);
      return Buffer.concat([
        decipher.update(ciphertext, 'hex'),
        decipher.final(),
      ]).toString();
    },

    keyVersionOf: (encrypted) => parseCiphertext(encrypted).version,

    blindIndex: buildBlindIndexer(options.indexKey, key),
  };
}

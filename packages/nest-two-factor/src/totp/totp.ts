import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * TOTP (RFC 6238) sur HOTP (RFC 4226), avec `node:crypto` seul : HMAC-SHA1,
 * 6 chiffres, pas de 30 secondes. Ce sont les réglages que toutes les
 * applications d'authentification comprennent (Google Authenticator, Aegis,
 * 1Password…) ; ne pas les changer sans réenrôler tous les comptes.
 */
export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** 160 bits, la taille recommandée par la RFC 4226 pour HMAC-SHA1. */
export const TOTP_SECRET_BYTES = 20;
/**
 * Pas acceptés de part et d'autre du pas courant : ±30 s de décalage entre
 * l'horloge du téléphone et celle du serveur.
 */
export const TOTP_WINDOW = 1;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** Base32 (RFC 4648) sans padding, le format des secrets `otpauth://`. */
export function base32Encode(data: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    // Stryker disable next-line EqualityOperator: un groupe de 5 bits laissé pour plus tard sort au tour suivant ou en fin de boucle, dans le même ordre
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

/**
 * Décode du base32 : casse, espaces et padding `=` ignorés. Lève sur un
 * caractère hors alphabet.
 */
export function base32Decode(input: string): Buffer {
  const clean = input.replace(/[\s=]/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new Error('Invalid base32 character');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** Code HOTP (RFC 4226) pour un compteur donné. */
export function hotp(
  key: Buffer,
  counter: number,
  digits = TOTP_DIGITS,
): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', key).update(message).digest();
  // Troncature dynamique : 4 octets à partir du décalage donné par le
  // dernier quartet, bit de poids fort retiré.
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return (binary % 10 ** digits).toString().padStart(digits, '0');
}

/** Numéro du pas de 30 s contenant l'instant `nowMs`. */
export function timeStep(nowMs: number): number {
  return Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
}

/** Nouveau secret aléatoire, en base32. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(TOTP_SECRET_BYTES));
}

/**
 * URI à afficher en QR code (format `otpauth://` de Google Authenticator,
 * compris par toutes les applications). `issuer` et `account` sont les
 * libellés affichés dans l'application.
 */
export function otpauthUri(args: {
  secret: string;
  issuer: string;
  account: string;
}): string {
  const label = `${encodeURIComponent(args.issuer)}:${encodeURIComponent(args.account)}`;
  const params = new URLSearchParams({
    secret: args.secret,
    issuer: args.issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/**
 * Pas pour lequel `otp` est le bon code, dans la fenêtre ±`TOTP_WINDOW`
 * autour de `nowMs`, en ignorant les pas déjà utilisés (`<= lastUsedStep`) ;
 * `null` sinon. Comparaison en temps constant, et tous les pas de la fenêtre
 * sont calculés quel que soit le résultat.
 */
export function findMatchingStep(args: {
  secret: string;
  otp: string;
  nowMs: number;
  lastUsedStep: number | null;
}): number | null {
  if (!/^\d{6}$/.test(args.otp)) return null;
  const key = base32Decode(args.secret);
  const candidate = Buffer.from(args.otp);
  const matching = windowSteps(timeStep(args.nowMs)).filter((step) =>
    timingSafeEqual(Buffer.from(hotp(key, step)), candidate),
  );
  return matching.find((step) => isFresh(step, args.lastUsedStep)) ?? null;
}

/** Les pas de la fenêtre ±`TOTP_WINDOW` autour de `current`, dans l'ordre. */
function windowSteps(current: number): number[] {
  return Array.from(
    // Stryker disable next-line ArithmeticOperator: avec TOTP_WINDOW = 1, la mutation 2 / TOTP_WINDOW + 1 vaut aussi 3
    { length: 2 * TOTP_WINDOW + 1 },
    (_, index) => current - TOTP_WINDOW + index,
  );
}

/** Pas jamais accepté auparavant (anti-rejeu). */
function isFresh(step: number, lastUsedStep: number | null): boolean {
  // Stryker disable next-line ConditionalExpression: step > null est vrai pour tout pas (positif)
  return lastUsedStep === null || step > lastUsedStep;
}

import { createHmac, randomBytes } from 'node:crypto';

/**
 * TOTP (RFC 6238 : HMAC-SHA1, 6 chiffres, pas de 30 s) pour le seed et
 * `pnpm dev:totp` : copie volontaire de l'algorithme de
 * `@od-project/nest-two-factor` (importer ce package tirerait NestJS dans
 * les outils de la base). Joue le rôle de l'application d'authentification.
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const TOTP_PERIOD_MS = 30_000;

export function base32Encode(data: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(input: string): Buffer {
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of input.replace(/[\s=]/g, '').toUpperCase()) {
    const index = ALPHABET.indexOf(char);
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

/** Secret aléatoire de 160 bits, en base32 (comme le back). */
export function randomTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** Numéro du pas de 30 s contenant l'instant `nowMs`. */
export function currentStep(nowMs = Date.now()): number {
  return Math.floor(nowMs / TOTP_PERIOD_MS);
}

/** Code à 6 chiffres du pas `step`. */
export function totpAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', base32Decode(secret))
    .update(counter)
    .digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return (binary % 1_000_000).toString().padStart(6, '0');
}

export interface DevTotpCode {
  code: string;
  /** Secondes pendant lesquelles le back accepte encore ce code. */
  validForSeconds: number;
  /** Vrai si le pas courant a déjà servi : le code est celui du pas suivant. */
  nextStep: boolean;
}

/**
 * Code que le back acceptera : il refuse un pas déjà utilisé (anti-rejeu) et
 * accepte le pas suivant (±30 s). Pas courant s'il est neuf, sinon le
 * suivant ; `null` si le suivant a lui aussi servi (attendre 30 s).
 */
export function devTotpCode(
  secret: string,
  lastUsedStep: number | null,
  nowMs = Date.now(),
): DevTotpCode | null {
  const now = currentStep(nowMs);
  const step =
    lastUsedStep === null || lastUsedStep < now
      ? now
      : lastUsedStep === now
        ? now + 1
        : null;
  if (step === null) return null;
  // Un code reste accepté jusqu'à la fin du pas qui suit le sien (fenêtre ±1).
  const endMs = (step + 2) * TOTP_PERIOD_MS;
  return {
    code: totpAt(secret, step),
    validForSeconds: Math.floor((endMs - nowMs) / 1000),
    nextStep: step !== now,
  };
}

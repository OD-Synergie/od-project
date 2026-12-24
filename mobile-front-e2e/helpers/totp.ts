import { createHmac, randomBytes } from 'node:crypto';

/**
 * TOTP (RFC 6238 : HMAC-SHA1, 6 chiffres, pas de 30 s) côté tests, en
 * quelques lignes de `node:crypto` : copie volontaire de l'algorithme de
 * `@od-project/nest-two-factor` et du helper Playwright (workspaces
 * séparés ; importer le package tirerait NestJS). Il joue le rôle de
 * l'application d'authentification.
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PERIOD_MS = 30_000;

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
        value = (value << 5) | ALPHABET.indexOf(char);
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

export function currentStep(nowMs = Date.now()): number {
    return Math.floor(nowMs / PERIOD_MS);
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

/**
 * Code que le back acceptera encore : il refuse un pas déjà utilisé
 * (anti-rejeu) et accepte le pas suivant (±30 s). On prend donc le pas
 * courant s'il est neuf, sinon le suivant ; s'il est lui aussi utilisé, on
 * attend le pas d'après. Plusieurs connexions de suite marchent ainsi sans
 * attendre 30 s à chaque fois.
 */
export async function freshTotpCode(
    secret: string,
    lastUsedStep: number | null,
): Promise<string> {
    const now = currentStep();
    const wanted =
        lastUsedStep === null ? now : Math.max(now, lastUsedStep + 1);
    if (wanted > now + 1) {
        await new Promise((resolve) =>
            setTimeout(resolve, (now + 1) * PERIOD_MS - Date.now() + 200),
        );
        return freshTotpCode(secret, lastUsedStep);
    }
    return totpAt(secret, wanted);
}

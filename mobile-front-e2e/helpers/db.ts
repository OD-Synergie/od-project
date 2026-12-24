// Le chargement dotenv est fait dans `./encryption` AU MOMENT du module init.
// On l'importe en premier pour que process.env soit peuplé AVANT la création
// du PrismaClient ci-dessous (qui lit DATABASE_URL).
import {
    encrypt,
    decrypt,
    decryptEmail,
    emailHash,
    storedEmail,
    decodeOutboxPayload,
    birthFields,
} from './encryption';
import { PrismaClient } from '@od-project/db-schema';
import { PrismaPg } from '@prisma/adapter-pg';
import * as argon2 from 'argon2';
import { freshTotpCode, randomTotpSecret } from './totp';
import { assertLocalTestDatabase } from './safe-target';

/**
 * Helpers DB pour les tests E2E Detox
 * Accès direct à la DB via localhost:5432 (exposé par Docker en dev).
 *
 * Chiffrement : si `ENABLE_DATA_ENCRYPTION=true` dans `e2e/.env`, les insert
 * passent par `encrypt`/`storedEmail`/`emailHash` (pour rester compatibles avec
 * le back qui chiffre ses propres écritures), et les lectures déchiffrent.
 * Les helpers `encrypt*` / `decrypt*` sont pass-through quand le flag est off.
 */

let prisma: PrismaClient | null = null;

function getPrismaClient(): PrismaClient {
    if (!prisma) {
        const connectionString =
            process.env.DATABASE_URL ||
            'postgresql://user:password@localhost:5432/mydb';
        // Ces helpers vident la base entre les tests : jamais une base distante.
        assertLocalTestDatabase(connectionString);
        const adapter = new PrismaPg({ connectionString });
        prisma = new PrismaClient({
            adapter,
            log: ['error', 'warn'],
        });
    }
    return prisma;
}

export async function cleanDatabase() {
    const client = getPrismaClient();
    await client.outbox.deleteMany();
    // Journal d'audit : sans FK vers User, il survit à la suppression des users.
    await client.auditLog.deleteMany();
    await client.user.deleteMany();
}

export async function createTestAdmin(data: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    /**
     * Par defaut `true` : on seed un compte deja verifie. Le mobile-back impose
     * `emailVerifiedAt != null` pour login (cf. EmailVerificationService.assertVerified).
     * Mettre `false` pour tester explicitement le rejet "email non verifie".
     */
    emailVerified?: boolean;
    /**
     * Par defaut `true` : application d'authentification deja activee
     * (obligatoire pour un admin ; code calcule par `secondFactorCode`).
     * `false` : admin qui doit encore l'activer, refuse a la connexion mobile.
     */
    totp?: boolean;
}) {
    const client = getPrismaClient();
    const hashedPassword = await argon2.hash(data.password);
    const verified = data.emailVerified ?? true;
    const withTotp = data.totp ?? true;

    return client.user.create({
        data: {
            email: storedEmail(data.email),
            emailHash: emailHash(data.email),
            password: hashedPassword,
            firstName: encrypt(data.firstName),
            lastName: encrypt(data.lastName),
            role: 'ADMIN',
            emailVerifiedAt: verified ? new Date() : null,
            twoFactorMethod: withTotp ? 'TOTP' : 'EMAIL',
            ...(withTotp && {
                totpCredential: {
                    create: {
                        secret: encrypt(randomTotpSecret()),
                        confirmedAt: new Date(),
                    },
                },
            }),
            // userInfos necessaire pour que GET /api/auth/me renvoie un profil complet
            userInfos: {
                create: {
                    gender: 'MALE',
                    ...birthFields('1990-05-15'),
                },
            },
        },
    });
}

export async function createTestUser(data: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    gender?: 'MALE' | 'FEMALE';
    /** Date complete `AAAA-MM-JJ` (defaut : 1990-05-15). */
    birthdate?: string;
    /**
     * Par defaut `true` : on seed un compte deja verifie. Le mobile-back impose
     * `emailVerifiedAt != null` pour login (cf. EmailVerificationService.assertVerified).
     * Mettre `false` pour tester explicitement le rejet "email non verifie".
     */
    emailVerified?: boolean;
    /**
     * Par defaut `true` : le user a deja consenti au RGPD → la banniere globale
     * (RgpdBanner) ne s'affiche PAS, ce qui evite qu'elle interfere avec les
     * autres tests. Mettre `false` pour tester explicitement la banniere.
     */
    rgpdConsent?: boolean;
    /** Second facteur activé par l'utilisateur (defaut : false). */
    twoFactorEnabled?: boolean;
}) {
    const client = getPrismaClient();
    const hashedPassword = await argon2.hash(data.password);
    const verified = data.emailVerified ?? true;
    const consented = data.rgpdConsent ?? true;

    return client.user.create({
        data: {
            email: storedEmail(data.email),
            emailHash: emailHash(data.email),
            password: hashedPassword,
            firstName: encrypt(data.firstName),
            lastName: encrypt(data.lastName),
            role: 'USER',
            emailVerifiedAt: verified ? new Date() : null,
            twoFactorEnabled: data.twoFactorEnabled ?? false,
            userInfos: {
                create: {
                    gender: data.gender || 'MALE',
                    ...birthFields(data.birthdate || '1990-05-15'),
                    rgpdConsent: consented,
                },
            },
        },
    });
}

/**
 * Récupère un user par email (déchiffre). Utile pour récupérer son id (delete)
 * ou vérifier sa suppression.
 */
export async function getUserByEmail(email: string) {
    const client = getPrismaClient();
    const user = await client.user.findUnique({
        where: { emailHash: emailHash(email) },
        select: {
            id: true,
            email: true,
            firstName: true,
            role: true,
            emailVerifiedAt: true,
        },
    });
    if (!user) return null;
    return {
        id: user.id,
        email: decryptEmail(user.email),
        firstName: decrypt(user.firstName),
        role: user.role,
        /** `null` tant que l'email n'est pas vérifié. */
        emailVerifiedAt: user.emailVerifiedAt,
    };
}

/** Dernier code de réinitialisation de mot de passe envoyé à `email`. */
/**
 * Épuise le quota journalier de codes de réinitialisation d'un compte (5 sur
 * 24 h) avec des codes déjà expirés : la demande suivante doit envoyer un lien
 * de réinitialisation (page web) à la place.
 */
export async function exhaustPasswordResetCodes(email: string): Promise<void> {
    const client = getPrismaClient();
    const user = await client.user.findUnique({
        where: { emailHash: emailHash(email) },
        select: { id: true },
    });
    if (!user) throw new Error(`Aucun compte pour ${email}`);
    await client.passwordResetCode.createMany({
        data: Array.from({ length: 5 }, (_, i) => ({
            userId: user.id,
            codeHash: `exhausted-${i}`,
            expiresAt: new Date(Date.now() - 1000),
        })),
    });
}

/** Motifs des liens de réinitialisation mis dans l'outbox pour cette adresse. */
export async function getPasswordResetLinkReasons(
    email: string,
): Promise<(string | null)[]> {
    const client = getPrismaClient();
    const events = await client.outbox.findMany({
        where: { eventType: 'USER_PASSWORD_RESET' },
        orderBy: { createdAt: 'asc' },
    });
    return events
        .map((e) =>
            decodeOutboxPayload<{ email?: string; reason?: string }>(e.payload),
        )
        .filter((p) => p?.email === email)
        .map((p) => p.reason ?? null);
}

export async function getLatestPasswordResetCodeFromOutbox(
    email: string,
): Promise<string | null> {
    const client = getPrismaClient();
    const events = await client.outbox.findMany({
        where: { eventType: 'USER_PASSWORD_RESET_CODE' },
        orderBy: { createdAt: 'desc' },
    });
    for (const event of events) {
        const payload = decodeOutboxPayload<{ email?: string; code?: string }>(
            event.payload,
        );
        if (payload?.email === email && payload?.code) return payload.code;
    }
    return null;
}

/**
 * Lecture déterministe de l'état d'un user : blocage, tentatives, consentement RGPD.
 */
export async function getUserInfosByEmail(email: string) {
    const client = getPrismaClient();
    const user = await client.user.findUnique({
        where: { emailHash: emailHash(email) },
        select: {
            isBlocked: true,
            loginAttempt: { select: { failedAttempts: true } },
            userInfos: { select: { rgpdConsent: true } },
        },
    });
    if (!user) return null;
    return {
        isBlocked: user.isBlocked,
        failedAttempts: user.loginAttempt?.failedAttempts ?? 0,
        rgpdConsent: user.userInfos?.rgpdConsent ?? false,
    };
}

/**
 * Bloque un compte (isBlocked + seuil atteint), pour tester le rejet de login
 * d'un compte bloqué et le déblocage admin.
 */
export async function blockUser(email: string) {
    const client = getPrismaClient();
    const user = await client.user.findUnique({
        where: { emailHash: emailHash(email) },
        select: { id: true },
    });
    if (!user) throw new Error(`User with email ${email} not found`);

    await client.user.update({
        where: { id: user.id },
        data: { isBlocked: true },
    });
    // LOGIN_RECOVERY_THRESHOLD=3 en dev/test, cf. apps/mobile-back/.env.
    await client.loginAttempt.upsert({
        where: { userId: user.id },
        update: { failedAttempts: 3 },
        create: { userId: user.id, failedAttempts: 3 },
    });
    return user;
}

/**
 * Récupère le code de récupération de connexion (6 chiffres) le plus récent
 * pour un user via son email. Renvoie le PLAINTEXT depuis l'outbox payload
 * (pas le hash en DB). Même pattern que les helpers Playwright équivalents.
 */
/**
 * Dernier code de vérification d'email (6 chiffres) envoyé à `email`, lu dans
 * l'outbox. Les E2E relisent le code comme un vrai utilisateur le lirait dans son
 * mail ; le payload est déchiffré si le chiffrement est actif.
 */
export async function getLatestEmailVerificationCodeFromOutbox(
    email: string,
): Promise<string | null> {
    const client = getPrismaClient();
    const events = await client.outbox.findMany({
        where: { eventType: 'USER_EMAIL_VERIFICATION_CODE' },
        orderBy: { createdAt: 'desc' },
    });
    for (const event of events) {
        const payload = decodeOutboxPayload<{ email?: string; code?: string }>(
            event.payload,
        );
        if (payload?.email === email && payload?.code) return payload.code;
    }
    return null;
}

/** Nombre de codes de vérification émis pour `email` (un par signup / renvoi). */
export async function countEmailVerificationCodes(
    email: string,
): Promise<number> {
    const client = getPrismaClient();
    const events = await client.outbox.findMany({
        where: { eventType: 'USER_EMAIL_VERIFICATION_CODE' },
    });
    return events.filter(
        (e) =>
            decodeOutboxPayload<{ email?: string }>(e.payload)?.email === email,
    ).length;
}

/**
 * Dernier code du second facteur envoyé à `email` (événement outbox
 * `USER_TWO_FACTOR_CODE`, déchiffré si besoin).
 */
export async function getLatestTwoFactorCodeFromOutbox(
    email: string,
): Promise<string | null> {
    const client = getPrismaClient();
    const events = await client.outbox.findMany({
        where: { eventType: 'USER_TWO_FACTOR_CODE' },
        orderBy: { createdAt: 'desc' },
    });
    for (const event of events) {
        const payload = decodeOutboxPayload<{ email?: string; otp?: string }>(
            event.payload,
        );
        if (payload?.email === email && payload?.otp) return payload.otp;
    }
    return null;
}

export async function getLatestLoginRecoveryCodeFromOutbox(
    email: string,
): Promise<string | null> {
    const client = getPrismaClient();
    const events = await client.outbox.findMany({
        where: { eventType: 'USER_LOGIN_RECOVERY_CODE' },
        orderBy: { createdAt: 'desc' },
    });
    for (const event of events) {
        const payload = decodeOutboxPayload<{ email?: string; otp?: string }>(
            event.payload,
        );
        if (payload?.email === email && payload?.otp) return payload.otp;
    }
    return null;
}

/** Lignes du journal d'audit, de la plus ancienne à la plus récente. */
export async function getAuditLogs(action?: string) {
    const client = getPrismaClient();
    return client.auditLog.findMany({
        where: action ? { action } : {},
        orderBy: { createdAt: 'asc' },
    });
}

export async function disconnectPrisma() {
    if (prisma) {
        await prisma.$disconnect();
        prisma = null;
    }
}

// ============================================
// Application d'authentification (TOTP)
// ============================================

/**
 * Passe directement en TOTP un administrateur cree avec `totp: false` (secret
 * connu du test) : l'activation se fait sur le site web, pas dans l'app.
 */
export async function enableTotpForAdmin(
    email: string,
): Promise<{ secret: string }> {
    const client = getPrismaClient();
    const user = await client.user.findUnique({
        where: { emailHash: emailHash(email) },
    });
    if (!user) throw new Error(`Aucun compte pour ${email}`);
    const secret = randomTotpSecret();
    await client.$transaction([
        client.totpCredential.create({
            data: {
                userId: user.id,
                secret: encrypt(secret),
                confirmedAt: new Date(),
            },
        }),
        client.user.update({
            where: { id: user.id },
            data: { twoFactorMethod: 'TOTP' },
        }),
    ]);
    return { secret };
}

/** Méthode du second facteur enregistrée pour ce compte. */
/** Second facteur activé pour ce compte (`User.twoFactorEnabled`). */
export async function isTwoFactorEnabled(email: string): Promise<boolean> {
    const client = getPrismaClient();
    const user = await client.user.findUnique({
        where: { emailHash: emailHash(email) },
        select: { twoFactorEnabled: true },
    });
    if (!user) throw new Error(`Aucun compte pour ${email}`);
    return user.twoFactorEnabled;
}

export async function getTwoFactorMethod(email: string): Promise<string> {
    const client = getPrismaClient();
    const user = await client.user.findUnique({
        where: { emailHash: emailHash(email) },
        select: { twoFactorMethod: true },
    });
    if (!user) throw new Error(`Aucun compte pour ${email}`);
    return user.twoFactorMethod;
}

/**
 * Code que l'application d'authentification afficherait maintenant, et que le
 * back acceptera (jamais un pas déjà utilisé).
 */
export async function nextTotpCode(email: string): Promise<string> {
    const client = getPrismaClient();
    const user = await client.user.findUnique({
        where: { emailHash: emailHash(email) },
        include: { totpCredential: true },
    });
    if (!user?.totpCredential) {
        throw new Error(`Aucune application TOTP pour ${email}`);
    }
    return freshTotpCode(
        decrypt(user.totpCredential.secret),
        user.totpCredential.lastUsedStep,
    );
}

/**
 * Alertes de sécurité (`USER_SECURITY_NOTICE`) mises dans l'outbox pour cette
 * adresse, dans l'ordre : leur `kind` (TWO_FACTOR_DISABLED…).
 */
export async function getSecurityNotices(email: string): Promise<string[]> {
    const client = getPrismaClient();
    const events = await client.outbox.findMany({
        where: { eventType: 'USER_SECURITY_NOTICE' },
        orderBy: { createdAt: 'asc' },
    });
    return events
        .map((e) =>
            decodeOutboxPayload<{ email?: string; kind?: string }>(e.payload),
        )
        .filter((p) => p?.email === email && typeof p.kind === 'string')
        .map((p) => p.kind as string);
}

/** Nombre de codes du second facteur envoyés par mail à `email`. */
export async function countTwoFactorCodesSent(email: string): Promise<number> {
    const client = getPrismaClient();
    const events = await client.outbox.findMany({
        where: { eventType: 'USER_TWO_FACTOR_CODE' },
    });
    return events.filter(
        (e) =>
            decodeOutboxPayload<{ email?: string }>(e.payload)?.email === email,
    ).length;
}

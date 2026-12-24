import { PrismaClient } from '@od-project/db-schema';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  encrypt,
  decrypt,
  decryptEmail,
  emailHash,
  storedEmail,
  decodeOutboxPayload,
  birthFields,
} from './encryption';
import { freshTotpCode, randomTotpSecret } from './totp';
import { assertLocalTestDatabase } from './safe-target';

/**
 * Helpers pour les tests Playwright
 *
 * - Playwright accède DIRECTEMENT à la DB (via localhost:5432)
 * - Le port 5432 est exposé dans docker-compose.yml (dev/test uniquement)
 * - Les tests E2E doivent pouvoir nettoyer la DB entre chaque test
 * - Prisma 7 : l'URL est passée via un driver adapter @prisma/adapter-pg
 *
 * ⚠️ En production : Ne PAS exposer le port 5432 !
 */

let prisma: PrismaClient | null = null;

function getPrismaClient(): PrismaClient {
  if (!prisma) {
    const connectionString = process.env.DATABASE_URL ?? '';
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

/**
 * Nettoyer la base de données.
 *
 * Supprime tous les users (cascade sur userInfos, refreshTokens, loginAttempts,
 * emailVerificationCodes) ET tous les events outbox (pas de FK
 * vers User → cascade Prisma ne suffit pas) ET le journal d'audit (volontairement
 * sans FK : il survit à la suppression d'un compte).
 */
export async function cleanDatabase() {
  const client = getPrismaClient();
  await client.outbox.deleteMany();
  await client.auditLog.deleteMany();
  await client.user.deleteMany();
}

/**
 * Récupérer un user par email
 * Déchiffre automatiquement les données si ENABLE_DATA_ENCRYPTION=true
 */
export async function getUserByEmail(email: string) {
  const client = getPrismaClient();

  // Chiffrer l'email pour la recherche si nécessaire
  const searchHash = emailHash(email);

  const user = await client.user.findUnique({
    where: { emailHash: searchHash },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
      userInfos: {
        select: {
          gender: true,
          birthdate: true,
          birthMonth: true,
        },
      },
    },
  });

  if (!user) return null;

  // Déchiffrer les données si nécessaire
  return {
    id: user.id,
    email: decryptEmail(user.email),
    firstName: decrypt(user.firstName),
    lastName: decrypt(user.lastName),
    role: user.role,
    gender: user.userInfos?.gender || null,
    // Date complète déchiffrée + mois en clair (1er du mois), comme en base.
    birthdate: user.userInfos ? decrypt(user.userInfos.birthdate) : null,
    birthMonth: user.userInfos?.birthMonth ?? null,
  };
}

/**
 * Créer un user de test avec ses userInfos et son rôle.
 *
 * Par défaut, le user est **vérifié** (`emailVerifiedAt` posé à NOW) — la
 * majorité des tests E2E ne s'intéressent pas au flow verify-email et veulent
 * un user pleinement opérationnel. Les tests qui testent explicitement la
 * vérif passent `emailVerified: false`.
 */
export async function createTestUser(data: {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  gender?: 'MALE' | 'FEMALE';
  /** Date complète `AAAA-MM-JJ` (défaut : 1990-05-15). */
  birthdate?: string;
  /** Default: true. Mettre à false pour tester le flow verify-email. */
  emailVerified?: boolean;
  /** Second facteur activé par l'utilisateur (défaut : false). */
  twoFactorEnabled?: boolean;
}) {
  const client = getPrismaClient();

  // Chiffrer les données si nécessaire
  const encryptedEmail = storedEmail(data.email);
  const searchHash = emailHash(data.email);
  const encryptedFirstName = encrypt(data.firstName);
  const encryptedLastName = encrypt(data.lastName);

  const isVerified = data.emailVerified ?? true;

  // Créer le user avec userInfos en une seule transaction
  return client.user.create({
    data: {
      email: encryptedEmail,
      emailHash: searchHash,
      password: data.password,
      firstName: encryptedFirstName,
      lastName: encryptedLastName,
      role: 'USER',
      emailVerifiedAt: isVerified ? new Date() : null,
      twoFactorEnabled: data.twoFactorEnabled ?? false,
      userInfos: {
        create: {
          gender: data.gender || 'MALE',
          ...birthFields(data.birthdate || '1990-05-15'),
        },
      },
    },
  });
}

/**
 * Récupère le dernier event outbox PENDING d'un eventType donné. Utile pour
 * les tests E2E qui veulent vérifier qu'un mail a bien été enqueue (sans
 * dépendre de l'envoi réel via Brevo).
 */
export async function getLatestOutboxEvent(eventType: string) {
  const client = getPrismaClient();
  return client.outbox.findFirst({
    where: { eventType },
    orderBy: { createdAt: 'desc' },
  });
}

/**
 * Récupère le code de vérification d'email (6 chiffres) le plus récent pour un
 * user via son email. Renvoie le PLAINTEXT depuis l'outbox payload (pas le hash
 * en DB).
 *
 * En test, MAILER_ADAPTER=in-memory : aucun mail réel ne part, mais l'event
 * outbox est créé avec le code en clair. Les tests peuvent donc le récupérer et
 * le saisir dans la page `/verify-email`.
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

/**
 * Dernier code du second facteur envoyé à `email` (événement outbox
 * `USER_TWO_FACTOR_CODE`, code en clair dans le payload, déchiffré si besoin).
 * L'événement est écrit dans la même transaction que la réponse du login :
 * il est lisible dès que la page affiche l'écran de code.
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

/** Nombre de codes du second facteur envoyés à `email`. */
export async function countTwoFactorCodesSent(email: string): Promise<number> {
  const client = getPrismaClient();
  const events = await client.outbox.findMany({
    where: { eventType: 'USER_TWO_FACTOR_CODE' },
  });
  return events.filter(
    (e) => decodeOutboxPayload<{ email?: string }>(e.payload)?.email === email,
  ).length;
}

/**
 * Créer un admin de test.
 *
 * Email verifié par défaut (cohérent avec `createTestUser`) — la majorité des
 * tests admin n'ont pas besoin de tester le flow verify-email. Application
 * d'authentification déjà activée par défaut (`totp`, obligatoire pour
 * accéder à l'administration ; code calculé par `secondFactorCode`) ;
 * `totp: false` donne un admin qui doit encore l'activer (première connexion
 * par code mail, puis `/totp-setup`). `superAdmin` : seul à gérer les admins.
 */
export async function createTestAdmin(data: {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  emailVerified?: boolean;
  superAdmin?: boolean;
  totp?: boolean;
}) {
  const client = getPrismaClient();

  // Chiffrer les données si nécessaire
  const encryptedEmail = storedEmail(data.email);
  const searchHash = emailHash(data.email);
  const encryptedFirstName = encrypt(data.firstName);
  const encryptedLastName = encrypt(data.lastName);

  const isVerified = data.emailVerified ?? true;
  const withTotp = data.totp ?? true;

  return client.user.create({
    data: {
      email: encryptedEmail,
      emailHash: searchHash,
      password: data.password,
      firstName: encryptedFirstName,
      lastName: encryptedLastName,
      role: 'ADMIN',
      emailVerifiedAt: isVerified ? new Date() : null,
      isSuperAdmin: data.superAdmin ?? false,
      twoFactorMethod: withTotp ? 'TOTP' : 'EMAIL',
      ...(withTotp && {
        totpCredential: {
          create: {
            secret: encrypt(randomTotpSecret()),
            confirmedAt: new Date(),
          },
        },
      }),
    },
  });
}

/**
 * Bloquer un compte utilisateur (simule le seuil LOGIN_RECOVERY_THRESHOLD atteint).
 */
export async function blockUser(email: string) {
  const client = getPrismaClient();
  const searchHash = emailHash(email);

  const user = await client.user.findUnique({
    where: { emailHash: searchHash },
  });

  if (!user) {
    throw new Error(`User with email ${email} not found`);
  }

  // Bloquer le compte
  await client.user.update({
    where: { id: user.id },
    data: { isBlocked: true },
  });

  // Créer/mettre à jour les tentatives de connexion pour simuler le seuil atteint
  // (LOGIN_RECOVERY_THRESHOLD=3 en dev/test, cf. apps/web-back/.env).
  await client.loginAttempt.upsert({
    where: { userId: user.id },
    update: { failedAttempts: 3 },
    create: { userId: user.id, failedAttempts: 3 },
  });

  return user;
}

/**
 * Récupère le token de reset de mot de passe le plus récent pour un user via
 * son email. Renvoie le PLAINTEXT depuis l'outbox payload (pas le hash en DB).
 * Même pattern que `getLatestEmailVerificationCodeFromOutbox`.
 */
/**
 * Épuise le quota journalier de codes de récupération de connexion d'un compte
 * (5 sur 24 h), en insérant des codes déjà expirés : la demande suivante doit
 * envoyer un lien de réinitialisation à la place.
 */
export async function exhaustLoginRecoveryCodes(email: string): Promise<void> {
  const client = getPrismaClient();
  const user = await client.user.findUnique({
    where: { emailHash: emailHash(email) },
    select: { id: true },
  });
  if (!user) throw new Error(`Aucun compte pour ${email}`);
  await client.loginRecoveryCode.createMany({
    data: Array.from({ length: 5 }, (_, i) => ({
      userId: user.id,
      codeHash: `exhausted-${i}`,
      expiresAt: new Date(Date.now() - 1000),
    })),
  });
}

/**
 * Liens de réinitialisation mis dans l'outbox pour cette adresse, du plus
 * ancien au plus récent : leur jeton et leur motif (`code-quota` quand le lien
 * remplace un code).
 */
export async function getPasswordResetLinks(
  email: string,
): Promise<{ token: string; reason?: string }[]> {
  const client = getPrismaClient();
  const events = await client.outbox.findMany({
    where: { eventType: 'USER_PASSWORD_RESET' },
    orderBy: { createdAt: 'asc' },
  });
  return events
    .map((e) =>
      decodeOutboxPayload<{ email?: string; token?: string; reason?: string }>(
        e.payload,
      ),
    )
    .filter((p) => p?.email === email && typeof p.token === 'string')
    .map((p) => ({ token: p.token as string, reason: p.reason }));
}

export async function getLatestPasswordResetTokenFromOutbox(
  email: string,
): Promise<string | null> {
  const client = getPrismaClient();
  const events = await client.outbox.findMany({
    where: { eventType: 'USER_PASSWORD_RESET' },
    orderBy: { createdAt: 'desc' },
  });
  for (const event of events) {
    const payload = decodeOutboxPayload<{ email?: string; token?: string }>(
      event.payload,
    );
    if (payload?.email === email && payload?.token) return payload.token;
  }
  return null;
}

/**
 * Récupère le code de récupération de connexion (6 chiffres) le plus récent
 * pour un user via son email. Renvoie le PLAINTEXT depuis l'outbox payload
 * (pas le hash en DB). Même pattern que `getLatestEmailVerificationCodeFromOutbox`.
 */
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

/**
 * Récupérer un admin par email
 */
export async function getAdminByEmail(email: string) {
  const client = getPrismaClient();
  const searchHash = emailHash(email);

  const admin = await client.user.findUnique({
    where: { emailHash: searchHash },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      role: true,
      isBlocked: true,
    },
  });

  if (!admin) return null;

  // Déchiffrer les données si nécessaire
  return {
    id: admin.id,
    email: decryptEmail(admin.email),
    firstName: decrypt(admin.firstName),
    lastName: decrypt(admin.lastName),
    role: admin.role,
    isBlocked: admin.isBlocked,
  };
}

/**
 * Récupère les events outbox dont le payload.userId correspond (tous statuts).
 * Sert à asserter le cascade de purge à la suppression d'un user.
 */
export async function getOutboxEventsByUserId(userId: string) {
  const client = getPrismaClient();
  return client.outbox.findMany({
    where: { payload: { path: ['userId'], equals: userId } },
    select: { id: true, eventType: true, status: true },
  });
}

/**
 * Lecture déterministe de l'état d'un user pour les assertions e2e :
 * blocage, compteur de tentatives, consentement RGPD (non exposés par
 * getUserByEmail).
 */
export async function getUserInfosByEmail(email: string) {
  const client = getPrismaClient();
  const searchHash = emailHash(email);

  const user = await client.user.findUnique({
    where: { emailHash: searchHash },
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
 * Récupère les refresh tokens d'un user (pour asserter rotation/révocation).
 * Ordonnés par création croissante.
 */
export async function getRefreshTokensByEmail(email: string) {
  const client = getPrismaClient();
  const searchHash = emailHash(email);

  const user = await client.user.findUnique({
    where: { emailHash: searchHash },
    select: { id: true },
  });
  if (!user) return [];

  return client.refreshToken.findMany({
    where: { userId: user.id },
    select: { id: true, revokedAt: true, expiresAt: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
}

/**
 * Recule la révocation des refresh tokens du compte au-delà du délai de grâce
 * (30 s) pendant lequel un token tout juste rotaté est encore accepté.
 */
export async function expireRefreshGracePeriod(email: string) {
  await getPrismaClient().refreshToken.updateMany({
    where: {
      user: { emailHash: emailHash(email) },
      revokedAt: { not: null },
    },
    data: { revokedAt: new Date(Date.now() - 60_000) },
  });
}

/**
 * Lignes du journal d'audit, de la plus ancienne à la plus récente.
 * L'IP est lue telle que stockée (chiffrée si ENABLE_DATA_ENCRYPTION=true).
 */
export async function getAuditLogs(
  filter: {
    actorUserId?: string;
    action?: string;
  } = {},
) {
  const client = getPrismaClient();
  return client.auditLog.findMany({
    where: filter,
    orderBy: { createdAt: 'asc' },
  });
}

/**
 * Insère un ancien login réussi d'un autre appareil / d'une autre IP, pour qu'une
 * connexion du navigateur de test soit vue comme « nouvelle » (sans historique,
 * la toute première connexion ne déclenche volontairement aucune alerte).
 */
export async function seedPreviousLogin(userId: string) {
  const client = getPrismaClient();
  await client.auditLog.create({
    data: {
      action: 'LOGIN_SUCCESS',
      source: 'web',
      actorUserId: userId,
      ipHash: 'f'.repeat(64),
      deviceHash: 'e'.repeat(64),
    },
  });
}

/** Events outbox d'un type donné, avec leur payload brut (chiffré si actif). */
export async function getOutboxEventsByType(eventType: string) {
  const client = getPrismaClient();
  return client.outbox.findMany({
    where: { eventType },
    select: { id: true, eventType: true, status: true, payload: true },
  });
}

/**
 * Alertes de sécurité (`USER_SECURITY_NOTICE`) mises dans l'outbox pour cette
 * adresse, dans l'ordre : leur `kind` (TOTP_ENABLED, TOTP_RESET…).
 */
export async function getSecurityNotices(email: string): Promise<string[]> {
  const client = getPrismaClient();
  const events = await client.outbox.findMany({
    where: { eventType: 'USER_SECURITY_NOTICE' },
    orderBy: { createdAt: 'asc' },
    select: { payload: true },
  });
  return events
    .map((e) =>
      decodeOutboxPayload<{ email?: string; kind?: string }>(e.payload),
    )
    .filter((p) => p?.email === email && typeof p.kind === 'string')
    .map((p) => p.kind as string);
}

/**
 * Fermer la connexion Prisma
 */
export async function disconnectPrisma() {
  if (prisma) {
    await prisma.$disconnect();
    prisma = null;
  }
}

/** Code d'activation d'un admin invité, lu dans l'outbox. */
export async function getLatestAdminInvitationCodeFromOutbox(
  email: string,
): Promise<string | null> {
  const client = getPrismaClient();
  const events = await client.outbox.findMany({
    where: { eventType: 'USER_ADMIN_INVITATION' },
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

// ============================================
// Application d'authentification (TOTP)
// ============================================

/**
 * Passe directement en TOTP un administrateur créé avec `totp: false` (secret
 * connu du test), pour les tests qui ne portent pas sur l'activation.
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

/** État TOTP d'un compte (secret déchiffré), `null` sans application. */
export async function getTotpState(email: string): Promise<{
  secret: string;
  confirmed: boolean;
  lastUsedStep: number | null;
  failedAttempts: number;
  method: string;
} | null> {
  const client = getPrismaClient();
  const user = await client.user.findUnique({
    where: { emailHash: emailHash(email) },
    include: { totpCredential: true },
  });
  if (!user?.totpCredential) return null;
  return {
    secret: decrypt(user.totpCredential.secret),
    confirmed: user.totpCredential.confirmedAt !== null,
    lastUsedStep: user.totpCredential.lastUsedStep,
    failedAttempts: user.totpCredential.failedAttempts,
    method: user.twoFactorMethod,
  };
}

/** Méthode du second facteur enregistrée pour ce compte. */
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
  const state = await getTotpState(email);
  if (!state) throw new Error(`Aucune application TOTP pour ${email}`);
  return freshTotpCode(state.secret, state.lastUsedStep);
}

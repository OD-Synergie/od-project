import type { PrismaClient } from '@od-project/db-schema';
import type { Encryption } from '@od-project/encryption';

const VERSIONED = /^v\d+:/;
const DEFAULT_BATCH_SIZE = 500;

export type ReencryptionDb = Pick<
  PrismaClient,
  'user' | 'userInfos' | 'outbox' | 'auditLog' | 'totpCredential'
>;

export interface ReencryptionOptions {
  /** Version de la clé courante : seules les valeurs d'une AUTRE version sont ré-écrites. */
  currentVersion: number;
  batchSize?: number;
  /** Compte ce qui serait ré-chiffré, sans rien écrire. */
  dryRun?: boolean;
}

export interface TargetResult {
  target: string;
  scanned: number;
  reencrypted: number;
  /**
   * Lignes laissées telles quelles car modifiées par l'application entre leur
   * lecture et leur écriture (mise à jour conditionnelle refusée). Rien n'est
   * perdu : elles seront reprises au prochain passage — à relancer tant que ce
   * compteur n'est pas à 0, avant de retirer l'ancienne clé.
   */
  conflicts: number;
}

/** `unchanged` : rien à faire · `rotated` : ré-écrite · `conflict` : modifiée entre-temps. */
type Outcome = 'unchanged' | 'rotated' | 'conflict';

interface Context {
  db: ReencryptionDb;
  enc: Encryption;
  currentVersion: number;
  batchSize: number;
  dryRun: boolean;
}

/**
 * Nouvelle valeur chiffrée avec la clé courante, ou `null` s'il n'y a rien à
 * faire (vide, pas chiffré — mode clair —, ou déjà à la version courante).
 * Lève si la clé de l'ancienne version n'est plus disponible : on ne saute
 * jamais silencieusement une valeur qu'on ne sait pas relire.
 */
function rotate(ctx: Context, value: string | null | undefined): string | null {
  if (!value || !VERSIONED.test(value)) return null;
  if (ctx.enc.keyVersionOf(value) === ctx.currentVersion) return null;
  return ctx.enc.encrypt(ctx.enc.decrypt(value));
}

/**
 * Écrit la ligne SEULEMENT si elle n'a pas changé depuis sa lecture : chaque
 * `write` est un `updateMany` dont le `where` reprend les valeurs lues. Sans
 * ça, une modification de l'application (ex. un utilisateur qui change son nom)
 * entre la lecture et l'écriture serait écrasée par l'ancienne valeur
 * ré-chiffrée. `count` à 0 = la ligne a bougé : on ne touche à rien.
 */
async function commit(
  ctx: Context,
  write: () => Promise<{ count: number }>,
): Promise<Outcome> {
  if (ctx.dryRun) return 'rotated';
  const { count } = await write();
  return count === 1 ? 'rotated' : 'conflict';
}

async function processBatch<T>(
  rows: T[],
  handle: (row: T) => Promise<Outcome>,
): Promise<{ reencrypted: number; conflicts: number }> {
  const tally = { reencrypted: 0, conflicts: 0 };
  for (const row of rows) {
    const outcome = await handle(row);
    if (outcome === 'rotated') tally.reencrypted += 1;
    if (outcome === 'conflict') tally.conflicts += 1;
  }
  return tally;
}

/** Parcourt une table par pages (curseur sur `id`), reprenable et sans verrou long. */
async function forEachRow<T extends { id: string }>(
  fetchPage: (cursor?: string) => Promise<T[]>,
  handle: (row: T) => Promise<Outcome>,
): Promise<{ scanned: number; reencrypted: number; conflicts: number }> {
  let cursor: string | undefined;
  let scanned = 0;
  let reencrypted = 0;
  let conflicts = 0;
  for (;;) {
    const rows = await fetchPage(cursor);
    if (rows.length === 0) return { scanned, reencrypted, conflicts };
    scanned += rows.length;
    const batch = await processBatch(rows, handle);
    reencrypted += batch.reencrypted;
    conflicts += batch.conflicts;
    cursor = rows[rows.length - 1].id;
  }
}

const page = (ctx: Context, cursor?: string) => ({
  take: ctx.batchSize,
  orderBy: { id: 'asc' as const },
  ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
});

const USER_FIELDS = ['firstName', 'lastName', 'email'] as const;
type UserFields = Partial<Record<(typeof USER_FIELDS)[number], string>>;

function rotatedUserFields(
  ctx: Context,
  row: Record<(typeof USER_FIELDS)[number], string>,
): UserFields {
  const data: UserFields = {};
  for (const field of USER_FIELDS) {
    const next = rotate(ctx, row[field]);
    if (next) data[field] = next;
  }
  return data;
}

async function rotateUser(
  ctx: Context,
  row: Record<(typeof USER_FIELDS)[number], string> & { id: string },
): Promise<Outcome> {
  const data = rotatedUserFields(ctx, row);
  if (Object.keys(data).length === 0) return 'unchanged';
  return commit(ctx, () =>
    ctx.db.user.updateMany({
      where: {
        id: row.id,
        firstName: row.firstName,
        lastName: row.lastName,
        email: row.email,
      },
      data,
    }),
  );
}

async function reencryptUsers(ctx: Context): Promise<TargetResult> {
  const result = await forEachRow(
    (cursor) =>
      ctx.db.user.findMany({
        ...page(ctx, cursor),
        select: { id: true, firstName: true, lastName: true, email: true },
      }),
    (row) => rotateUser(ctx, row),
  );
  return { target: 'User (firstName, lastName, email)', ...result };
}

type SealedPayload = { __enc?: unknown } | null;

function sealedOf(payload: SealedPayload): string | null {
  const sealed = payload?.__enc;
  return typeof sealed === 'string' ? sealed : null;
}

async function rotateOutbox(
  ctx: Context,
  row: { id: string; payload: unknown },
): Promise<Outcome> {
  const payload = row.payload as SealedPayload;
  const sealed = sealedOf(payload);
  if (!sealed) return 'unchanged';
  const next = rotate(ctx, sealed);
  if (!next) return 'unchanged';
  return commit(ctx, () =>
    ctx.db.outbox.updateMany({
      where: { id: row.id, payload: { path: ['__enc'], equals: sealed } },
      data: { payload: { ...payload, __enc: next } },
    }),
  );
}

async function reencryptOutbox(ctx: Context): Promise<TargetResult> {
  const result = await forEachRow(
    (cursor) =>
      ctx.db.outbox.findMany({
        ...page(ctx, cursor),
        select: { id: true, payload: true },
      }),
    (row) => rotateOutbox(ctx, row),
  );
  return { target: 'Outbox (payload.__enc)', ...result };
}

/**
 * `UserInfos.birthdate` (date de naissance complète chiffrée). Clé primaire =
 * `userId` (pas `id`) : on expose `id` = `userId` au parcours générique.
 */
const toGenericRow = (r: { userId: string; birthdate: string }) => ({
  id: r.userId,
  birthdate: r.birthdate,
});

async function userInfosPage(ctx: Context, cursor?: string) {
  const rows = await ctx.db.userInfos.findMany({
    take: ctx.batchSize,
    orderBy: { userId: 'asc' },
    ...(cursor ? { skip: 1, cursor: { userId: cursor } } : {}),
    select: { userId: true, birthdate: true },
  });
  return rows.map(toGenericRow);
}

async function rotateUserInfos(
  ctx: Context,
  row: { id: string; birthdate: string },
): Promise<Outcome> {
  const next = rotate(ctx, row.birthdate);
  if (!next) return 'unchanged';
  return commit(ctx, () =>
    ctx.db.userInfos.updateMany({
      where: { userId: row.id, birthdate: row.birthdate },
      data: { birthdate: next },
    }),
  );
}

async function reencryptUserInfos(ctx: Context): Promise<TargetResult> {
  const result = await forEachRow(
    (cursor) => userInfosPage(ctx, cursor),
    (row) => rotateUserInfos(ctx, row),
  );
  return { target: 'UserInfos (birthdate)', ...result };
}

/**
 * `TotpCredential.secret` et `pendingSecret` (secrets TOTP chiffrés : actuel,
 * et nouveau en attente d'un changement de téléphone), clé primaire `userId`.
 */
type TotpRow = { id: string; secret: string; pendingSecret: string | null };

async function totpCredentialPage(
  ctx: Context,
  cursor?: string,
): Promise<TotpRow[]> {
  const rows = await ctx.db.totpCredential.findMany({
    take: ctx.batchSize,
    orderBy: { userId: 'asc' },
    ...(cursor ? { skip: 1, cursor: { userId: cursor } } : {}),
    select: { userId: true, secret: true, pendingSecret: true },
  });
  return rows.map((r) => ({
    id: r.userId,
    secret: r.secret,
    pendingSecret: r.pendingSecret,
  }));
}

function rotatedTotpFields(
  ctx: Context,
  row: TotpRow,
): { secret?: string; pendingSecret?: string } {
  const data: { secret?: string; pendingSecret?: string } = {};
  const secret = rotate(ctx, row.secret);
  const pending = rotate(ctx, row.pendingSecret);
  if (secret) data.secret = secret;
  if (pending) data.pendingSecret = pending;
  return data;
}

async function rotateTotpCredential(
  ctx: Context,
  row: TotpRow,
): Promise<Outcome> {
  const data = rotatedTotpFields(ctx, row);
  if (Object.keys(data).length === 0) return 'unchanged';
  return commit(ctx, () =>
    ctx.db.totpCredential.updateMany({
      where: {
        userId: row.id,
        secret: row.secret,
        pendingSecret: row.pendingSecret,
      },
      data,
    }),
  );
}

async function reencryptTotpCredentials(ctx: Context): Promise<TargetResult> {
  const result = await forEachRow(
    (cursor) => totpCredentialPage(ctx, cursor),
    (row) => rotateTotpCredential(ctx, row),
  );
  return { target: 'TotpCredential (secret, pendingSecret)', ...result };
}

async function rotateAuditLog(
  ctx: Context,
  row: { id: string; ip: string | null },
): Promise<Outcome> {
  const next = rotate(ctx, row.ip);
  if (!next) return 'unchanged';
  return commit(ctx, () =>
    ctx.db.auditLog.updateMany({
      where: { id: row.id, ip: row.ip },
      data: { ip: next },
    }),
  );
}

async function reencryptAuditLog(ctx: Context): Promise<TargetResult> {
  const result = await forEachRow(
    (cursor) =>
      ctx.db.auditLog.findMany({
        ...page(ctx, cursor),
        select: { id: true, ip: true },
      }),
    (row) => rotateAuditLog(ctx, row),
  );
  return { target: 'AuditLog (ip)', ...result };
}

/**
 * Ré-chiffre avec la clé courante toutes les valeurs encore chiffrées avec une
 * autre version. Idempotent (une valeur déjà à jour est ignorée) et reprenable
 * (relancer après une interruption continue le travail).
 */
export async function runReencryption(
  db: ReencryptionDb,
  enc: Encryption,
  options: ReencryptionOptions,
): Promise<TargetResult[]> {
  const ctx: Context = {
    db,
    enc,
    currentVersion: options.currentVersion,
    batchSize: options.batchSize ?? DEFAULT_BATCH_SIZE,
    dryRun: options.dryRun ?? false,
  };
  return [
    await reencryptUsers(ctx),
    await reencryptUserInfos(ctx),
    await reencryptOutbox(ctx),
    await reencryptAuditLog(ctx),
    await reencryptTotpCredentials(ctx),
  ];
}

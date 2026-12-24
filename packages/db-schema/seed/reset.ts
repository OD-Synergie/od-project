import type { Db } from './lib/client';

export interface ResetResult {
  users: number;
  outbox: number;
  auditLogs: number;
}

/**
 * Vide les données applicatives de la base de DÉVELOPPEMENT : tous les comptes
 * (UserInfos, tokens, codes de récupération partent en cascade),
 * l'outbox et le journal d'audit (ces deux tables n'ont pas de clé étrangère vers
 * User, la cascade ne les atteint pas). L'historique de migrations n'est pas touché.
 *
 * Sans danger sur une base de dev ; `assertSafeTarget` (cf. index.ts) interdit
 * de l'exécuter en production ou sur une base distante.
 */
export async function resetDatabase(db: Db): Promise<ResetResult> {
  const outbox = await db.outbox.deleteMany();
  const auditLogs = await db.auditLog.deleteMany();
  const users = await db.user.deleteMany();
  return {
    users: users.count,
    outbox: outbox.count,
    auditLogs: auditLogs.count,
  };
}

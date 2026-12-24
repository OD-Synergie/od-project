import type { PrismaLikeClient } from '../two-factor.types';

/**
 * Retire l'application d'authentification d'un compte (activation confirmée
 * ou en cours) ; le compte repasse au code par mail, et devra activer une
 * nouvelle application à sa prochaine connexion s'il est administrateur.
 * Renvoie `true` si une application CONFIRMÉE a été retirée.
 *
 * Utilisée par `TotpService.remove` (réinitialisation par un super
 * administrateur ou par la commande serveur). À appeler dans une transaction.
 */
export async function removeTotp(
  client: PrismaLikeClient,
  userId: string,
): Promise<boolean> {
  const confirmed = await client.totpCredential.deleteMany({
    where: { userId, confirmedAt: { not: null } },
  });
  await client.totpCredential.deleteMany({ where: { userId } });
  await client.user.updateMany({
    where: { id: userId },
    data: { twoFactorMethod: 'EMAIL' },
  });
  return confirmed.count === 1;
}

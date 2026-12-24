import { createAdminSchema } from '@od-project/shared';
import { AuditAction, type AuditService } from '@od-project/nest-audit';
import type { AdminService } from '@features/admin/admin.service';

export const ADMIN_CLI_USAGE = [
  'Usage :',
  '  pnpm admin:create-super <email> <prénom> <nom>',
  '  pnpm admin:super <email> on|off',
  '  pnpm admin:reset-totp <email>',
].join('\n');

export interface AdminCliDeps {
  adminService: Pick<
    AdminService,
    'createAdmin' | 'setSuperAdmin' | 'resetTotpFromServer'
  >;
  audit: Pick<AuditService, 'record'>;
}

export interface AdminCliOutcome {
  ok: boolean;
  message: string;
}

/**
 * Commandes serveur de l'administration (`node dist/main.js admin …`,
 * lancées par `pnpm admin:create-super`, `pnpm admin:super` et
 * `pnpm admin:reset-totp`) : seul moyen de créer un super admin, de changer ce
 * statut, ou de réinitialiser le TOTP d'un super admin (téléphone perdu).
 * L'audit n'a pas d'acteur (l'opération est faite sur le serveur).
 */
export async function runAdminCommand(
  argv: string[],
  deps: AdminCliDeps,
): Promise<AdminCliOutcome> {
  const [command, ...args] = argv;
  if (command === 'create-super') return createSuperAdmin(args, deps);
  if (command === 'super') return toggleSuperAdmin(args, deps);
  if (command === 'reset-totp') return resetTotp(args, deps);
  return { ok: false, message: ADMIN_CLI_USAGE };
}

async function createSuperAdmin(
  args: string[],
  { adminService, audit }: AdminCliDeps,
): Promise<AdminCliOutcome> {
  const [email, firstName, lastName] = args;
  const parsed = createAdminSchema.safeParse({ email, firstName, lastName });
  if (args.length !== 3 || !parsed.success) {
    return { ok: false, message: ADMIN_CLI_USAGE };
  }

  const admin = await adminService.createAdmin(parsed.data, {
    superAdmin: true,
  });
  await audit.record({
    action: AuditAction.ADMIN_CREATED,
    targetUserId: admin.id,
  });
  await audit.record({
    action: AuditAction.SUPER_ADMIN_GRANTED,
    targetUserId: admin.id,
  });
  return {
    ok: true,
    message: `Super administrateur créé : ${parsed.data.email}. Le code d'activation part par mail (valable 5 minutes).`,
  };
}

async function toggleSuperAdmin(
  args: string[],
  { adminService, audit }: AdminCliDeps,
): Promise<AdminCliOutcome> {
  const request = parseToggle(args);
  if (!request) return { ok: false, message: ADMIN_CLI_USAGE };

  const { email, enabled } = request;
  const { user, changed } = await adminService.setSuperAdmin(email, enabled);
  if (changed) {
    await audit.record({
      action: enabled
        ? AuditAction.SUPER_ADMIN_GRANTED
        : AuditAction.SUPER_ADMIN_REVOKED,
      targetUserId: user.id,
    });
  }
  return { ok: true, message: toggleMessage(email, enabled, changed) };
}

function parseToggle(
  args: string[],
): { email: string; enabled: boolean } | null {
  const [email, state] = args;
  if (args.length !== 2 || !['on', 'off'].includes(state)) return null;
  return { email, enabled: state === 'on' };
}

function toggleMessage(
  email: string,
  enabled: boolean,
  changed: boolean,
): string {
  if (!changed) {
    const current = enabled ? 'est déjà' : "n'est pas";
    return `Rien à changer : ${email} ${current} super administrateur.`;
  }
  return enabled
    ? `${email} est maintenant super administrateur.`
    : `${email} n'est plus super administrateur.`;
}

/**
 * Téléphone perdu, quand aucun super administrateur ne peut le faire depuis le
 * panel (un super admin pour lui-même) : mêmes effets que depuis le panel
 * (sessions fermées, mail au titulaire).
 */
async function resetTotp(
  args: string[],
  { adminService, audit }: AdminCliDeps,
): Promise<AdminCliOutcome> {
  const [email] = args;
  if (args.length !== 1) return { ok: false, message: ADMIN_CLI_USAGE };

  const target = await adminService.resetTotpFromServer(email);
  await audit.record({
    action: AuditAction.TOTP_RESET_BY_ADMIN,
    targetUserId: target.id,
  });
  return {
    ok: true,
    message: `Application d'authentification retirée pour ${email} : sessions fermées, mail envoyé. À la prochaine connexion : code par mail, puis activation d'une nouvelle application.`,
  };
}

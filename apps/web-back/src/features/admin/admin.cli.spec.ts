import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuditAction } from '@od-project/nest-audit';
import { Role } from '@od-project/nest-users';
import {
  ADMIN_CLI_USAGE,
  runAdminCommand,
  type AdminCliDeps,
} from './admin.cli';

const admin = {
  id: 'admin-1',
  firstName: 'Ada',
  lastName: 'Lovelace',
  email: 'ada@example.com',
  role: Role.ADMIN,
  isBlocked: false,
  tokenVersion: 0,
  twoFactorEnabled: false,
  twoFactorMethod: 'EMAIL' as const,
  isSuperAdmin: true,
};

describe('runAdminCommand', () => {
  let deps: AdminCliDeps;

  beforeEach(() => {
    deps = {
      adminService: {
        createAdmin: vi.fn().mockResolvedValue(admin),
        setSuperAdmin: vi
          .fn()
          .mockResolvedValue({ user: admin, changed: true }),
        resetTotpFromServer: vi.fn().mockResolvedValue(admin),
      },
      audit: { record: vi.fn().mockResolvedValue(undefined) },
    };
  });

  describe('create-super', () => {
    it('creates a super admin and records it', async () => {
      const outcome = await runAdminCommand(
        ['create-super', 'ada@example.com', 'Ada', 'Lovelace'],
        deps,
      );

      expect(outcome.ok).toBe(true);
      expect(outcome.message).toContain('ada@example.com');
      expect(deps.adminService.createAdmin).toHaveBeenCalledWith(
        { email: 'ada@example.com', firstName: 'Ada', lastName: 'Lovelace' },
        { superAdmin: true },
      );
      expect(deps.audit.record).toHaveBeenCalledWith({
        action: AuditAction.ADMIN_CREATED,
        targetUserId: 'admin-1',
      });
      expect(deps.audit.record).toHaveBeenCalledWith({
        action: AuditAction.SUPER_ADMIN_GRANTED,
        targetUserId: 'admin-1',
      });
    });

    it.each([
      [['create-super', 'ada@example.com', 'Ada']],
      [['create-super', 'not-an-email', 'Ada', 'Lovelace']],
      [['create-super', 'ada@example.com', 'Ada', 'Lovelace', 'extra']],
    ])('shows the usage for %j', async (argv) => {
      await expect(runAdminCommand(argv, deps)).resolves.toEqual({
        ok: false,
        message: ADMIN_CLI_USAGE,
      });
      expect(deps.adminService.createAdmin).not.toHaveBeenCalled();
    });

    it('records nothing when the creation fails', async () => {
      vi.mocked(deps.adminService.createAdmin).mockRejectedValue(
        new Error('limit'),
      );

      await expect(
        runAdminCommand(
          ['create-super', 'ada@example.com', 'Ada', 'Lovelace'],
          deps,
        ),
      ).rejects.toThrow('limit');
      expect(deps.audit.record).not.toHaveBeenCalled();
    });
  });

  describe('super', () => {
    it('grants the status and records it', async () => {
      const outcome = await runAdminCommand(
        ['super', 'ada@example.com', 'on'],
        deps,
      );

      expect(outcome).toEqual({
        ok: true,
        message: 'ada@example.com est maintenant super administrateur.',
      });
      expect(deps.adminService.setSuperAdmin).toHaveBeenCalledWith(
        'ada@example.com',
        true,
      );
      expect(deps.audit.record).toHaveBeenCalledWith({
        action: AuditAction.SUPER_ADMIN_GRANTED,
        targetUserId: 'admin-1',
      });
    });

    it('revokes the status and records it', async () => {
      const outcome = await runAdminCommand(
        ['super', 'ada@example.com', 'off'],
        deps,
      );

      expect(outcome.message).toBe(
        "ada@example.com n'est plus super administrateur.",
      );
      expect(deps.adminService.setSuperAdmin).toHaveBeenCalledWith(
        'ada@example.com',
        false,
      );
      expect(deps.audit.record).toHaveBeenCalledWith({
        action: AuditAction.SUPER_ADMIN_REVOKED,
        targetUserId: 'admin-1',
      });
    });

    it('records nothing when the status does not change', async () => {
      vi.mocked(deps.adminService.setSuperAdmin).mockResolvedValue({
        user: admin,
        changed: false,
      });

      const outcome = await runAdminCommand(
        ['super', 'ada@example.com', 'on'],
        deps,
      );

      expect(outcome).toEqual({
        ok: true,
        message:
          'Rien à changer : ada@example.com est déjà super administrateur.',
      });
      expect(deps.audit.record).not.toHaveBeenCalled();
    });

    it('says so when the account already was not a super admin', async () => {
      vi.mocked(deps.adminService.setSuperAdmin).mockResolvedValue({
        user: admin,
        changed: false,
      });

      await expect(
        runAdminCommand(['super', 'ada@example.com', 'off'], deps),
      ).resolves.toEqual({
        ok: true,
        message:
          "Rien à changer : ada@example.com n'est pas super administrateur.",
      });
    });

    it.each([
      [['super', 'ada@example.com']],
      [['super', 'ada@example.com', 'yes']],
      [['super', 'ada@example.com', 'on', 'extra']],
    ])('shows the usage for %j', async (argv) => {
      await expect(runAdminCommand(argv, deps)).resolves.toEqual({
        ok: false,
        message: ADMIN_CLI_USAGE,
      });
      expect(deps.adminService.setSuperAdmin).not.toHaveBeenCalled();
    });
  });

  describe('reset-totp', () => {
    it('resets the app of the admin and records it without an actor', async () => {
      const outcome = await runAdminCommand(
        ['reset-totp', 'ada@example.com'],
        deps,
      );

      expect(outcome.ok).toBe(true);
      expect(outcome.message).toContain('ada@example.com');
      expect(deps.adminService.resetTotpFromServer).toHaveBeenCalledWith(
        'ada@example.com',
      );
      expect(deps.audit.record).toHaveBeenCalledWith({
        action: AuditAction.TOTP_RESET_BY_ADMIN,
        targetUserId: 'admin-1',
      });
    });

    it('records nothing when the reset fails', async () => {
      vi.mocked(deps.adminService.resetTotpFromServer).mockRejectedValue(
        new Error('not enabled'),
      );

      await expect(
        runAdminCommand(['reset-totp', 'ada@example.com'], deps),
      ).rejects.toThrow('not enabled');
      expect(deps.audit.record).not.toHaveBeenCalled();
    });

    it('shows the usage without exactly one email', async () => {
      await expect(runAdminCommand(['reset-totp'], deps)).resolves.toEqual({
        ok: false,
        message: ADMIN_CLI_USAGE,
      });
      expect(deps.adminService.resetTotpFromServer).not.toHaveBeenCalled();
    });
  });

  it('shows the usage for an unknown command, and runs nothing', async () => {
    await expect(
      runAdminCommand(['delete-all', 'ada@example.com'], deps),
    ).resolves.toEqual({
      ok: false,
      message: ADMIN_CLI_USAGE,
    });
    expect(deps.adminService.resetTotpFromServer).not.toHaveBeenCalled();
    expect(deps.adminService.setSuperAdmin).not.toHaveBeenCalled();
    expect(deps.adminService.createAdmin).not.toHaveBeenCalled();
  });

  it('lists the three commands in the usage', () => {
    expect(ADMIN_CLI_USAGE).toBe(
      [
        'Usage :',
        '  pnpm admin:create-super <email> <prénom> <nom>',
        '  pnpm admin:super <email> on|off',
        '  pnpm admin:reset-totp <email>',
      ].join('\n'),
    );
  });
});

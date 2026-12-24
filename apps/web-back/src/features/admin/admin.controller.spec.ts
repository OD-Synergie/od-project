import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AdminController } from './admin.controller';
import { throttleLimit } from '@od-project/nest-common';
import { SuperAdminGuard } from './guards/super-admin.guard';
import { AdminService } from '@features/admin/admin.service';
import { Role } from '@od-project/nest-users';

const mockAdmin = {
  id: 'admin-1',
  firstName: 'Alice',
  lastName: 'Admin',
  email: 'alice@example.com',
  role: Role.ADMIN,
  isBlocked: false,
  tokenVersion: 0,
  twoFactorEnabled: false,
  twoFactorMethod: 'EMAIL' as const,
  isSuperAdmin: false,
};
import { AuditAction, type AuditService } from '@od-project/nest-audit';
import type { Request } from 'express';

const auditReq = {
  ip: '203.0.113.7',
  cookies: {},
  headers: {},
} as unknown as Request;
const createAudit = () =>
  ({ record: vi.fn().mockResolvedValue(undefined) }) as unknown as AuditService;

describe('AdminController', () => {
  let controller: AdminController;
  let adminService: AdminService;
  let audit: AuditService;

  beforeEach(() => {
    adminService = {
      findAllAdmins: vi.fn(),
      createAdminBy: vi.fn(),
      unblockUser: vi.fn(),
      resetTotp: vi.fn(),
      revokeAdmin: vi.fn(),
      resendInvitation: vi.fn(),
    } as unknown as AdminService;

    audit = createAudit();
    controller = new AdminController(adminService, audit);
  });

  describe('getAllAdmins', () => {
    it('returns the list of admins', async () => {
      vi.mocked(adminService.findAllAdmins).mockResolvedValue([
        mockAdmin,
      ] as never);

      const result = await controller.getAllAdmins(mockAdmin);

      expect(adminService.findAllAdmins).toHaveBeenCalled();
      expect(result).toEqual({ admins: [mockAdmin] });
    });
  });

  describe('createAdmin', () => {
    it('creates a new admin and returns it', async () => {
      const created = { ...mockAdmin, id: 'admin-2' };
      vi.mocked(adminService.createAdminBy).mockResolvedValue(created as never);
      const input = {
        email: 'new@example.com',
        firstName: 'New',
        lastName: 'Admin',
      };

      const result = await controller.createAdmin(
        mockAdmin,
        { ...input, password: 'secret' },
        auditReq,
      );

      // Le mot de passe est celui de l'acteur, jamais transmis comme celui du nouvel admin.
      expect(adminService.createAdminBy).toHaveBeenCalledWith(
        'admin-1',
        'secret',
        input,
      );
      expect(result).toEqual({ admin: created });
    });
  });

  describe('unblockUser', () => {
    it('unblocks the target admin and returns the success message', async () => {
      vi.mocked(adminService.unblockUser).mockResolvedValue(undefined as never);

      const result = await controller.unblockUser(
        mockAdmin,
        'admin-2',
        auditReq,
      );

      expect(adminService.unblockUser).toHaveBeenCalledWith(
        mockAdmin,
        'admin-2',
      );
      expect(result).toEqual({ message: 'Compte débloqué avec succès' });
    });
  });

  describe('revokeAdmin', () => {
    it('revokes the admin and records ADMIN_REVOKED', async () => {
      vi.mocked(adminService.revokeAdmin).mockResolvedValue(undefined);

      const result = await controller.revokeAdmin(
        mockAdmin,
        'admin-2',
        { password: 'secret' },
        auditReq,
      );

      expect(adminService.revokeAdmin).toHaveBeenCalledWith(
        'admin-1',
        'admin-2',
        'secret',
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.ADMIN_REVOKED,
          actorUserId: 'admin-1',
          targetUserId: 'admin-2',
          ip: '203.0.113.7',
        }),
      );
      expect(result).toEqual({ message: 'Administrateur révoqué' });
    });

    it('records nothing when the service refuses', async () => {
      vi.mocked(adminService.revokeAdmin).mockRejectedValue(new Error('nope'));

      await expect(
        controller.revokeAdmin(
          mockAdmin,
          'admin-2',
          { password: 'secret' },
          auditReq,
        ),
      ).rejects.toThrow('nope');
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('super admin routes', () => {
    const guardsOf = (method: keyof AdminController): unknown[] =>
      Reflect.getMetadata(GUARDS_METADATA, AdminController.prototype[method]) ??
      [];

    it.each([
      'createAdmin',
      'resendInvitation',
      'revokeAdmin',
      'resetTotp',
    ] as const)('%s is reserved to super admins', (method) => {
      expect(guardsOf(method)).toContain(SuperAdminGuard);
    });

    it.each(['getAllAdmins', 'unblockUser'] as const)(
      '%s stays open to every admin',
      (method) => {
        expect(guardsOf(method)).not.toContain(SuperAdminGuard);
      },
    );
  });

  describe('actions confirmed by the password of the actor', () => {
    it.each(['createAdmin', 'revokeAdmin', 'resetTotp'] as const)(
      '%s is under the "auth" throttle',
      (method) => {
        const handler = AdminController.prototype[method];
        expect(Reflect.getMetadata('THROTTLER:LIMITglobal', handler)).toBe(
          throttleLimit('THROTTLE_AUTH_LIMIT'),
        );
        expect(Reflect.getMetadata('THROTTLER:TTLglobal', handler)).toBe(60000);
      },
    );
  });

  describe('audit trail', () => {
    it('records ADMIN_INVITATION_RESENT with actor and target', async () => {
      await expect(
        controller.resendInvitation(mockAdmin, 'admin-2', auditReq),
      ).resolves.toEqual({ message: 'Invitation renvoyée' });
      expect(adminService.resendInvitation).toHaveBeenCalledWith('admin-2');
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.ADMIN_INVITATION_RESENT,
          actorUserId: 'admin-1',
          targetUserId: 'admin-2',
          ip: '203.0.113.7',
        }),
      );
    });

    it('does not record ADMIN_INVITATION_RESENT when the service refuses', async () => {
      vi.mocked(adminService.resendInvitation).mockRejectedValue(
        new Error('quota'),
      );
      await expect(
        controller.resendInvitation(mockAdmin, 'admin-2', auditReq),
      ).rejects.toThrow('quota');
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('records ADMIN_CREATED with actor and the created admin as target', async () => {
      vi.mocked(adminService.createAdminBy).mockResolvedValue({
        id: 'admin-9',
      } as never);
      await controller.createAdmin(
        mockAdmin,
        { password: 'secret' } as never,
        auditReq,
      );
      expect(audit.record).toHaveBeenCalledWith({
        action: AuditAction.ADMIN_CREATED,
        actorUserId: 'admin-1',
        targetUserId: 'admin-9',
        ip: '203.0.113.7',
        deviceId: undefined,
      });
    });

    it('records ACCOUNT_UNBLOCKED with actor and target', async () => {
      await controller.unblockUser(mockAdmin, 'admin-2', auditReq);
      expect(audit.record).toHaveBeenCalledWith({
        action: AuditAction.ACCOUNT_UNBLOCKED,
        actorUserId: 'admin-1',
        targetUserId: 'admin-2',
        ip: '203.0.113.7',
        deviceId: undefined,
      });
    });

    it('records TOTP_RESET_BY_ADMIN with actor and target', async () => {
      const result = await controller.resetTotp(
        mockAdmin,
        'admin-2',
        { password: 'secret' },
        auditReq,
      );

      expect(adminService.resetTotp).toHaveBeenCalledWith(
        'admin-1',
        'admin-2',
        'secret',
      );
      expect(result).toEqual({
        message: "Application d'authentification réinitialisée",
      });
      expect(audit.record).toHaveBeenCalledWith({
        action: AuditAction.TOTP_RESET_BY_ADMIN,
        actorUserId: 'admin-1',
        targetUserId: 'admin-2',
        ip: '203.0.113.7',
        deviceId: undefined,
      });
    });

    it('does not record TOTP_RESET_BY_ADMIN when the service throws', async () => {
      vi.mocked(adminService.resetTotp).mockRejectedValue(new Error('403'));
      await expect(
        controller.resetTotp(
          mockAdmin,
          'admin-1',
          { password: 'secret' },
          auditReq,
        ),
      ).rejects.toThrow('403');
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('does not record ACCOUNT_UNBLOCKED when the service throws', async () => {
      vi.mocked(adminService.unblockUser).mockRejectedValue(new Error('404'));
      await expect(
        controller.unblockUser(mockAdmin, 'admin-2', auditReq),
      ).rejects.toThrow('404');
      expect(audit.record).not.toHaveBeenCalled();
    });
  });
});

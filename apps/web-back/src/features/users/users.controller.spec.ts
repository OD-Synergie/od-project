import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { AccountDeletionService } from '@od-project/nest-auth';
import { UsersController } from './users.controller';
import { UsersService, Role } from '@od-project/nest-users';

const mockUser = {
  id: 'user-1',
  firstName: 'Bob',
  lastName: 'User',
  email: 'bob@example.com',
  role: Role.USER,
  isBlocked: false,
  tokenVersion: 0,
  twoFactorEnabled: false,
  twoFactorMethod: 'EMAIL' as const,
  isSuperAdmin: false,
};

const mockAdmin = { ...mockUser, id: 'admin-1', role: Role.ADMIN };
import { AuditAction, type AuditService } from '@od-project/nest-audit';
import type { Request } from 'express';

const auditReq = {
  ip: '203.0.113.7',
  cookies: {},
  headers: {},
} as unknown as Request;
const createAudit = () =>
  ({ record: vi.fn().mockResolvedValue(undefined) }) as unknown as AuditService;

describe('UsersController', () => {
  let controller: UsersController;
  let usersService: UsersService;
  let accountDeletion: AccountDeletionService;
  let audit: AuditService;

  beforeEach(() => {
    usersService = {
      listUsers: vi.fn(),
      updateRgpdConsent: vi.fn(),
    } as unknown as UsersService;

    accountDeletion = {
      delete: vi.fn().mockResolvedValue(undefined),
    } as unknown as AccountDeletionService;

    audit = createAudit();
    controller = new UsersController(usersService, accountDeletion, audit);
  });

  describe('listUsers', () => {
    it('returns the page without internal fields', async () => {
      vi.mocked(usersService.listUsers).mockResolvedValue({
        users: [mockUser],
        total: 51,
        page: 2,
        pageSize: 50,
      });

      const result = await controller.listUsers(mockAdmin, { page: 2 });

      const {
        tokenVersion: _internal,
        twoFactorEnabled: _setting,
        twoFactorMethod: _method,
        isSuperAdmin: _super,
        ...expected
      } = mockUser;
      expect(result).toEqual({
        users: [expected],
        total: 51,
        page: 2,
        pageSize: 50,
      });
      expect(usersService.listUsers).toHaveBeenCalledWith({ page: 2 });
    });

    it('searches an exact email, with the same public view', async () => {
      vi.mocked(usersService.listUsers).mockResolvedValue({
        users: [mockUser],
        total: 1,
        page: 1,
        pageSize: 50,
      });

      const result = await controller.searchUser({ email: 'bob@example.com' });

      expect(usersService.listUsers).toHaveBeenCalledWith({
        page: 1,
        email: 'bob@example.com',
      });
      expect(result.total).toBe(1);
      expect(result.users[0]).not.toHaveProperty('tokenVersion');
    });
  });

  describe('deleteUser', () => {
    const dto = { password: 'Secret123!' };

    it('hands the actor, the target and the password to the deletion service', async () => {
      await controller.deleteUser('user-1', mockAdmin, dto, auditReq);

      expect(accountDeletion.delete).toHaveBeenCalledWith({
        actor: mockAdmin,
        targetId: 'user-1',
        password: 'Secret123!',
      });
    });
  });

  describe('updateRgpdConsent', () => {
    it('updates the consent for the current user', async () => {
      vi.mocked(usersService.updateRgpdConsent).mockResolvedValue(
        undefined as never,
      );

      await controller.updateRgpdConsent(
        mockUser,
        {
          rgpdConsent: true,
        } as never,
        auditReq,
      );

      expect(usersService.updateRgpdConsent).toHaveBeenCalledWith(
        'user-1',
        true,
      );
    });
  });

  describe('audit trail', () => {
    const dto = { password: 'Secret123!' };

    it('records ACCOUNT_DELETED with actor and target after a successful deletion', async () => {
      await controller.deleteUser('user-1', mockAdmin, dto, auditReq);
      expect(audit.record).toHaveBeenCalledWith({
        action: AuditAction.ACCOUNT_DELETED,
        actorUserId: 'admin-1',
        targetUserId: 'user-1',
        ip: '203.0.113.7',
        deviceId: undefined,
      });
    });

    it('records nothing when the deletion is refused', async () => {
      vi.mocked(accountDeletion.delete).mockRejectedValue(
        new ForbiddenException(),
      );
      await expect(
        controller.deleteUser('other-id', mockUser, dto, auditReq),
      ).rejects.toThrow(ForbiddenException);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('records RGPD_CONSENT_UPDATED with the actor', async () => {
      await controller.updateRgpdConsent(
        mockUser,
        { rgpdConsent: true } as never,
        auditReq,
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.RGPD_CONSENT_UPDATED,
          actorUserId: 'user-1',
        }),
      );
    });
  });
});

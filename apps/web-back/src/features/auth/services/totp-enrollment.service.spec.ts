import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SecurityNoticeKind } from '@od-project/nest-audit';
import { UserNotFoundException } from '@od-project/nest-users';
import { TotpEnrollmentService } from './totp-enrollment.service';

const admin = { id: 'admin-1', email: 'alice@example.com' };
const enrollment = { secret: 'SECRET', otpauthUri: 'otpauth://totp/x' };
const users = { findUserById: vi.fn() };
const confirmation = { assert: vi.fn() };
const totp = {
  startEnrollment: vi.fn(),
  confirmEnrollment: vi.fn(),
  startReplacement: vi.fn(),
  confirmReplacement: vi.fn(),
};
const trustedDevices = { revokeAll: vi.fn() };
const notifier = { notify: vi.fn() };

describe('TotpEnrollmentService', () => {
  const service = new TotpEnrollmentService(
    users as never,
    confirmation as never,
    totp as never,
    trustedDevices as never,
    notifier as never,
  );
  const starts = {
    enrollment: () => service.startEnrollment('admin-1', 'pwd'),
    replacement: () => service.startReplacement('admin-1', 'pwd', '111111'),
  };

  beforeEach(() => {
    vi.resetAllMocks();
    users.findUserById.mockResolvedValue(admin);
    totp.startEnrollment.mockResolvedValue(enrollment);
    totp.startReplacement.mockResolvedValue(enrollment);
  });

  it('gives a new secret once the password is confirmed', async () => {
    await expect(starts.enrollment()).resolves.toEqual(enrollment);
    expect(confirmation.assert).toHaveBeenCalledWith('admin-1', 'pwd');
    expect(totp.startEnrollment).toHaveBeenCalledWith(admin);
  });

  it('asks the code of the CURRENT app to replace it', async () => {
    await expect(starts.replacement()).resolves.toEqual(enrollment);
    expect(confirmation.assert).toHaveBeenCalledWith('admin-1', 'pwd');
    expect(totp.startReplacement).toHaveBeenCalledWith(admin, '111111');
  });

  it.each(['enrollment', 'replacement'] as const)(
    '%s: no secret for a wrong password or a missing account',
    async (step) => {
      confirmation.assert.mockRejectedValueOnce(new Error('INVALID_PASSWORD'));
      await expect(starts[step]()).rejects.toThrow('INVALID_PASSWORD');

      users.findUserById.mockResolvedValue(null);
      await expect(starts[step]()).rejects.toBeInstanceOf(
        UserNotFoundException,
      );
      expect(totp.startEnrollment).not.toHaveBeenCalled();
      expect(totp.startReplacement).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['confirmEnrollment', SecurityNoticeKind.TOTP_ENABLED],
    ['confirmReplacement', SecurityNoticeKind.TOTP_REPLACED],
  ] as const)(
    '%s: drops the trusted devices and warns the owner',
    async (method, kind) => {
      await service[method]('admin-1', '222222');

      expect(totp[method]).toHaveBeenCalledWith('admin-1', '222222');
      expect(trustedDevices.revokeAll).toHaveBeenCalledWith('admin-1');
      expect(notifier.notify).toHaveBeenCalledWith(admin, kind);
    },
  );

  it.each(['confirmEnrollment', 'confirmReplacement'] as const)(
    '%s: a wrong code changes nothing',
    async (method) => {
      totp[method].mockRejectedValue(new Error('wrong'));

      await expect(service[method]('admin-1', '0')).rejects.toThrow('wrong');
      expect(trustedDevices.revokeAll).not.toHaveBeenCalled();
      expect(notifier.notify).not.toHaveBeenCalled();
    },
  );

  it('warns nobody when the account disappeared meanwhile', async () => {
    users.findUserById.mockResolvedValue(null);

    await service.confirmEnrollment('admin-1', '222222');

    expect(trustedDevices.revokeAll).toHaveBeenCalledWith('admin-1');
    expect(notifier.notify).not.toHaveBeenCalled();
  });
});

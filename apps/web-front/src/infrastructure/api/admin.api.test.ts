import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./axios', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

import { api } from './axios';
import {
  getAllAdmins,
  createAdmin,
  unblockUser,
  resendAdminInvitation,
  resetAdminTotp,
  revokeAdmin,
} from './admin.api';

const mockApi = api as unknown as {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
  patch: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  mockApi.get.mockReset();
  mockApi.post.mockReset();
  mockApi.patch.mockReset();
});

describe('admin.api', () => {
  it('resendAdminInvitation posts to the invitation of the given admin', async () => {
    mockApi.post.mockResolvedValue({ data: {} });

    await expect(resendAdminInvitation('admin-2')).resolves.toBeUndefined();
    expect(mockApi.post).toHaveBeenCalledWith(
      '/admin/users/admin-2/invitation',
    );
  });

  it('revokeAdmin deletes the account of the given admin', async () => {
    mockApi.delete.mockResolvedValue({ data: {} });
    await revokeAdmin('a3', 'secret');
    expect(mockApi.delete).toHaveBeenCalledWith('/admin/users/a3', {
      data: { password: 'secret' },
    });
  });

  it('resetAdminTotp deletes the app of the given admin', async () => {
    mockApi.delete.mockResolvedValue({ data: {} });
    await resetAdminTotp('a3', 'secret');
    expect(mockApi.delete).toHaveBeenCalledWith('/admin/users/a3/totp', {
      data: { password: 'secret' },
    });
  });

  it('getAllAdmins returns the unwrapped admins array', async () => {
    mockApi.get.mockResolvedValue({ data: { admins: [{ id: 'a1' }] } });

    await expect(getAllAdmins()).resolves.toEqual([{ id: 'a1' }]);
    expect(mockApi.get).toHaveBeenCalledWith('/admin/users');
  });

  it('createAdmin posts the new admin with the password of the acting admin', async () => {
    const input = { firstName: 'A', lastName: 'B', email: 'a@b.c' };
    mockApi.post.mockResolvedValue({ data: { admin: { id: 'a2' } } });

    await expect(createAdmin(input, 'secret')).resolves.toEqual({ id: 'a2' });
    expect(mockApi.post).toHaveBeenCalledWith('/admin/users', {
      ...input,
      password: 'secret',
    });
  });

  it('unblockUser patches the unblock endpoint', async () => {
    mockApi.patch.mockResolvedValue({ data: {} });
    await unblockUser('a1');
    expect(mockApi.patch).toHaveBeenCalledWith('/admin/users/a1/unblock');
  });
});

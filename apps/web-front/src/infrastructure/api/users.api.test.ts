import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./axios', () => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn(), patch: vi.fn() },
}));

import { api } from './axios';
import {
  getUsers,
  deleteUser,
  getMyInfos,
  updateRgpdConsent,
} from './users.api';

const mockApi = api as unknown as {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
  patch: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  mockApi.get.mockReset();
  mockApi.post.mockReset();
  mockApi.delete.mockReset();
  mockApi.patch.mockReset();
});

describe('users.api', () => {
  it('getUsers returns the requested page', async () => {
    const result = { users: [{ id: 'u1' }], total: 51, page: 2, pageSize: 50 };
    mockApi.get.mockResolvedValue({ data: result });

    await expect(getUsers({ page: 2 })).resolves.toEqual(result);
    expect(mockApi.get).toHaveBeenCalledWith('/users', { params: { page: 2 } });
  });

  it('getUsers searches an email in the body, never in the URL', async () => {
    const result = { users: [], total: 0, page: 1, pageSize: 50 };
    mockApi.post.mockResolvedValue({ data: result });

    await expect(getUsers({ page: 1, email: 'a@b.c' })).resolves.toEqual(
      result,
    );
    expect(mockApi.post).toHaveBeenCalledWith('/users/search', {
      email: 'a@b.c',
    });
    expect(mockApi.get).not.toHaveBeenCalled();
  });

  it('deleteUser targets the user-scoped endpoint', async () => {
    mockApi.delete.mockResolvedValue({ data: {} });
    await deleteUser('u1', 'Secret123!');
    expect(mockApi.delete).toHaveBeenCalledWith('/users/u1', {
      data: { password: 'Secret123!' },
    });
  });

  it('getMyInfos wraps the result of getMe (GET /auth/me)', async () => {
    mockApi.get.mockResolvedValue({ data: { user: { id: 'me' } } });

    await expect(getMyInfos()).resolves.toEqual({ user: { id: 'me' } });
    expect(mockApi.get).toHaveBeenCalledWith('/auth/me');
  });

  it('updateRgpdConsent patches the consent flag', async () => {
    mockApi.patch.mockResolvedValue({ data: {} });
    await updateRgpdConsent(true);
    expect(mockApi.patch).toHaveBeenCalledWith('/users/me/rgpd-consent', {
      rgpdConsent: true,
    });
  });
});

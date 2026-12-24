import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./axios', () => ({
  api: { get: vi.fn() },
}));

import { api } from './axios';
import { fetchCsrfToken } from './csrf.api';

const mockApi = api as unknown as { get: ReturnType<typeof vi.fn> };

beforeEach(() => mockApi.get.mockReset());

describe('csrf.api', () => {
  it('fetchCsrfToken returns the unwrapped token from /csrf-token', async () => {
    mockApi.get.mockResolvedValue({ data: { token: 'csrf-xyz' } });

    await expect(fetchCsrfToken()).resolves.toBe('csrf-xyz');
    expect(mockApi.get).toHaveBeenCalledWith('/csrf-token');
  });
});

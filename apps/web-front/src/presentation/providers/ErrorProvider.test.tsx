import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const navigate = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: navigate }),
}));

import { ErrorProvider } from './ErrorProvider';
import { useError } from '@hooks/useError';
import { readFlashError } from '@/lib/flashError';

beforeEach(() => {
  navigate.mockReset();
  sessionStorage.clear();
});

describe('ErrorProvider', () => {
  it('handleError stores the message and navigates to /error without it in the URL', () => {
    const { result } = renderHook(() => useError(), { wrapper: ErrorProvider });

    result.current.handleError('Boom happened');

    expect(readFlashError()).toBe('Boom happened');
    expect(navigate).toHaveBeenCalledWith('/error');
  });
});

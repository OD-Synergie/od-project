import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useError } from './useError';
import { ErrorContext } from '@providers/ErrorProvider';

describe('useError', () => {
  it('returns the error context when inside an ErrorProvider', () => {
    const value = { handleError: () => {} };
    const { result } = renderHook(() => useError(), {
      wrapper: ({ children }) => (
        <ErrorContext.Provider value={value}>{children}</ErrorContext.Provider>
      ),
    });
    expect(result.current).toBe(value);
  });

  it('throws when used outside an ErrorProvider', () => {
    expect(() => renderHook(() => useError())).toThrow(
      'useError must be used within an ErrorProvider',
    );
  });
});

import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useSidebar } from './useSidebar';
import { SidebarContext } from '@providers/SidebarProvider';

describe('useSidebar', () => {
  it('returns the sidebar context when inside a SidebarProvider', () => {
    const value = { isOpen: true, toggleSidebar: () => {} };
    const { result } = renderHook(() => useSidebar(), {
      wrapper: ({ children }) => (
        <SidebarContext.Provider value={value}>
          {children}
        </SidebarContext.Provider>
      ),
    });
    expect(result.current).toBe(value);
  });

  it('throws when used outside a SidebarProvider', () => {
    expect(() => renderHook(() => useSidebar())).toThrow(
      'useSidebar doit être utilisé dans un SidebarProvider',
    );
  });
});

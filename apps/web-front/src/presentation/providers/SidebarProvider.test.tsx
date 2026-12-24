import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { SidebarProvider } from './SidebarProvider';
import { useSidebar } from '@hooks/useSidebar';

describe('SidebarProvider', () => {
  it('starts open by default', () => {
    const { result } = renderHook(() => useSidebar(), {
      wrapper: SidebarProvider,
    });
    expect(result.current.isOpen).toBe(true);
  });

  it('toggles the open state', () => {
    const { result } = renderHook(() => useSidebar(), {
      wrapper: SidebarProvider,
    });

    act(() => result.current.toggleSidebar());
    expect(result.current.isOpen).toBe(false);

    act(() => result.current.toggleSidebar());
    expect(result.current.isOpen).toBe(true);
  });
});

import { useContext } from 'react';
import { SidebarContext } from '@providers/SidebarProvider';

export function useSidebar() {
  const context = useContext(SidebarContext);
  if (!context) {
    throw new Error('useSidebar doit être utilisé dans un SidebarProvider');
  }
  return context;
}

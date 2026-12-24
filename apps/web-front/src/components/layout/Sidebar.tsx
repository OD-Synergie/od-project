'use client';

import { useRouter, usePathname } from 'next/navigation';
import { useSidebar } from '@hooks/useSidebar';
import { useAuth } from '@hooks/useAuth';
import { Role } from '@typings/auth';
import { Separator } from '@/components/ui/separator';
import { Menu, Home, User, ChevronLeft, Users, Contact } from 'lucide-react';

export const SIDEBAR_WIDTH = '14rem';

export function Sidebar() {
  const { isOpen, toggleSidebar } = useSidebar();
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useAuth();

  const userMenuItems = [
    { text: 'Home', icon: <Home className="h-5 w-5" />, path: '/home' },
    {
      text: 'Mes infos',
      icon: <User className="h-5 w-5" />,
      path: '/user-infos',
    },
  ];

  const adminMenuItems = [
    {
      text: 'Administrateurs',
      icon: <Users className="h-5 w-5" />,
      path: '/admin',
    },
    {
      text: 'Utilisateurs',
      icon: <Contact className="h-5 w-5" />,
      path: '/admin/users',
    },
  ];

  const menuItems = user?.role === Role.ADMIN ? adminMenuItems : userMenuItems;

  return (
    <>
      {/* Burger button when sidebar is collapsed */}
      {!isOpen && (
        <button
          onClick={toggleSidebar}
          className="fixed top-[4.25rem] left-4 z-50 w-12 h-12 flex items-center justify-center rounded-md bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer border-none"
          data-testid="sidebar-burger-button"
        >
          <Menu className="h-5 w-5" />
        </button>
      )}

      {/* Sidebar drawer */}
      <div
        className={`fixed top-16 left-0 h-[calc(100vh-4rem-3.5rem)] bg-background border-r z-40 transition-transform duration-300 ${isOpen ? 'translate-x-0' : '-translate-x-full'}`}
        style={{ width: SIDEBAR_WIDTH }}
        data-testid="sidebar-drawer"
      >
        {/* Header with close button */}
        <div className="flex justify-end p-2">
          <button
            onClick={toggleSidebar}
            className="p-2 rounded-md hover:bg-accent cursor-pointer bg-transparent border-none"
            data-testid="sidebar-close-button"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        </div>
        <Separator />

        {/* Menu items */}
        <nav data-testid="sidebar-menu">
          {menuItems.map((item) => {
            const isActive = pathname === item.path;
            return (
              <button
                key={item.text}
                onClick={() => router.push(item.path)}
                className={`flex items-center gap-3 w-full px-4 py-3 text-sm text-left bg-transparent border-none cursor-pointer transition-colors ${isActive ? 'bg-primary/10 text-primary font-medium' : 'hover:bg-accent'}`}
                data-testid={`sidebar-menu-item-${item.text.toLowerCase().replace(/\s+/g, '-')}`}
              >
                <span className={isActive ? 'text-primary' : ''}>
                  {item.icon}
                </span>
                {item.text}
              </button>
            );
          })}
        </nav>
      </div>
    </>
  );
}

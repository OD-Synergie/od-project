'use client';

import { useState, useRef, useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useAuth } from '@hooks/useAuth';
import { Role } from '@typings/auth';
import { Home, User, Users, MoreVertical, LogOut, Contact } from 'lucide-react';

export function BottomNavigation() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node))
        setMenuOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout();
    router.push('/login');
  };

  const userMenuItems = [
    { text: 'Home', icon: <Home className="h-5 w-5" />, path: '/home' },
    {
      text: 'Mes infos',
      icon: <User className="h-5 w-5" />,
      path: '/user-infos',
    },
  ];

  const adminMenuItems = [
    { text: 'Admins', icon: <Users className="h-5 w-5" />, path: '/admin' },
    {
      text: 'Utilisateurs',
      icon: <Contact className="h-5 w-5" />,
      path: '/admin/users',
    },
  ];

  const menuItems = user?.role === Role.ADMIN ? adminMenuItems : userMenuItems;

  return (
    <>
      <nav
        className="fixed bottom-0 left-0 right-0 z-50 h-14 flex md:hidden items-center justify-around border-t bg-background shadow-[0_-2px_4px_rgba(0,0,0,0.1)]"
        data-testid="bottom-navigation"
      >
        {menuItems.map((item) => {
          const isActive = pathname === item.path;
          return (
            <button
              key={item.path}
              onClick={() => router.push(item.path)}
              className={`flex flex-col items-center gap-0.5 bg-transparent border-none cursor-pointer px-3 py-1 ${isActive ? 'text-primary' : 'text-muted-foreground'}`}
              data-testid={`bottom-nav-${item.text.toLowerCase().replace(/\s+/g, '-')}`}
            >
              {item.icon}
              <span className="text-[10px]">{item.text}</span>
            </button>
          );
        })}

        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setMenuOpen(!menuOpen)}
            className="flex flex-col items-center gap-0.5 bg-transparent border-none cursor-pointer px-3 py-1 text-muted-foreground"
            data-testid="bottom-nav-menu"
          >
            <MoreVertical className="h-5 w-5" />
            <span className="text-[10px]">Menu</span>
          </button>

          {menuOpen && (
            <div
              className="absolute bottom-full right-0 mb-2 bg-background rounded-md shadow-lg border z-50 min-w-[180px]"
              data-testid="bottom-nav-menu-dropdown"
            >
              <button
                onClick={handleLogout}
                className="flex items-center gap-2 w-full px-3 py-2 text-sm hover:bg-accent text-left bg-transparent border-none cursor-pointer"
                data-testid="bottom-nav-logout"
              >
                <LogOut className="h-4 w-4" />
                Déconnexion
              </button>
            </div>
          )}
        </div>
      </nav>
    </>
  );
}

'use client';

import { useAuth } from '@hooks/useAuth';
import { useRouter } from 'next/navigation';
import { Role } from '@typings/auth';
import { Button } from '@/components/ui/button';

export function Header() {
  const { isAuthenticated, loading, logout, user } = useAuth();
  const router = useRouter();
  const isAdmin = user?.role === Role.ADMIN;

  const handleHomeClick = () => {
    if (!isAuthenticated) {
      router.push('/');
    } else if (isAdmin) {
      router.push('/admin');
    } else {
      router.push('/home');
    }
  };

  return (
    <header
      className="h-16 bg-primary text-primary-foreground flex items-center justify-between px-4 sm:px-6"
      data-testid="app-header"
    >
      <button
        onClick={handleHomeClick}
        className="text-inherit font-semibold text-lg hover:opacity-80 bg-transparent border-none cursor-pointer"
        data-testid="home-button"
      >
        OD Project
      </button>

      {/* Desktop : déconnexion (authentifié uniquement) */}
      {isAuthenticated && (
        <div
          className="hidden md:flex gap-2 items-center"
          data-testid="desktop-actions"
        >
          <Button
            variant="ghost"
            className="text-inherit hover:bg-white/10"
            onClick={() => {
              logout();
              router.push('/login');
            }}
            data-testid="logout-button"
          >
            Déconnexion
          </Button>
        </div>
      )}

      {/* Visiteur : accès à la connexion et à l'inscription (toutes largeurs).
          Masqué pendant la résolution de /me pour ne pas les montrer à un
          utilisateur déjà connecté. */}
      {!isAuthenticated && !loading && (
        <div className="flex gap-2 items-center" data-testid="visitor-actions">
          <Button
            variant="ghost"
            size="sm"
            className="text-inherit hover:bg-white/10"
            onClick={() => router.push('/login')}
            data-testid="header-login-button"
          >
            Connexion
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => router.push('/signup')}
            data-testid="header-signup-button"
          >
            Inscription
          </Button>
        </div>
      )}
    </header>
  );
}

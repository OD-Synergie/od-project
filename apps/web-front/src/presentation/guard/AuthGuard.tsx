'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Role, type UserProfile } from '@typings/auth';

export const TOTP_SETUP_PATH = '/totp-setup';

/**
 * Page où l'utilisateur doit être, `null` s'il est déjà au bon endroit : un
 * administrateur sans application d'authentification ne quitte pas
 * `/totp-setup` ; cette page ne sert plus une fois l'application activée.
 */
export function requiredPath(
  user: UserProfile | null,
  pathname: string,
): string | null {
  const mustEnroll = user?.totpEnrollmentRequired === true;
  const onSetup = pathname === TOTP_SETUP_PATH;
  if (mustEnroll && !onSetup) return TOTP_SETUP_PATH;
  if (!mustEnroll && onSetup) {
    // Stryker disable next-line OptionalChaining: appelée seulement pour un utilisateur connecté (user non nul)
    return user?.role === Role.ADMIN ? '/admin' : '/home';
  }
  return null;
}

function Spinner() {
  return (
    <div className="flex items-center justify-center min-h-screen">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
    </div>
  );
}

/** Serveur injoignable : la session est peut-être valide, on ne déconnecte pas. */
function SessionUnavailable({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-4 min-h-screen p-4 text-center"
      role="alert"
      data-testid="session-unavailable"
    >
      <p>Le service est momentanément indisponible.</p>
      <Button onClick={onRetry} data-testid="session-retry-button">
        Réessayer
      </Button>
    </div>
  );
}

export function AuthGuard({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, loading, unavailable, refresh } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const redirect = isAuthenticated ? requiredPath(user, pathname) : null;

  useEffect(() => {
    if (loading || unavailable) return;
    if (!isAuthenticated) router.push('/login');
    else if (redirect) router.replace(redirect);
  }, [isAuthenticated, loading, unavailable, redirect, router]);

  if (loading || redirect) return <Spinner />;
  if (unavailable) return <SessionUnavailable onRetry={() => void refresh()} />;
  return isAuthenticated ? <>{children}</> : null;
}

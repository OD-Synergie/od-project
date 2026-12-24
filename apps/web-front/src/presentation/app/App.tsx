'use client';

import type { ReactNode } from 'react';
import { Header } from '@layout/Header';
import { Footer } from '@layout/Footer';
import { Sidebar, SIDEBAR_WIDTH } from '@layout/Sidebar';
import { BottomNavigation } from '@layout/BottomNavigation';
import { AppProviders } from '@providers/AppProviders';
import { ErrorBoundary } from '@components/ErrorBoundary';
import RgpdModal from '@components/RgpdModal';
import { useAuth } from '@hooks/useAuth';
import { SidebarProvider } from '@providers/SidebarProvider';
import { useSidebar } from '@hooks/useSidebar';
import { useIsDesktop, useIsTablet } from '@hooks/useMediaQuery';

function AppLayout({ children }: { children: ReactNode }) {
  const { isAuthenticated, loading } = useAuth();
  const { isOpen } = useSidebar();
  const isTablet = useIsTablet(); // md (768px+) : Header, Footer
  const isDesktop = useIsDesktop(); // lg (1024px+) : Sidebar
  // Header : dès md pour tous ; en dessous, pour les visiteurs seulement (boutons
  // Login/Signup). Un utilisateur connecté y a la BottomNavigation.
  const showHeader = isTablet || (!loading && !isAuthenticated);

  return (
    <>
      <div className="flex flex-col min-h-screen">
        {showHeader && <Header />}
        <div className="flex flex-1 relative">
          {isAuthenticated && isDesktop && <Sidebar />}
          <main
            className="flex-1 box-border transition-[margin-left] duration-300 ease-in-out"
            style={{
              marginLeft:
                isAuthenticated && isDesktop && isOpen ? SIDEBAR_WIDTH : 0,
              paddingLeft:
                isAuthenticated && isDesktop && !isOpen ? '4.5rem' : 0,
              width:
                isAuthenticated && isDesktop && isOpen
                  ? `calc(100% - ${SIDEBAR_WIDTH})`
                  : '100%',
              paddingBottom: isAuthenticated && !isTablet ? '4rem' : 0,
            }}
          >
            {children}
          </main>
        </div>
        {isTablet && <Footer />}
      </div>
      {isAuthenticated && !isTablet && <BottomNavigation />}
    </>
  );
}

export function App({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary>
      <AppProviders>
        <SidebarProvider>
          <AppLayout>{children}</AppLayout>
        </SidebarProvider>
        <RgpdModal />
      </AppProviders>
    </ErrorBoundary>
  );
}

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const auth = { isAuthenticated: false, loading: false };
const media = { tablet: true, desktop: true };

vi.mock('@hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@hooks/useSidebar', () => ({ useSidebar: () => ({ isOpen: true }) }));
vi.mock('@hooks/useMediaQuery', () => ({
  useIsTablet: () => media.tablet,
  useIsDesktop: () => media.desktop,
}));
vi.mock('@layout/Header', () => ({
  Header: () => <div data-testid="header" />,
}));
vi.mock('@layout/Footer', () => ({
  Footer: () => <div data-testid="footer" />,
}));
vi.mock('@layout/Sidebar', () => ({
  Sidebar: () => <div data-testid="sidebar" />,
  SIDEBAR_WIDTH: '240px',
}));
vi.mock('@layout/BottomNavigation', () => ({
  BottomNavigation: () => <div data-testid="bottom-navigation" />,
}));
vi.mock('@providers/AppProviders', () => ({
  AppProviders: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock('@providers/SidebarProvider', () => ({
  SidebarProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock('@components/ErrorBoundary', () => ({
  ErrorBoundary: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock('@components/RgpdModal', () => ({ default: () => null }));

import { App } from './App';

beforeEach(() => {
  auth.isAuthenticated = false;
  auth.loading = false;
  media.tablet = true;
  media.desktop = true;
});

describe('App — Header visibility', () => {
  it('shows the header and footer for a visitor on tablet and above', () => {
    render(<App>content</App>);
    expect(screen.getByTestId('header')).toBeInTheDocument();
    expect(screen.getByTestId('footer')).toBeInTheDocument();
  });

  it('shows the header for a visitor on mobile, without footer', () => {
    media.tablet = false;
    media.desktop = false;
    render(<App>content</App>);
    expect(screen.getByTestId('header')).toBeInTheDocument();
    expect(screen.queryByTestId('footer')).not.toBeInTheDocument();
    expect(screen.queryByTestId('bottom-navigation')).not.toBeInTheDocument();
  });

  it('hides the header on mobile while the session is loading', () => {
    media.tablet = false;
    media.desktop = false;
    auth.loading = true;
    render(<App>content</App>);
    expect(screen.queryByTestId('header')).not.toBeInTheDocument();
  });

  it('shows the bottom navigation instead of the header for a user on mobile', () => {
    media.tablet = false;
    media.desktop = false;
    auth.isAuthenticated = true;
    render(<App>content</App>);
    expect(screen.queryByTestId('header')).not.toBeInTheDocument();
    expect(screen.getByTestId('bottom-navigation')).toBeInTheDocument();
  });

  it('shows the header and the sidebar for a user on desktop', () => {
    auth.isAuthenticated = true;
    render(<App>content</App>);
    expect(screen.getByTestId('header')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar')).toBeInTheDocument();
  });
});

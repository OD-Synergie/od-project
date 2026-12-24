import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Role, type UserProfile } from '@typings/auth';

const navigate = vi.fn();
const replace = vi.fn();
let pathname = '/admin';
const authState: {
  isAuthenticated: boolean;
  loading: boolean;
  unavailable: boolean;
  refresh: ReturnType<typeof vi.fn>;
  user: Partial<UserProfile> | null;
} = {
  isAuthenticated: false,
  loading: false,
  unavailable: false,
  refresh: vi.fn(),
  user: null,
};
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: navigate, replace }),
  usePathname: () => pathname,
}));
vi.mock('@hooks/useAuth', () => ({ useAuth: () => authState }));

import { AuthGuard, requiredPath } from './AuthGuard';

// L'AuthGuard Next enveloppe `children` (au lieu de l'<Outlet> react-router).
const Protected = () => (
  <AuthGuard>
    <div data-testid="outlet" />
  </AuthGuard>
);

const admin = (totpEnrollmentRequired: boolean) =>
  ({ id: 'a1', role: Role.ADMIN, totpEnrollmentRequired }) as UserProfile;

beforeEach(() => {
  navigate.mockReset();
  replace.mockReset();
  pathname = '/admin';
  authState.isAuthenticated = false;
  authState.loading = false;
  authState.unavailable = false;
  authState.refresh.mockReset();
  authState.user = null;
});

describe('AuthGuard', () => {
  it('offers to retry when the session cannot be checked, without logging out', () => {
    authState.unavailable = true;
    render(<Protected />);

    expect(screen.queryByTestId('outlet')).not.toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('session-retry-button'));
    expect(authState.refresh).toHaveBeenCalled();
  });

  it('shows a spinner while auth is loading (no redirect, no outlet)', () => {
    authState.loading = true;
    const { container } = render(<Protected />);

    expect(container.querySelector('.animate-spin')).toBeInTheDocument();
    expect(screen.queryByTestId('outlet')).not.toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('redirects once the session check ends, not only at mount', async () => {
    authState.loading = true;
    const { rerender } = render(<Protected />);
    expect(navigate).not.toHaveBeenCalled();

    authState.loading = false;
    rerender(<Protected />);

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/login'));
  });

  it('redirects home and renders nothing when not authenticated', async () => {
    render(<Protected />);

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/login'));
    expect(screen.queryByTestId('outlet')).not.toBeInTheDocument();
  });

  it('renders the protected Outlet when authenticated', () => {
    authState.isAuthenticated = true;
    authState.user = admin(false);
    render(<Protected />);

    expect(screen.getByTestId('outlet')).toBeInTheDocument();
    expect(navigate).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it('sends an admin without an app to /totp-setup, without rendering the page', async () => {
    authState.isAuthenticated = true;
    authState.user = admin(true);
    render(<Protected />);

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/totp-setup'));
    expect(screen.queryByTestId('outlet')).not.toBeInTheDocument();
  });

  it('renders /totp-setup for an admin who must enroll', () => {
    pathname = '/totp-setup';
    authState.isAuthenticated = true;
    authState.user = admin(true);
    render(<Protected />);

    expect(screen.getByTestId('outlet')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('requiredPath', () => {
  it('keeps an admin without an app on /totp-setup', () => {
    expect(requiredPath(admin(true), '/user-infos')).toBe('/totp-setup');
    expect(requiredPath(admin(true), '/totp-setup')).toBeNull();
  });

  it('sends away from /totp-setup once the app is enabled', () => {
    expect(requiredPath(admin(false), '/totp-setup')).toBe('/admin');
    expect(
      requiredPath({ id: 'u1', role: Role.USER } as UserProfile, '/totp-setup'),
    ).toBe('/home');
  });

  it('lets everyone else stay where they are', () => {
    expect(requiredPath(admin(false), '/admin')).toBeNull();
    expect(
      requiredPath({ id: 'u1', role: Role.USER } as UserProfile, '/home'),
    ).toBeNull();
    expect(requiredPath(null, '/admin')).toBeNull();
  });
});

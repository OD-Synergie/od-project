import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const navigate = vi.fn();
const auth: {
  isAuthenticated: boolean;
  loading: boolean;
  logout: ReturnType<typeof vi.fn>;
  user: { role: unknown } | null;
} = {
  isAuthenticated: false,
  loading: false,
  logout: vi.fn(),
  user: null,
};
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: navigate }) }));
vi.mock('@hooks/useAuth', () => ({ useAuth: () => auth }));

import { Header } from './Header';
import { Role } from '@typings/auth';

beforeEach(() => {
  navigate.mockReset();
  auth.isAuthenticated = false;
  auth.loading = false;
  auth.logout = vi.fn();
  auth.user = null;
});

describe('Header — unauthenticated', () => {
  it('home button goes to the landing page', () => {
    render(<Header />);
    fireEvent.click(screen.getByTestId('home-button'));
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('shows login and signup buttons that navigate to their page', () => {
    render(<Header />);
    expect(screen.getByTestId('visitor-actions')).toBeInTheDocument();
    expect(screen.getByTestId('header-login-button')).toHaveTextContent(
      'Connexion',
    );
    expect(screen.getByTestId('header-signup-button')).toHaveTextContent(
      'Inscription',
    );

    fireEvent.click(screen.getByTestId('header-login-button'));
    expect(navigate).toHaveBeenCalledWith('/login');

    fireEvent.click(screen.getByTestId('header-signup-button'));
    expect(navigate).toHaveBeenCalledWith('/signup');
  });

  it('hides the login and signup buttons while the session is loading', () => {
    auth.loading = true;
    render(<Header />);
    expect(screen.queryByTestId('visitor-actions')).not.toBeInTheDocument();
    expect(screen.queryByTestId('header-login-button')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('header-signup-button'),
    ).not.toBeInTheDocument();
  });
});

describe('Header — authenticated user', () => {
  beforeEach(() => {
    auth.isAuthenticated = true;
    auth.user = { role: Role.USER };
  });

  it('home button goes to /home for a regular user', () => {
    render(<Header />);
    fireEvent.click(screen.getByTestId('home-button'));
    expect(navigate).toHaveBeenCalledWith('/home');
  });

  it('logout calls logout and returns to landing', () => {
    render(<Header />);
    fireEvent.click(screen.getByTestId('logout-button'));
    expect(auth.logout).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/login');
  });

  it('does not show the login and signup buttons', () => {
    render(<Header />);
    expect(screen.queryByTestId('visitor-actions')).not.toBeInTheDocument();
  });
});

describe('Header — authenticated admin', () => {
  beforeEach(() => {
    auth.isAuthenticated = true;
    auth.user = { role: Role.ADMIN };
  });

  it('home button goes to /admin', () => {
    render(<Header />);
    fireEvent.click(screen.getByTestId('home-button'));
    expect(navigate).toHaveBeenCalledWith('/admin');
  });
});

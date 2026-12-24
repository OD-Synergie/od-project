import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const navigate = vi.fn();
const auth: {
  user: { role: unknown } | null;
  logout: ReturnType<typeof vi.fn>;
} = {
  user: null,
  logout: vi.fn(),
};
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: navigate }),
  usePathname: () => '/home',
}));
vi.mock('@hooks/useAuth', () => ({ useAuth: () => auth }));

import { BottomNavigation } from './BottomNavigation';
import { Role } from '@typings/auth';

beforeEach(() => {
  navigate.mockReset();
  auth.user = { role: Role.USER };
  auth.logout = vi.fn().mockResolvedValue(undefined);
});

describe('BottomNavigation — user', () => {
  it('shows user tabs and navigates on tap', () => {
    render(<BottomNavigation />);
    expect(screen.getByTestId('bottom-nav-home')).toBeInTheDocument();
    expect(screen.getByTestId('bottom-nav-mes-infos')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('bottom-nav-mes-infos'));
    expect(navigate).toHaveBeenCalledWith('/user-infos');
  });

  it('logs out from the menu and returns to landing', async () => {
    render(<BottomNavigation />);
    fireEvent.click(screen.getByTestId('bottom-nav-menu'));
    fireEvent.click(screen.getByTestId('bottom-nav-logout'));

    await waitFor(() => expect(auth.logout).toHaveBeenCalled());
    expect(navigate).toHaveBeenCalledWith('/login');
  });
});

describe('BottomNavigation — admin', () => {
  beforeEach(() => {
    auth.user = { role: Role.ADMIN };
  });

  it('shows the admin tab', () => {
    render(<BottomNavigation />);
    expect(screen.getByTestId('bottom-nav-admins')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('bottom-nav-utilisateurs'));
    expect(navigate).toHaveBeenCalledWith('/admin/users');
  });

  it('does not show the user tabs', () => {
    render(<BottomNavigation />);
    expect(screen.queryByTestId('bottom-nav-home')).not.toBeInTheDocument();
  });
});

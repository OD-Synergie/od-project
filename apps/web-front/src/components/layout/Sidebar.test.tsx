import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const navigate = vi.fn();
const sidebar: { isOpen: boolean; toggleSidebar: ReturnType<typeof vi.fn> } = {
  isOpen: true,
  toggleSidebar: vi.fn(),
};
const auth: { user: { role: unknown } | null } = { user: null };
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: navigate }),
  usePathname: () => '/home',
}));
vi.mock('@hooks/useSidebar', () => ({ useSidebar: () => sidebar }));
vi.mock('@hooks/useAuth', () => ({ useAuth: () => auth }));

import { Sidebar } from './Sidebar';
import { Role } from '@typings/auth';

beforeEach(() => {
  navigate.mockReset();
  sidebar.isOpen = true;
  sidebar.toggleSidebar = vi.fn();
  auth.user = { role: Role.USER };
});

describe('Sidebar — open/close', () => {
  it('shows the burger and toggles open when collapsed', () => {
    sidebar.isOpen = false;
    render(<Sidebar />);
    fireEvent.click(screen.getByTestId('sidebar-burger-button'));
    expect(sidebar.toggleSidebar).toHaveBeenCalled();
  });

  it('closes via the close button when open', () => {
    render(<Sidebar />);
    fireEvent.click(screen.getByTestId('sidebar-close-button'));
    expect(sidebar.toggleSidebar).toHaveBeenCalled();
  });
});

describe('Sidebar — role-based menu', () => {
  it('shows user items for a regular user and navigates on click', () => {
    render(<Sidebar />);
    expect(screen.getByTestId('sidebar-menu-item-home')).toBeInTheDocument();
    expect(
      screen.getByTestId('sidebar-menu-item-mes-infos'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('sidebar-menu-item-home'));
    expect(navigate).toHaveBeenCalledWith('/home');
  });

  it('shows the admin item for an admin', () => {
    auth.user = { role: Role.ADMIN };
    render(<Sidebar />);
    expect(
      screen.getByTestId('sidebar-menu-item-administrateurs'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('sidebar-menu-item-utilisateurs'));
    expect(navigate).toHaveBeenCalledWith('/admin/users');
    expect(
      screen.queryByTestId('sidebar-menu-item-home'),
    ).not.toBeInTheDocument();
  });
});

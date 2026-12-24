import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

vi.mock('@api/users.api', () => ({ getUsers: vi.fn() }));
vi.mock('@api/admin.api', () => ({ unblockUser: vi.fn() }));

import { getUsers } from '@api/users.api';
import { unblockUser } from '@api/admin.api';
import { UsersPage } from './UsersPage';
import { TestQueryProvider } from '../../../test/queryClient';
import { Role } from '@typings/auth';

const mockList = getUsers as unknown as ReturnType<typeof vi.fn>;

const mockUnblock = unblockUser as unknown as ReturnType<typeof vi.fn>;

const activeUser = {
  id: 'u1',
  firstName: 'Alice',
  lastName: 'User',
  email: 'alice@example.com',
  role: Role.USER,
  isBlocked: false,
};

const pageOf = (users: unknown[], total = users.length) => ({
  users,
  total,
  page: 1,
  pageSize: 50,
});

const renderPage = () =>
  render(
    <TestQueryProvider>
      <UsersPage />
    </TestQueryProvider>,
  );

beforeEach(() => {
  mockList.mockReset();
  mockUnblock.mockReset();
});

describe('UsersPage', () => {
  it('shows a spinner while the list loads', () => {
    mockList.mockReturnValue(new Promise(() => {}));
    const { container } = renderPage();
    expect(container.querySelector('.animate-spin')).toBeInTheDocument();
  });

  it('lists every account with its role and status', async () => {
    mockList.mockResolvedValue(
      pageOf([
        activeUser,
        { ...activeUser, id: 'u2', firstName: 'Bob', isBlocked: true },
      ]),
    );
    renderPage();

    expect(await screen.findByTestId('user-row-u1')).toHaveTextContent(
      'alice@example.com',
    );
    expect(screen.getByTestId('user-status-active')).toBeInTheDocument();
    expect(screen.getByTestId('user-status-blocked')).toBeInTheDocument();
  });

  it('shows each account as a card for mobile, with its own test ids', async () => {
    mockList.mockResolvedValue(
      pageOf([
        activeUser,
        { ...activeUser, id: 'u2', firstName: 'Bob', isBlocked: true },
      ]),
    );
    renderPage();

    const card = await screen.findByTestId('user-card-u1');
    expect(card).toHaveTextContent('alice@example.com');
    expect(card.parentElement).toHaveClass('md:hidden');
    expect(
      screen.getByTestId('users-table').closest('.md\\:block'),
    ).not.toBeNull();
    expect(screen.getByTestId('user-card-status-active')).toBeInTheDocument();
    expect(screen.getByTestId('user-card-status-blocked')).toBeInTheDocument();
    expect(
      screen.queryByTestId('unblock-user-card-u1'),
    ).not.toBeInTheDocument();
  });

  it('unblocks an account from its mobile card', async () => {
    mockList.mockResolvedValue(pageOf([{ ...activeUser, isBlocked: true }]));
    mockUnblock.mockResolvedValue(undefined);
    renderPage();

    fireEvent.click(await screen.findByTestId('unblock-user-card-u1'));

    await waitFor(() => expect(mockUnblock).toHaveBeenCalled());
    expect(mockUnblock.mock.calls[0][0]).toBe('u1');
  });

  it('unblocks an account and reloads the list', async () => {
    mockList.mockResolvedValue(pageOf([{ ...activeUser, isBlocked: true }]));
    mockUnblock.mockResolvedValue(undefined);
    renderPage();

    fireEvent.click(await screen.findByTestId('unblock-user-u1'));

    await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));
    expect(mockUnblock.mock.calls[0][0]).toBe('u1');
  });

  it('reports a failed unblock in the page', async () => {
    mockList.mockResolvedValue(pageOf([{ ...activeUser, isBlocked: true }]));
    mockUnblock.mockRejectedValue(new Error('boom'));
    renderPage();

    fireEvent.click(await screen.findByTestId('unblock-user-u1'));

    expect(
      await screen.findByTestId('users-unblock-error-alert'),
    ).toBeInTheDocument();
  });

  it('shows an empty state', async () => {
    mockList.mockResolvedValue(pageOf([]));
    renderPage();
    expect(await screen.findByTestId('users-empty')).toBeInTheDocument();
  });

  it('shows an error alert when the list fails to load', async () => {
    mockList.mockRejectedValue(new Error('boom'));
    renderPage();
    expect(await screen.findByTestId('users-error-alert')).toBeInTheDocument();
    expect(screen.queryByTestId('users-table')).not.toBeInTheDocument();
  });

  it('goes through the pages', async () => {
    mockList.mockResolvedValue(pageOf([activeUser], 51));
    renderPage();

    expect(await screen.findByTestId('users-pagination')).toHaveTextContent(
      'Page 1 sur 2 (51 comptes)',
    );
    expect(mockList).toHaveBeenLastCalledWith({ page: 1 });
    expect(screen.getByTestId('users-previous-page')).toBeDisabled();

    fireEvent.click(screen.getByTestId('users-next-page'));
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith({ page: 2 }));
    expect(screen.getByTestId('users-next-page')).toBeDisabled();

    fireEvent.click(screen.getByTestId('users-previous-page'));
    expect(screen.getByTestId('users-pagination')).toHaveTextContent('Page 1');
  });

  it('searches an exact email from the first page, then shows everyone again', async () => {
    mockList.mockResolvedValue(pageOf([activeUser], 51));
    renderPage();
    fireEvent.click(await screen.findByTestId('users-next-page'));

    const search = (value: string) => {
      fireEvent.change(screen.getByTestId('users-search-input'), {
        target: { value },
      });
      fireEvent.submit(screen.getByTestId('users-search-form'));
    };
    search(' alice@example.com ');
    await waitFor(() =>
      expect(mockList).toHaveBeenLastCalledWith({
        page: 1,
        email: 'alice@example.com',
      }),
    );

    search('');
    expect(await screen.findByTestId('users-pagination')).toHaveTextContent(
      'Page 1 sur 2',
    );
  });
});

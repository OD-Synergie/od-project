'use client';

import { useState } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { getUsers, UserSummary } from '@api/users.api';
import { unblockUser } from '@api/admin.api';
import { ADMIN_USERS_QUERY_KEY } from '@pages/admin/AdminPage';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';

export const USERS_QUERY_KEY = ['admin', 'all-users'] as const;

/**
 * Les deux vues (cartes sous `md`, tableau au-dessus) sont dans la page en même
 * temps, l'une masquée par le CSS : leurs `data-testid` diffèrent (préfixe
 * `user-card-` pour les cartes) pour ne jamais se dédoubler.
 */
type Layout = 'card' | 'table';

function StatusChip({
  isBlocked,
  layout,
}: {
  isBlocked: boolean;
  layout: Layout;
}) {
  const status = isBlocked ? 'blocked' : 'active';
  return (
    <span
      className={`text-xs px-2 py-0.5 rounded-full ${isBlocked ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}
      data-testid={
        layout === 'card'
          ? `user-card-status-${status}`
          : `user-status-${status}`
      }
    >
      {isBlocked ? 'Bloqué' : 'Actif'}
    </span>
  );
}

function RoleChip({ role }: { role: string }) {
  return (
    <span className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary">
      {role}
    </span>
  );
}

interface UnblockProps {
  user: UserSummary;
  layout: Layout;
  pending: boolean;
  onUnblock: (id: string) => void;
}

function UnblockButton({ user, layout, pending, onUnblock }: UnblockProps) {
  if (!user.isBlocked) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      className={layout === 'card' ? 'w-full' : undefined}
      disabled={pending}
      onClick={() => onUnblock(user.id)}
      data-testid={
        layout === 'card'
          ? `unblock-user-card-${user.id}`
          : `unblock-user-${user.id}`
      }
    >
      Débloquer
    </Button>
  );
}

/** Vue mobile : une carte par compte, sans défilement horizontal. */
function UserCard(props: Omit<UnblockProps, 'layout'>) {
  const { user } = props;
  return (
    <Card data-testid={`user-card-${user.id}`}>
      <CardContent className="p-4 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <span className="font-medium break-words">
            {user.firstName} {user.lastName}
          </span>
          <StatusChip isBlocked={user.isBlocked} layout="card" />
        </div>
        <p className="text-sm text-muted-foreground break-all">{user.email}</p>
        <RoleChip role={user.role} />
        <UnblockButton {...props} layout="card" />
      </CardContent>
    </Card>
  );
}

/**
 * Recherche par adresse exacte : les emails sont chiffrés en base, une
 * recherche partielle n'est pas possible.
 */
function EmailSearch({ onSearch }: { onSearch: (email?: string) => void }) {
  const [email, setEmail] = useState('');

  return (
    <form
      className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(email.trim() || undefined);
      }}
      data-testid="users-search-form"
    >
      <div className="flex-1 space-y-2">
        <Label htmlFor="users-search">Rechercher un email exact</Label>
        <Input
          id="users-search"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="alice@example.com"
          data-testid="users-search-input"
        />
      </div>
      <Button type="submit" variant="outline" data-testid="users-search-button">
        Rechercher
      </Button>
    </form>
  );
}

interface PaginationProps {
  page: number;
  pageCount: number;
  total: number;
  onChange: (page: number) => void;
}

function Pagination({ page, pageCount, total, onChange }: PaginationProps) {
  return (
    <nav
      className="mt-4 flex items-center justify-between gap-2"
      aria-label="Pagination"
    >
      <Button
        size="sm"
        variant="outline"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        data-testid="users-previous-page"
      >
        Précédent
      </Button>
      <span
        className="text-sm text-muted-foreground"
        data-testid="users-pagination"
      >
        Page {page} sur {pageCount} ({total} comptes)
      </span>
      <Button
        size="sm"
        variant="outline"
        disabled={page >= pageCount}
        onClick={() => onChange(page + 1)}
        data-testid="users-next-page"
      >
        Suivant
      </Button>
    </nav>
  );
}

/** Comptes, page par page, avec déblocage (ADMIN uniquement, garde côté back). */
export function UsersPage() {
  // meta.silent : l'erreur est affichée dans la page, sans redirection vers /error
  const [filter, setFilter] = useState<{ page: number; email?: string }>({
    page: 1,
  });
  const usersQuery = useQuery({
    queryKey: [...USERS_QUERY_KEY, filter],
    queryFn: () => getUsers(filter),
    placeholderData: keepPreviousData,
    meta: { silent: true },
  });

  const queryClient = useQueryClient();
  const unblockMutation = useMutation({
    mutationFn: unblockUser,
    // meta.silent : même raison que la liste, l'erreur reste dans la page
    meta: { silent: true },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: USERS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ADMIN_USERS_QUERY_KEY });
    },
  });

  if (usersQuery.isLoading) {
    return (
      <div className="flex justify-center items-center min-h-[400px]">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  const { users, total, pageSize } = usersQuery.data ?? {
    users: [],
    total: 0,
    pageSize: 1,
  };
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto" data-testid="users-page">
      <h1 className="text-2xl font-bold mb-6">Utilisateurs</h1>

      <EmailSearch onSearch={(email) => setFilter({ page: 1, email })} />

      {usersQuery.isError && (
        <Alert
          variant="destructive"
          className="mb-4"
          data-testid="users-error-alert"
        >
          <AlertDescription>
            Impossible de charger la liste des utilisateurs
          </AlertDescription>
        </Alert>
      )}

      {unblockMutation.isError && (
        <Alert
          variant="destructive"
          className="mb-4"
          data-testid="users-unblock-error-alert"
        >
          <AlertDescription>
            Erreur lors du déblocage du compte
          </AlertDescription>
        </Alert>
      )}

      {!usersQuery.isError && users.length === 0 && (
        <p className="text-sm text-muted-foreground" data-testid="users-empty">
          Aucun utilisateur trouvé
        </p>
      )}

      {users.length > 0 && (
        <div className="block md:hidden space-y-4">
          {users.map((user) => (
            <UserCard
              key={user.id}
              user={user}
              pending={unblockMutation.isPending}
              onUnblock={(id) => unblockMutation.mutate(id)}
            />
          ))}
        </div>
      )}

      {users.length > 0 && (
        <Card className="hidden md:block">
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full" data-testid="users-table">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left p-3 text-sm font-medium">
                      Nom complet
                    </th>
                    <th className="text-left p-3 text-sm font-medium">Email</th>
                    <th className="text-left p-3 text-sm font-medium">Rôle</th>
                    <th className="text-left p-3 text-sm font-medium">
                      Statut
                    </th>
                    <th className="text-center p-3 text-sm font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => (
                    <tr
                      key={user.id}
                      className="border-b hover:bg-muted/30"
                      data-testid={`user-row-${user.id}`}
                    >
                      <td className="p-3">
                        {user.firstName} {user.lastName}
                      </td>
                      <td className="p-3">{user.email}</td>
                      <td className="p-3">
                        <RoleChip role={user.role} />
                      </td>
                      <td className="p-3">
                        <StatusChip isBlocked={user.isBlocked} layout="table" />
                      </td>
                      <td className="p-3 text-center">
                        <UnblockButton
                          user={user}
                          layout="table"
                          pending={unblockMutation.isPending}
                          onUnblock={(id) => unblockMutation.mutate(id)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {!usersQuery.isError && (
        <Pagination
          page={filter.page}
          pageCount={pageCount}
          total={total}
          onChange={(page) => setFilter((f) => ({ ...f, page }))}
        />
      )}
    </div>
  );
}

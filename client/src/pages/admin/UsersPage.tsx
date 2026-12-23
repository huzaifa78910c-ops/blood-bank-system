/**
 * UC-09 User Management list: search, role and status filters, paging.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { ROLE_LABELS, ROLES } from '@bbms/shared';
import { api, qs, type Paged } from '../../api/client';
import { Alert, Card, EmptyState, PageHeader, Pagination, SelectField, Spinner, TextField } from '../../components/ui';
import { formatDateTime } from '../../lib/forms';
import type { AdminUser } from './types';
import { UserStatusBadge } from './UserStatusBadge';

export function UsersPage() {
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['users', { search, role, status, page }],
    queryFn: () => api.get<Paged<AdminUser>>(`/users${qs({ search, role, status, page, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  });

  const resetPage = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setPage(1);
  };

  return (
    <>
      <PageHeader
        title="Users"
        description="Create accounts, assign roles, and deactivate or delete users."
        actions={
          <Link
            to="/app/admin/users/new"
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-brand-600/25 transition-all hover:-translate-y-0.5 hover:shadow-lg"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> New user
          </Link>
        }
      />
      <Card>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="relative">
            <TextField
              label="Search"
              placeholder="Name, username or email"
              value={search}
              onChange={(e) => resetPage(setSearch)(e.target.value)}
            />
            <Search className="pointer-events-none absolute right-3 top-9 h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          <SelectField label="Role" value={role} onChange={(e) => resetPage(setRole)(e.target.value)}>
            <option value="">All roles</option>
            {Object.values(ROLES).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </SelectField>
          <SelectField label="Status" value={status} onChange={(e) => resetPage(setStatus)(e.target.value)}>
            <option value="">All (not deleted)</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="locked">Locked</option>
            <option value="deleted">Deleted</option>
          </SelectField>
        </div>

        {query.isLoading && <Spinner />}
        {query.isError && <Alert tone="error" className="mt-4">{(query.error as Error).message}</Alert>}
        {query.data && (
          <>
            {query.data.data.length === 0 ? (
              <EmptyState>No users match these filters.</EmptyState>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Name</th>
                      <th className="py-2 pr-3 font-medium">Username</th>
                      <th className="py-2 pr-3 font-medium">Role</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 pr-3 font-medium">Last sign-in</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {query.data.data.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50">
                        <td className="py-2.5 pr-3">
                          <Link to={`/app/admin/users/${u.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                            {u.fullName}
                          </Link>
                          <div className="text-xs text-slate-500">{u.email}</div>
                        </td>
                        <td className="py-2.5 pr-3 text-slate-700">{u.username}</td>
                        <td className="py-2.5 pr-3 text-slate-700">
                          {u.roleLabel}
                          {u.hospitalName && <div className="text-xs text-slate-500">{u.hospitalName}</div>}
                        </td>
                        <td className="py-2.5 pr-3">
                          <UserStatusBadge user={u} />
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600">{formatDateTime(u.lastLoginAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination page={page} pageSize={query.data.pageSize} total={query.data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}

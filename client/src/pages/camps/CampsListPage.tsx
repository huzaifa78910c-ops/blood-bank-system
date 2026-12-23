/** FR-16: donation camps, upcoming planned camps first. Staff read, Blood Bank Administrator plans. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { CAMP_STATUSES } from '@bbms/shared';
import { api, qs, type Paged } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Badge, Card, EmptyState, PageHeader, Pagination, SelectField, Spinner, TextField } from '../../components/ui';
import { formatDate } from '../donors/types';
import { CampStatusBadge } from './CampStatusBadge';
import type { Camp } from './types';

export function CampsListPage() {
  const { user } = useAuth();
  const canPlan = user?.role === 'BB_ADMIN';
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const params = { status, search, from, to, page, pageSize: 20 };
  const q = useQuery({ queryKey: ['camps', 'list', params], queryFn: () => api.get<Paged<Camp>>(`/camps${qs(params)}`), placeholderData: keepPreviousData });
  const reset = (setter: (v: string) => void) => (e: { target: { value: string } }) => {
    setter(e.target.value);
    setPage(1);
  };

  return (
    <>
      <PageHeader
        title="Donation camps"
        description="Camps planned from shortage data. Donations recorded at a camp show up in its results."
        actions={
          canPlan && (
            <Link to="/app/camps/new" className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-brand-600/25 transition-all hover:-translate-y-0.5 hover:shadow-lg">
              <Plus className="h-4 w-4" aria-hidden="true" /> Plan a camp
            </Link>
          )
        }
      />
      <Card>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField label="Status" value={status} onChange={reset(setStatus)}>
            <option value="">All</option>
            {CAMP_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </SelectField>
          <TextField label="Search" placeholder="Name, city or venue" value={search} onChange={reset(setSearch)} />
          <TextField label="Date from" type="date" value={from} onChange={reset(setFrom)} />
          <TextField label="Date to" type="date" value={to} onChange={reset(setTo)} />
        </div>
        {q.isLoading && <Spinner />}
        {q.isError && <Alert tone="error" className="mt-4">{(q.error as Error).message}</Alert>}
        {q.data &&
          (q.data.data.length === 0 ? (
            <EmptyState>{canPlan ? 'No camps yet. Use the shortage data to plan one.' : 'No camps match these filters.'}</EmptyState>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Camp</th>
                    <th className="py-2 pr-3 font-medium">Date</th>
                    <th className="py-2 pr-3 font-medium">Location</th>
                    <th className="py-2 pr-3 font-medium">Target groups</th>
                    <th className="py-2 pr-3 font-medium">Donations</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {q.data.data.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3">
                        <Link to={`/app/camps/${c.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                          {c.name}
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3">{formatDate(c.campDate)}</td>
                      <td className="py-2.5 pr-3">
                        {c.city}
                        <div className="max-w-xs truncate text-xs text-slate-500">{c.location}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="flex flex-wrap gap-1">
                          {c.targetGroups.map((g) => (
                            <Badge key={g} tone="red">
                              {g}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3">{c.donationCount}</td>
                      <td className="py-2.5 pr-3">
                        <CampStatusBadge status={c.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        {q.data && <Pagination page={page} pageSize={q.data.pageSize} total={q.data.total} onPage={setPage} />}
      </Card>
    </>
  );
}

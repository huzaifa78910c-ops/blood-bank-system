/**
 * FR-08 "My requests" for patients and hospital staff, or the UC-06 queue
 * for blood bank staff (Pending first, most urgent first).
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { BLOOD_GROUPS, REQUEST_STATUSES, URGENCY_LEVELS } from '@bbms/shared';
import { api, qs, type Paged } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Badge, Card, EmptyState, PageHeader, Pagination, SelectField, Spinner, TextField } from '../../components/ui';
import { formatDateTime } from '../../lib/forms';
import { formatDate } from '../donors/types';
import { RequestStatusBadge, UrgencyBadge } from './RequestBadges';
import type { BloodRequest } from './types';

export function RequestsListPage() {
  const { user } = useAuth();
  const staff = user?.role === 'BB_STAFF' || user?.role === 'BB_ADMIN';
  const [status, setStatus] = useState(staff ? 'Pending' : '');
  const [urgency, setUrgency] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const params = staff ? { status, urgency, bloodGroup, search, from, to, page, pageSize: 20 } : { status, from, to, page, pageSize: 20 };
  const q = useQuery({
    queryKey: ['requests', staff ? 'queue' : 'mine', params],
    queryFn: () => api.get<Paged<BloodRequest>>(`/requests${staff ? '' : '/mine'}${qs(params)}`),
    placeholderData: keepPreviousData,
  });
  const reset = (setter: (v: string) => void) => (e: { target: { value: string } }) => {
    setter(e.target.value);
    setPage(1);
  };

  return (
    <>
      <PageHeader
        title={staff ? 'Blood requests' : 'My requests'}
        description={staff ? 'Pending requests first, most urgent first. Open a request to approve, reject or issue blood.' : 'Status of every request you made, with dates.'}
        actions={
          !staff && (
            <Link to="/app/request-blood" className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-brand-600/25 transition-all hover:-translate-y-0.5 hover:shadow-lg">
              <Plus className="h-4 w-4" aria-hidden="true" /> Request blood
            </Link>
          )
        }
      />
      <Card>
        <div className={`grid gap-3 ${staff ? 'sm:grid-cols-2 lg:grid-cols-3' : 'sm:grid-cols-3'}`}>
          <SelectField label="Status" value={status} onChange={reset(setStatus)}>
            <option value="">All</option>
            {REQUEST_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </SelectField>
          {staff && (
            <>
              <SelectField label="Urgency" value={urgency} onChange={reset(setUrgency)}>
                <option value="">All</option>
                {URGENCY_LEVELS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </SelectField>
              <SelectField label="Blood group" value={bloodGroup} onChange={reset(setBloodGroup)}>
                <option value="">All groups</option>
                {BLOOD_GROUPS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </SelectField>
              <TextField label="Search" placeholder="Request ID, patient or hospital" value={search} onChange={reset(setSearch)} />
            </>
          )}
          <TextField label="Made from" type="date" value={from} max={to || undefined} onChange={reset(setFrom)} />
          <TextField label="Made to" type="date" value={to} min={from || undefined} onChange={reset(setTo)} />
        </div>
        {q.isLoading && <Spinner />}
        {q.isError && <Alert tone="error" className="mt-4">{(q.error as Error).message}</Alert>}
        {q.data &&
          (q.data.data.length === 0 ? (
            <EmptyState
              title={staff ? 'No requests match these filters' : 'You have no requests yet'}
              action={!staff && <Link to="/app/request-blood" className="font-semibold text-brand-700 hover:underline">Request blood now</Link>}
            >
              {staff ? 'Try clearing a filter.' : 'Requests you submit appear here with their status and the units issued.'}
            </EmptyState>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Request</th>
                    <th className="py-2 pr-3 font-medium">Patient / hospital</th>
                    <th className="py-2 pr-3 font-medium">Group</th>
                    <th className="py-2 pr-3 font-medium">Units</th>
                    <th className="py-2 pr-3 font-medium">Urgency</th>
                    <th className="py-2 pr-3 font-medium">Needed by</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {q.data.data.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3">
                        <Link to={`/app/requests/${r.id}`} className="font-mono font-medium text-slate-900 hover:text-brand-700 hover:underline">
                          {r.requestCode}
                        </Link>
                        <div className="text-xs text-slate-500">{formatDateTime(r.createdAt)}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        {r.patientName}
                        <div className="text-xs text-slate-500">{r.hospitalName}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge tone="red">{r.bloodGroup}</Badge>
                      </td>
                      <td className="py-2.5 pr-3">
                        {r.unitsIssued}/{r.unitsRequested}
                      </td>
                      <td className="py-2.5 pr-3">
                        <UrgencyBadge urgency={r.urgency} />
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">{formatDate(r.requiredDate)}</td>
                      <td className="py-2.5 pr-3">
                        <RequestStatusBadge status={r.status} />
                        {r.shortageFlagged && r.status === 'Pending' && (
                          <span className="ml-1">
                            <Badge tone="amber">Shortage</Badge>
                          </span>
                        )}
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

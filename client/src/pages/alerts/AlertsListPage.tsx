/** FR-11: alerts sent by the blood bank, newest first, with responses. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Megaphone } from 'lucide-react';
import { api, qs, type Paged } from '../../api/client';
import { Alert, Badge, Card, EmptyState, PageHeader, Pagination, Spinner } from '../../components/ui';
import { formatDateTime } from '../../lib/forms';
import type { DonorAlertRow } from './types';

export function AlertsListPage() {
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['donor-alerts', 'list', page],
    queryFn: () => api.get<Paged<DonorAlertRow>>(`/donor-alerts${qs({ page, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader
        title="Donor alerts"
        description="Alerts sent to donors and how they answered."
        actions={
          <Link to="/app/donor-alerts/new" className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-brand-600/25 transition-all hover:-translate-y-0.5 hover:shadow-lg">
            <Megaphone className="h-4 w-4" aria-hidden="true" /> Find donors
          </Link>
        }
      />
      <Card>
        {q.isLoading && <Spinner />}
        {q.isError && <Alert tone="error">{(q.error as Error).message}</Alert>}
        {q.data &&
          (q.data.data.length === 0 ? (
            <EmptyState>No alerts sent yet.</EmptyState>
          ) : (
            <div className="overflow-x-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Sent</th>
                    <th className="py-2 pr-3 font-medium">Group</th>
                    <th className="py-2 pr-3 font-medium">Request</th>
                    <th className="py-2 pr-3 font-medium">Donors</th>
                    <th className="py-2 pr-3 font-medium">Accepted</th>
                    <th className="py-2 pr-3 font-medium">Delivery</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {q.data.data.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3">
                        <Link to={`/app/donor-alerts/${a.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                          {formatDateTime(a.createdAt)}
                        </Link>
                        <div className="max-w-xs truncate text-xs text-slate-500">{a.message}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge tone="red">{a.bloodGroup}</Badge>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{a.requestCode ?? '—'}</td>
                      <td className="py-2.5 pr-3">{a.donors}</td>
                      <td className="py-2.5 pr-3">{a.accepted}</td>
                      <td className="py-2.5 pr-3">{a.failed > 0 ? <Badge tone="red">{a.failed} failed</Badge> : <Badge tone="green">All sent</Badge>}</td>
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

/** FR-05: donations recorded at the blood bank, newest first, with filters. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, qs, type Paged } from '../../api/client';
import { Alert, Badge, Card, EmptyState, PageHeader, Pagination, SelectField, Spinner, TextField } from '../../components/ui';
import { formatDate } from '../donors/types';
import type { Donation } from '../inventory/types';
import { UnitStatusBadge } from '../inventory/UnitStatusBadge';

export function DonationsPage() {
  const [search, setSearch] = useState('');
  const [screeningResult, setScreeningResult] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['donations', 'list', { search, screeningResult, from, to, page }],
    queryFn: () => api.get<Paged<Donation>>(`/donations${qs({ search, screeningResult, from, to, page, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  });
  const reset = (setter: (v: string) => void) => (e: { target: { value: string } }) => {
    setter(e.target.value);
    setPage(1);
  };
  return (
    <>
      <PageHeader
        title="Donations"
        description="Every donation with its screening result and blood unit."
        actions={
          <Link to="/app/donations/new" className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-brand-600/25 transition-all hover:-translate-y-0.5 hover:shadow-lg">
            <Plus className="h-4 w-4" aria-hidden="true" /> Record donation
          </Link>
        }
      />
      <Card>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <TextField label="Search" placeholder="Unit ID, Donor ID or name" value={search} onChange={reset(setSearch)} />
          <SelectField label="Screening" value={screeningResult} onChange={reset(setScreeningResult)}>
            <option value="">All</option>
            <option value="Passed">Passed</option>
            <option value="Failed">Failed</option>
          </SelectField>
          <TextField label="From" type="date" value={from} onChange={reset(setFrom)} />
          <TextField label="To" type="date" value={to} onChange={reset(setTo)} />
        </div>
        {q.isLoading && <Spinner />}
        {q.isError && <Alert tone="error" className="mt-4">{(q.error as Error).message}</Alert>}
        {q.data &&
          (q.data.data.length === 0 ? (
            <EmptyState>No donations match these filters.</EmptyState>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Date</th>
                    <th className="py-2 pr-3 font-medium">Donor</th>
                    <th className="py-2 pr-3 font-medium">Unit</th>
                    <th className="py-2 pr-3 font-medium">Volume</th>
                    <th className="py-2 pr-3 font-medium">Screening</th>
                    <th className="py-2 pr-3 font-medium">Unit status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {q.data.data.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3">
                        <Link to={`/app/donations/${d.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                          {formatDate(d.donationDate)}
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3">
                        {d.donorName}
                        <div className="font-mono text-xs text-slate-500">{d.donorCode}</div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs">
                        {d.unitCode} <Badge tone="red">{d.bloodGroup}</Badge>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">{d.volumeMl} mL</td>
                      <td className="py-2.5 pr-3">
                        <Badge tone={d.screeningResult === 'Passed' ? 'green' : 'red'}>{d.screeningResult}</Badge>
                      </td>
                      <td className="py-2.5 pr-3">
                        <UnitStatusBadge status={d.unitStatus} />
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

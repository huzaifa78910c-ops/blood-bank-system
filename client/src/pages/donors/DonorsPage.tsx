/**
 * Blood bank staff: search donors by name, Donor ID or phone, and filter by
 * blood group, city and saved eligibility (UC-03 step 1, FR-03).
 * Newest donors are listed first; anyone registered in the last 24 hours
 * gets a "New" badge.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { BLOOD_GROUPS, ELIGIBILITY_STATUSES } from '@bbms/shared';
import { api, qs, type Paged } from '../../api/client';
import { Alert, Badge, Card, EmptyState, PageHeader, Pagination, SelectField, Spinner, TextField } from '../../components/ui';
import { EligibilityBadge } from './EligibilityBadge';
import { formatDate, type Donor } from './types';
import { formatDateTime } from '../../lib/forms';

const DAY_MS = 24 * 60 * 60 * 1000;
const isNew = (createdAt: string) => Date.now() - new Date(createdAt).getTime() < DAY_MS;

export function DonorsPage() {
  const [search, setSearch] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [city, setCity] = useState('');
  const [eligibility, setEligibility] = useState('');
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['donors', 'list', { search, bloodGroup, city, eligibility, page }],
    queryFn: () => api.get<Paged<Donor>>(`/donors${qs({ search, bloodGroup, city, eligibility, page, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
    // Pick up donors who register while this page is open.
    refetchInterval: 30_000,
  });

  const withReset = (setter: (v: string) => void) => (e: { target: { value: string } }) => {
    setter(e.target.value);
    setPage(1);
  };

  return (
    <>
      <PageHeader title="Donors" description="Find a donor, check eligibility and keep the donor record correct." />
      <Card>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <TextField label="Search" placeholder="Name, Donor ID or phone" value={search} onChange={withReset(setSearch)} />
            <Search className="pointer-events-none absolute right-3 top-9 h-4 w-4 text-slate-400" aria-hidden="true" />
          </div>
          <SelectField label="Blood group" value={bloodGroup} onChange={withReset(setBloodGroup)}>
            <option value="">All groups</option>
            {BLOOD_GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </SelectField>
          <TextField label="City" value={city} onChange={withReset(setCity)} />
          <SelectField label="Eligibility" value={eligibility} onChange={withReset(setEligibility)}>
            <option value="">Any</option>
            {ELIGIBILITY_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s === 'Unknown' ? 'Not checked' : s}
              </option>
            ))}
          </SelectField>
        </div>

        {query.isLoading && <Spinner />}
        {query.isError && <Alert tone="error" className="mt-4">{(query.error as Error).message}</Alert>}
        {query.data && (
          <>
            {query.data.data.length === 0 ? (
              <EmptyState>No donors match these filters.</EmptyState>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
                <table className="w-full min-w-[880px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Donor</th>
                      <th className="py-2 pr-3 font-medium">Donor ID</th>
                      <th className="py-2 pr-3 font-medium">Group</th>
                      <th className="py-2 pr-3 font-medium">City</th>
                      <th className="py-2 pr-3 font-medium">Eligibility</th>
                      <th className="py-2 pr-3 font-medium">Next eligible</th>
                      <th className="py-2 pr-3 font-medium">Registered</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {query.data.data.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50">
                        <td className="py-2.5 pr-3">
                          <Link to={`/app/donors/${d.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                            {d.fullName}
                          </Link>
                          {isNew(d.createdAt) && <span className="ml-1.5"><Badge tone="green">New</Badge></span>}
                          <div className="text-xs text-slate-500">{d.phone}</div>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs text-slate-700">{d.donorCode}</td>
                        <td className="py-2.5 pr-3">
                          <Badge tone="red">{d.bloodGroup}</Badge>
                        </td>
                        <td className="py-2.5 pr-3 text-slate-700">{d.city}</td>
                        <td className="py-2.5 pr-3">
                          <EligibilityBadge status={d.eligibilityStatus} />
                          {d.screeningFlagged && <span className="ml-1"><Badge tone="amber">Screening flag</Badge></span>}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600">
                          {d.eligibilityStatus === 'Eligible' ? 'Now' : formatDate(d.nextEligibleDate)}
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-slate-500">{formatDateTime(d.createdAt)}</td>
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

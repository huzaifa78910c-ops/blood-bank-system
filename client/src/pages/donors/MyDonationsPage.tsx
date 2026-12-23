/** FR-13: the donor's own donation history and next eligible date. */
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck, Droplets } from 'lucide-react';
import { api, ApiError } from '../../api/client';
import { Alert, Badge, Card, EmptyState, PageHeader, Spinner } from '../../components/ui';
import { formatDate } from './types';

interface MyDonations {
  summary: {
    totalDonations: number;
    acceptedDonations: number;
    totalVolumeMl: number;
    firstDonation: string | null;
    lastDonation: string | null;
    nextEligibleDate: string | null;
    eligible: boolean;
  };
  donor: { eligibility: { reasons?: string[]; status: string } };
  data: { id: number; donationDate: string; volumeMl: number; screeningResult: 'Passed' | 'Failed'; bloodBank: string; unitCode: string | null }[];
}

export function MyDonationsPage() {
  const q = useQuery({ queryKey: ['donors', 'me', 'donations'], queryFn: () => api.get<MyDonations>('/donors/me/donations'), retry: false });
  if (q.isLoading) return <Spinner />;
  if (q.error instanceof ApiError && q.error.code === 'PROFILE_REQUIRED') {
    return (
      <Alert tone="info">
        Complete your{' '}
        <Link to="/app/donor/profile" className="font-medium underline">
          donor profile
        </Link>{' '}
        first.
      </Alert>
    );
  }
  if (q.isError || !q.data) return <Alert tone="error">{(q.error as Error)?.message}</Alert>;
  const { summary: s, data } = q.data;

  return (
    <>
      <PageHeader title="My donations" description="Every donation recorded by the blood bank, and when you can donate next." />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className={`rounded-xl border p-4 ${s.eligible ? 'border-ok-600/30 bg-ok-50' : 'border-slate-200 bg-white'}`}>
          <div className="flex items-center gap-2 text-xs uppercase text-slate-500">
            <CalendarCheck className="h-4 w-4" aria-hidden="true" /> Next eligible date
          </div>
          <div className="mt-1 text-2xl font-semibold text-slate-900">{s.eligible ? 'Today' : s.nextEligibleDate ? formatDate(s.nextEligibleDate) : 'Ask the blood bank'}</div>
          {!s.eligible && !s.nextEligibleDate && <p className="mt-1 text-xs text-slate-600">See your donor profile for the reason.</p>}
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md p-4">
          <div className="flex items-center gap-2 text-xs uppercase text-slate-500">
            <Droplets className="h-4 w-4" aria-hidden="true" /> Donations
          </div>
          <div className="mt-1 text-2xl font-semibold text-slate-900">{s.totalDonations}</div>
          <p className="mt-1 text-xs text-slate-600">{s.acceptedDonations} accepted after screening</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md p-4">
          <div className="text-xs uppercase text-slate-500">Blood given</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900">{(s.totalVolumeMl / 1000).toFixed(2)} L</div>
          <p className="mt-1 text-xs text-slate-600">Last donation: {s.lastDonation ? formatDate(s.lastDonation) : 'none'}</p>
        </div>
      </div>
      <Card title="Donation history">
        {data.length === 0 ? (
          <EmptyState
            title="No donations recorded yet"
            action={<Link to="/app/donor/profile" className="font-semibold text-brand-700 hover:underline">Check when you can donate</Link>}
          >
            Thank you for registering as a donor. Each donation appears here once blood bank staff record it.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Date</th>
                  <th className="py-2 pr-3 font-medium">Blood bank</th>
                  <th className="py-2 pr-3 font-medium">Volume</th>
                  <th className="py-2 pr-3 font-medium">Screening</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.map((d) => (
                  <tr key={d.id}>
                    <td className="py-2.5 pr-3 font-medium text-slate-900">{formatDate(d.donationDate)}</td>
                    <td className="py-2.5 pr-3">{d.bloodBank}</td>
                    <td className="py-2.5 pr-3">{d.volumeMl} mL</td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={d.screeningResult === 'Passed' ? 'green' : 'amber'}>{d.screeningResult === 'Passed' ? 'Accepted' : 'Not used'}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

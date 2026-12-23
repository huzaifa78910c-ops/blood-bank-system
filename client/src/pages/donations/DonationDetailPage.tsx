/** One recorded donation and the unit it produced. */
import { Link, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { api } from '../../api/client';
import { Alert, Badge, Card, PageHeader, Spinner } from '../../components/ui';
import { formatDateTime } from '../../lib/forms';
import { formatDate } from '../donors/types';
import type { Donation } from '../inventory/types';
import { UnitStatusBadge } from '../inventory/UnitStatusBadge';

export function DonationDetailPage() {
  const { id } = useParams();
  const location = useLocation();
  const created = Boolean((location.state as { created?: boolean } | null)?.created);
  const q = useQuery({ queryKey: ['donations', id], queryFn: async () => (await api.get<{ data: Donation }>(`/donations/${id}`)).data });
  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <Alert tone="error">{(q.error as Error)?.message ?? 'Donation not found.'}</Alert>;
  const d = q.data;
  const passed = d.screeningResult === 'Passed';
  return (
    <>
      <Link to="/app/donations" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Donations
      </Link>
      <PageHeader title={`Donation on ${formatDate(d.donationDate)}`} description={`${d.donorName} · ${d.donorCode}`} />
      {created && (
        <Alert tone={passed && d.unitStatus === 'Available' ? 'success' : 'warning'} className="mb-4">
          {passed
            ? d.unitStatus === 'Available'
              ? `Donation saved. Unit ${d.unitCode} was added to ${d.bloodGroup} stock.`
              : `Donation saved. Unit ${d.unitCode} is already past its expiry date and was not added to stock.`
            : `Donation saved. Unit ${d.unitCode} failed screening, was discarded and the donor has been flagged.`}
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Donation">
          <dl className="space-y-2 text-sm">
            {[
              ['Donor', <Link key="d" to={`/app/donors/${d.donorId}`} className="text-brand-700 hover:underline">{d.donorName}</Link>],
              ['Volume', `${d.volumeMl} mL`],
              ['Screening', <Badge key="s" tone={passed ? 'green' : 'red'}>{d.screeningResult}</Badge>],
              ['Notes', d.screeningNotes ?? '—'],
              ['Camp', d.campId ? <Link key="c" to={`/app/camps/${d.campId}`} className="text-brand-700 hover:underline">{d.campName}</Link> : '—'],
              ['Recorded by', `${d.recordedBy} on ${formatDateTime(d.createdAt)}`],
            ].map(([k, v]) => (
              <div key={String(k)} className="flex justify-between gap-3">
                <dt className="text-slate-500">{k}</dt>
                <dd className="text-right font-medium text-slate-900">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card title="Blood unit">
          <dl className="space-y-2 text-sm">
            {[
              ['Unit ID', <Link key="u" to={`/app/inventory/units/${d.unitId}`} className="font-mono text-brand-700 hover:underline">{d.unitCode}</Link>],
              ['Blood group', <Badge key="g" tone="red">{d.bloodGroup}</Badge>],
              ['Expiry date', formatDate(d.expiryDate)],
              ['Status', <UnitStatusBadge key="st" status={d.unitStatus} />],
            ].map(([k, v]) => (
              <div key={String(k)} className="flex justify-between gap-3">
                <dt className="text-slate-500">{k}</dt>
                <dd className="text-right font-medium text-slate-900">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </>
  );
}

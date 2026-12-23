/**
 * FR-11 / UC-07: one alert with each donor's delivery status and answer.
 * Failed deliveries can be sent again (UC-07 5a).
 */
import { Link, useLocation, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, RotateCw } from 'lucide-react';
import { api } from '../../api/client';
import { Alert, Badge, Button, Card, PageHeader, Spinner } from '../../components/ui';
import { formatDateTime } from '../../lib/forms';
import { DeliveryBadge, ResponseBadge } from './AlertBadges';
import type { DonorAlert } from './types';

export function AlertDetailPage() {
  const { id } = useParams();
  const location = useLocation();
  const justSent = Boolean((location.state as { sent?: boolean } | null)?.sent);
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ['donor-alerts', id], queryFn: async () => (await api.get<{ data: DonorAlert }>(`/donor-alerts/${id}`)).data });
  const retry = useMutation({
    mutationFn: () => api.post<{ data: DonorAlert }>(`/donor-alerts/${id}/retry`),
    onSuccess: async (res) => {
      queryClient.setQueryData(['donor-alerts', id], res.data);
      await queryClient.invalidateQueries({ queryKey: ['donor-alerts', 'list'] });
    },
  });
  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <Alert tone="error">{(q.error as Error)?.message ?? 'Alert not found.'}</Alert>;
  const a = q.data;
  const s = a.summary;

  return (
    <>
      <Link to="/app/donor-alerts" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Donor alerts
      </Link>
      <PageHeader
        title={`Alert for ${a.bloodGroup}`}
        description={`Sent ${formatDateTime(a.createdAt)} by ${a.createdBy}`}
        actions={
          a.requestId && (
            <Link to={`/app/requests/${a.requestId}`} className="text-sm font-medium text-brand-700 hover:underline">
              Request {a.requestCode}
            </Link>
          )
        }
      />
      {justSent && s.failed === 0 && <Alert tone="success" className="mb-4">Alert sent to {s.donors} donor(s).</Alert>}
      {s.failed > 0 && (
        <Alert tone="error" className="mb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{s.failed} message(s) could not be delivered.</span>
            <Button variant="secondary" loading={retry.isPending} onClick={() => retry.mutate()}>
              <RotateCw className="h-4 w-4" aria-hidden="true" /> Retry failed
            </Button>
          </div>
        </Alert>
      )}
      {retry.isError && <Alert tone="error" className="mb-4">{(retry.error as Error).message}</Alert>}
      {retry.isSuccess && s.failed === 0 && <Alert tone="success" className="mb-4">All failed messages were sent again.</Alert>}

      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        {[
          ['Donors', s.donors],
          ['Messages sent', s.sent],
          ['Accepted', s.accepted],
          ['Declined', s.declined],
        ].map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-slate-200 bg-white transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md p-4">
            <div className="text-xs uppercase text-slate-500">{label}</div>
            <div className="mt-1 text-2xl font-semibold text-slate-900">{value}</div>
          </div>
        ))}
      </div>

      <Card title="Message">
        <p className="text-sm text-slate-700">{a.message}</p>
      </Card>

      <Card title="Donors" className="mt-6">
        <div className="overflow-x-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-3 font-medium">Donor</th>
                <th className="py-2 pr-3 font-medium">Group</th>
                <th className="py-2 pr-3 font-medium">Channel</th>
                <th className="py-2 pr-3 font-medium">Delivery</th>
                <th className="py-2 pr-3 font-medium">Answer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {a.recipients.map((r) => (
                <tr key={`${r.id}-${r.channel}`}>
                  <td className="py-2.5 pr-3">
                    <Link to={`/app/donors/${r.donorId}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                      {r.donorName}
                    </Link>
                    <div className="font-mono text-xs text-slate-500">{r.donorCode}</div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <Badge tone="red">{r.bloodGroup}</Badge>
                  </td>
                  <td className="py-2.5 pr-3">
                    {r.channel}
                    <div className="text-xs text-slate-500">{r.contact}</div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <DeliveryBadge status={r.deliveryStatus} />
                    {r.error && <div className="mt-1 text-xs text-red-700">{r.error}</div>}
                  </td>
                  <td className="py-2.5 pr-3">
                    <ResponseBadge response={r.response} />
                    {r.respondedAt && <div className="mt-1 text-xs text-slate-500">{formatDateTime(r.respondedAt)}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

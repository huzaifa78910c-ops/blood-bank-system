/** One blood unit: details, status history and (UC-04 5a) discard with a reason. */
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { discardUnitSchema } from '@bbms/shared';
import { api } from '../../api/client';
import { Alert, Badge, Button, Card, ConfirmDialog, PageHeader, Spinner, TextField } from '../../components/ui';
import { formatDateTime, fromApiError, validate } from '../../lib/forms';
import { formatDate } from '../donors/types';
import type { UnitDetail } from './types';
import { expiryText, UnitStatusBadge } from './UnitStatusBadge';

export function UnitDetailPage() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ['inventory', 'unit', id], queryFn: async () => (await api.get<{ data: UnitDetail }>(`/inventory/units/${id}`)).data });
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const discard = useMutation({
    mutationFn: () => api.post<{ data: UnitDetail }>(`/inventory/units/${id}/discard`, { reason }),
    onSuccess: async (res) => {
      setConfirming(false);
      setReason('');
      queryClient.setQueryData(['inventory', 'unit', id], res.data);
      await queryClient.invalidateQueries({ queryKey: ['inventory'] });
      setMessage({ tone: 'success', text: 'Unit discarded. Stock has been reduced.' });
    },
    onError: (err) => {
      setConfirming(false);
      setMessage({ tone: 'error', text: fromApiError(err).message });
    },
  });

  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <Alert tone="error">{(q.error as Error)?.message ?? 'Unit not found.'}</Alert>;
  const u = q.data;
  const canDiscard = u.status === 'Available' || u.status === 'Expired';

  return (
    <>
      <Link to="/app/inventory" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Inventory
      </Link>
      <PageHeader
        title={`Unit ${u.unitCode}`}
        description={`Donor ${u.donorCode}`}
        actions={
          <div className="flex items-center gap-2">
            <Badge tone="red">{u.bloodGroup}</Badge>
            <UnitStatusBadge status={u.status} />
          </div>
        }
      />
      {message && <Alert tone={message.tone} className="mb-4">{message.text}</Alert>}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Details">
          <dl className="space-y-2 text-sm">
            {[
              ['Volume', `${u.volumeMl} mL`],
              ['Collected', formatDate(u.collectionDate)],
              ['Expires', `${formatDate(u.expiryDate)} (${expiryText(u.daysToExpiry)})`],
              ['Discard reason', u.discardReason ?? '—'],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-slate-500">{k}</dt>
                <dd className="text-right font-medium text-slate-900">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card title="Status history" className="lg:col-span-2">
          <ol className="space-y-3 text-sm">
            {u.history.map((h, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <span className="text-slate-500">{formatDateTime(h.changedAt)}</span>
                {h.fromStatus && (
                  <>
                    <UnitStatusBadge status={h.fromStatus} /> <span aria-hidden="true">→</span>
                  </>
                )}
                <UnitStatusBadge status={h.toStatus} />
                <span className="text-slate-700">{h.reason}</span>
                <span className="text-xs text-slate-500">by {h.changedBy}</span>
              </li>
            ))}
          </ol>
        </Card>
        {canDiscard && (
          <Card title="Discard unit" className="lg:col-span-3">
            <form
              noValidate
              className="flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                const { errors } = validate(discardUnitSchema, { reason });
                setError(errors.reason);
                if (!errors.reason) setConfirming(true);
              }}
            >
              <div className="min-w-64 flex-1">
                <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} error={error} placeholder="e.g. Bag damaged" required />
              </div>
              <Button type="submit" variant="danger">
                Discard
              </Button>
            </form>
          </Card>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        title="Discard this unit?"
        confirmLabel="Discard"
        loading={discard.isPending}
        onConfirm={() => discard.mutate()}
        onCancel={() => setConfirming(false)}
      >
        Unit {u.unitCode} will be removed from stock permanently. This is recorded in the audit log.
      </ConfirmDialog>
    </>
  );
}

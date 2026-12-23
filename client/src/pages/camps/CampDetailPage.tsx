/**
 * FR-16: one camp with its target groups, donors in the city who could come,
 * and the donations recorded at it. The Blood Bank Administrator edits a
 * planned camp, marks it Completed or Cancelled, or deletes it.
 */
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { localToday } from '@bbms/shared';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, PageHeader, Spinner, TextField } from '../../components/ui';
import { formatDate } from '../donors/types';
import { CampStatusBadge } from './CampStatusBadge';
import type { CampDetail } from './types';

type Action = 'Completed' | 'Cancelled' | 'delete';

export function CampDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const canManage = user?.role === 'BB_ADMIN';
  const location = useLocation();
  const saved = (location.state as { saved?: string } | null)?.saved;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState<Action | null>(null);
  const [note, setNote] = useState('');
  const q = useQuery({ queryKey: ['camps', id], queryFn: async () => (await api.get<{ data: CampDetail }>(`/camps/${id}`)).data });
  const act = useMutation({
    mutationFn: async (action: Action) => {
      if (action === 'delete') return api.delete(`/camps/${id}`);
      return api.post<{ data: CampDetail }>(`/camps/${id}/status`, { status: action, note });
    },
    onSuccess: async (res, action) => {
      setConfirm(null);
      await queryClient.invalidateQueries({ queryKey: ['camps'] });
      if (action === 'delete') void navigate('/app/camps', { replace: true });
      else queryClient.setQueryData(['camps', id], (res as { data: CampDetail }).data);
    },
    onError: () => setConfirm(null),
  });

  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <Alert tone="error">{(q.error as Error)?.message ?? 'Camp not found.'}</Alert>;
  const c = q.data;
  const planned = c.status === 'Planned';
  const canComplete = planned && c.campDate <= localToday();

  return (
    <>
      <Link to="/app/camps" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Donation camps
      </Link>
      <PageHeader title={c.name} description={`${formatDate(c.campDate)} · ${c.location}, ${c.city}`} actions={<CampStatusBadge status={c.status} />} />
      {saved && <Alert tone="success" className="mb-4">Camp {saved}.</Alert>}
      {act.isError && <Alert tone="error" className="mb-4">{(act.error as Error).message}</Alert>}

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        {[
          ['Donations at the camp', c.outcome.donations],
          ['Units added to stock', c.outcome.unitsCollected],
          ['Volume collected', `${c.outcome.volumeMl} mL`],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-2xl border border-slate-200 bg-white transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md p-4">
            <div className="text-xs uppercase text-slate-500">{label}</div>
            <div className="mt-1 text-2xl font-semibold text-slate-900">{value}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3 [&>*]:min-w-0">
        <Card title="Blood groups" className="lg:col-span-2">
          <div className="overflow-x-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Group</th>
                  <th className="py-2 pr-3 font-medium">Donors in {c.city}</th>
                  <th className="py-2 pr-3 font-medium">Eligible now</th>
                  <th className="py-2 pr-3 font-medium">Donations</th>
                  <th className="py-2 pr-3 font-medium">Units</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {c.groups.map((g) => (
                  <tr key={g.bloodGroup}>
                    <td className="py-2.5 pr-3">
                      <Badge tone={g.target ? 'red' : 'gray'}>{g.bloodGroup}</Badge> {g.target && <span className="text-xs text-slate-500">target</span>}
                    </td>
                    <td className="py-2.5 pr-3">{g.donorsInCity}</td>
                    <td className="py-2.5 pr-3">{g.eligibleInCity}</td>
                    <td className="py-2.5 pr-3">{g.donations}</td>
                    <td className="py-2.5 pr-3">{g.unitsCollected}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {c.notes && <p className="mt-4 whitespace-pre-line text-sm text-slate-700">{c.notes}</p>}
          <p className="mt-3 text-xs text-slate-500">Planned by {c.createdBy}.</p>
        </Card>

        {canManage && planned && (
          <Card title="Manage camp">
            <div className="space-y-3">
              <Link to={`/app/camps/${c.id}/edit`} className="inline-flex w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                Edit details
              </Link>
              <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={255} />
              <Button className="w-full" disabled={!canComplete} onClick={() => setConfirm('Completed')}>
                Mark completed
              </Button>
              {!canComplete && <p className="text-xs text-slate-500">Can be completed on or after {formatDate(c.campDate)}.</p>}
              <Button className="w-full" variant="secondary" disabled={c.donationCount > 0} onClick={() => setConfirm('Cancelled')}>
                Cancel camp
              </Button>
              {c.donationCount === 0 && (
                <Button className="w-full" variant="ghost" onClick={() => setConfirm('delete')}>
                  Delete
                </Button>
              )}
            </div>
          </Card>
        )}
      </div>

      <Card title="Donations recorded at this camp" className="mt-6">
        {c.donations.length === 0 ? (
          <EmptyState>No donations yet. Staff choose this camp when recording a donation on {formatDate(c.campDate)}.</EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Donor</th>
                  <th className="py-2 pr-3 font-medium">Group</th>
                  <th className="py-2 pr-3 font-medium">Volume</th>
                  <th className="py-2 pr-3 font-medium">Screening</th>
                  <th className="py-2 pr-3 font-medium">Unit ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {c.donations.map((d) => (
                  <tr key={d.id}>
                    <td className="py-2.5 pr-3">
                      <Link to={`/app/donations/${d.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                        {d.donorName}
                      </Link>
                      <div className="font-mono text-xs text-slate-500">{d.donorCode}</div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge tone="red">{d.bloodGroup}</Badge>
                    </td>
                    <td className="py-2.5 pr-3">{d.volumeMl} mL</td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={d.screeningResult === 'Passed' ? 'green' : 'amber'}>{d.screeningResult}</Badge>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs">{d.unitCode ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'delete' ? 'Delete this camp?' : confirm === 'Completed' ? 'Mark camp completed?' : 'Cancel this camp?'}
        confirmLabel={confirm === 'delete' ? 'Delete' : confirm === 'Completed' ? 'Mark completed' : 'Cancel camp'}
        tone={confirm === 'Completed' ? 'primary' : 'danger'}
        loading={act.isPending}
        onConfirm={() => confirm && act.mutate(confirm)}
        onCancel={() => setConfirm(null)}
      >
        {confirm === 'delete' ? 'The camp will be removed from the list. This is recorded in the audit log.' : 'A completed or cancelled camp can no longer be changed.'}
      </ConfirmDialog>
    </>
  );
}

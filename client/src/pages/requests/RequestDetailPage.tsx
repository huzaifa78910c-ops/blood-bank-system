/**
 * One blood request. Requesters see the status, timeline and what was
 * issued (FR-08). Blood bank staff also approve, reject with a reason, and
 * issue units: the system proposes compatible units with the earliest
 * expiry (UC-06 step 3), staff confirm with the recipient's name (step 4).
 */
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Megaphone } from 'lucide-react';
import { issueRequestSchema, rejectRequestSchema } from '@bbms/shared';
import { api, qs } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Badge, Button, Card, ConfirmDialog, PageHeader, Spinner, TextField } from '../../components/ui';
import { formatDateTime, fromApiError, validate, type FieldErrors } from '../../lib/forms';
import { formatDate } from '../donors/types';
import { RequestStatusBadge, UrgencyBadge } from './RequestBadges';
import type { IssuedUnit, RequestDetail } from './types';

export function RequestDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const created = Boolean((location.state as { created?: boolean } | null)?.created);
  const staff = user?.role === 'BB_STAFF' || user?.role === 'BB_ADMIN';
  // Kept here so the result stays visible after the actions panel closes (e.g. once rejected).
  const [message, setMessage] = useState<Notice>(null);
  useEffect(() => setMessage(null), [id]);
  const q = useQuery({ queryKey: ['requests', id], queryFn: async () => (await api.get<{ data: RequestDetail }>(`/requests/${id}`)).data });
  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <Alert tone="error">{(q.error as Error)?.message ?? 'Request not found.'}</Alert>;
  const r = q.data;
  const outstanding = r.unitsRequested - r.unitsIssued;

  return (
    <>
      <Link to="/app/requests" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {staff ? 'Blood requests' : 'My requests'}
      </Link>
      <PageHeader
        title={`Request ${r.requestCode}`}
        description={`${r.patientName} · ${r.hospitalName}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <UrgencyBadge urgency={r.urgency} />
            <RequestStatusBadge status={r.status} />
            {staff && (r.status === 'Pending' || r.status === 'Approved') && (
              <Link
                to={`/app/donor-alerts/new?requestId=${r.id}&bloodGroup=${encodeURIComponent(r.bloodGroup)}`}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Megaphone className="h-4 w-4" aria-hidden="true" /> Find donors
              </Link>
            )}
          </div>
        }
      />
      {message && <Alert tone={message.tone} className="mb-4">{message.text}</Alert>}
      {created && (
        <Alert tone={r.shortageFlagged ? 'warning' : 'success'} className="mb-4">
          {r.shortageFlagged
            ? 'Request submitted. There is not enough compatible stock right now, so the blood bank has been alerted. Your request stays Pending.'
            : 'Request submitted. The blood bank will review it.'}
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Details">
          <dl className="space-y-2 text-sm">
            {[
              ['Blood group', <Badge key="g" tone="red">{r.bloodGroup}</Badge>],
              ['Units', `${r.unitsIssued} of ${r.unitsRequested} issued`],
              ['Needed by', formatDate(r.requiredDate)],
              ['Requested by', `${r.requesterName} (${r.requesterRole})`],
              ['Submitted', formatDateTime(r.createdAt)],
              ['Notes', r.notes ?? '—'],
              ...(r.rejectionReason ? [['Rejection reason', r.rejectionReason]] : []),
            ].map(([k, v]) => (
              <div key={String(k)} className="flex justify-between gap-3">
                <dt className="text-slate-500">{k}</dt>
                <dd className="text-right font-medium text-slate-900">{v}</dd>
              </div>
            ))}
          </dl>
          {r.shortageFlagged && r.status === 'Pending' && <Alert tone="warning" className="mt-3">Shortage flagged when this request was made.</Alert>}
        </Card>

        <Card title="Status history" className="lg:col-span-2">
          <ol className="relative space-y-4 border-l border-slate-200 pl-5">
            {r.timeline.map((t, i) => (
              <li key={i}>
                <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-brand-500" aria-hidden="true" />
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <RequestStatusBadge status={t.toStatus} />
                  <span className="text-slate-500">{formatDateTime(t.changedAt)}</span>
                  <span className="text-xs text-slate-500">by {t.changedBy}</span>
                </div>
                {t.note && <p className="mt-1 text-sm text-slate-700">{t.note}</p>}
              </li>
            ))}
          </ol>
        </Card>

        {r.issues.length > 0 && (
          <Card title="Issued blood" className="lg:col-span-3">
            <div className="space-y-4">
              {r.issues.map((iss) => (
                <div key={iss.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                  <p className="font-medium text-slate-900">
                    {iss.units.length} unit(s) to {iss.recipientName} on {formatDateTime(iss.issuedAt)}
                  </p>
                  <p className="text-xs text-slate-500">Issued by {iss.issuedBy}</p>
                  <UnitList units={iss.units} />
                </div>
              ))}
            </div>
          </Card>
        )}

        {staff && (r.status === 'Pending' || r.status === 'Approved') && <StaffActions request={r} outstanding={outstanding} setMessage={setMessage} />}
      </div>
    </>
  );
}

function UnitList({ units }: { units: IssuedUnit[] }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-2">
      {units.map((u) => (
        <li key={u.id} className="rounded-md bg-slate-50 px-2 py-1 font-mono text-xs text-slate-700">
          {u.unitCode} · {u.bloodGroup} · exp {formatDate(u.expiryDate)}
        </li>
      ))}
    </ul>
  );
}

type Notice = { tone: 'success' | 'error'; text: string } | null;

function StaffActions({ request, outstanding, setMessage }: { request: RequestDetail; outstanding: number; setMessage: (m: Notice) => void }) {
  const queryClient = useQueryClient();
  const [rejectReason, setRejectReason] = useState('');
  const [units, setUnits] = useState(String(outstanding));
  const [recipient, setRecipient] = useState(request.patientName);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [confirm, setConfirm] = useState<'approve' | 'reject' | 'issue' | null>(null);

  const n = Math.max(1, Math.min(Number(units) || 1, outstanding));
  const preview = useQuery({
    queryKey: ['requests', request.id, 'preview', n],
    queryFn: () => api.get<{ outstanding: number; totalCompatible: number; units: IssuedUnit[] }>(`/requests/${request.id}/issue-preview${qs({ units: n })}`),
    enabled: request.status === 'Approved',
  });

  const act = useMutation({
    mutationFn: async (action: 'approve' | 'reject' | 'issue') => {
      if (action === 'approve') return api.post<{ data: RequestDetail }>(`/requests/${request.id}/approve`);
      if (action === 'reject') return api.post<{ data: RequestDetail }>(`/requests/${request.id}/reject`, { reason: rejectReason });
      return api.post<{ data: RequestDetail }>(`/requests/${request.id}/issue`, { units: Number(units), recipientName: recipient });
    },
    onSuccess: async (res, action) => {
      setConfirm(null);
      queryClient.setQueryData(['requests', String(request.id)], res.data);
      await queryClient.invalidateQueries({ queryKey: ['requests'] });
      await queryClient.invalidateQueries({ queryKey: ['inventory'] });
      const text =
        action === 'approve'
          ? 'Request approved. You can now issue units.'
          : action === 'reject'
            ? 'Request rejected. The requester has been told.'
            : res.data.status === 'Fulfilled'
              ? 'Units issued. The request is Fulfilled and stock has been reduced.'
              : `Units issued. ${res.data.unitsRequested - res.data.unitsIssued} unit(s) still to issue.`;
      setMessage({ tone: 'success', text });
      setUnits(String(res.data.unitsRequested - res.data.unitsIssued));
    },
    onError: (err) => {
      setConfirm(null);
      const { fields, message: text } = fromApiError(err);
      setErrors(fields);
      setMessage({ tone: 'error', text });
    },
  });

  const totalCompatible = preview.data?.totalCompatible ?? 0;
  return (
    <Card title="Blood bank actions" className="lg:col-span-3">
      <div className="grid gap-6 lg:grid-cols-2">
        {request.status === 'Pending' && (
          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-900">Approve</h3>
            <p className="mb-3 text-sm text-slate-600">Check the request details and stock, then approve to start issuing.</p>
            <Button onClick={() => setConfirm('approve')}>Approve request</Button>
          </div>
        )}
        {request.status === 'Approved' && (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              setMessage(null);
              const { errors: fe } = validate(issueRequestSchema, { units, recipientName: recipient });
              if (Number(units) > outstanding) fe.units = `At most ${outstanding}`;
              setErrors(fe);
              if (Object.keys(fe).length === 0) setConfirm('issue');
            }}
            className="space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">Issue blood</h3>
            <p className="text-sm text-slate-600">
              {outstanding} unit(s) still needed · {totalCompatible} compatible unit(s) in stock
            </p>
            {preview.data && totalCompatible < outstanding && (
              <Alert tone="warning">Not enough stock for the whole request. Issue what is available now, or keep the request Approved until stock arrives.</Alert>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField label="Units to issue" type="number" min={1} max={outstanding} value={units} onChange={(e) => setUnits(e.target.value)} error={errors.units} required />
              <TextField label="Recipient name" value={recipient} onChange={(e) => setRecipient(e.target.value)} error={errors.recipientName} required />
            </div>
            <div className="text-sm">
              <p className="font-medium text-slate-700">Units the system will issue (earliest expiry first):</p>
              {preview.isFetching ? <Spinner /> : preview.data && preview.data.units.length > 0 ? <UnitList units={preview.data.units} /> : <p className="text-slate-500">No compatible units available.</p>}
            </div>
            <Button type="submit" disabled={!preview.data || preview.data.units.length === 0}>
              Issue units
            </Button>
          </form>
        )}
        {request.unitsIssued === 0 && (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              setMessage(null);
              const { errors: fe } = validate(rejectRequestSchema, { reason: rejectReason });
              setErrors(fe);
              if (!fe.reason) setConfirm('reject');
            }}
            className="space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">Reject</h3>
            <TextField label="Reason" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} error={errors.reason} required />
            <Button type="submit" variant="danger">
              Reject request
            </Button>
          </form>
        )}
      </div>
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'approve' ? 'Approve this request?' : confirm === 'reject' ? 'Reject this request?' : `Issue ${units} unit(s)?`}
        confirmLabel={confirm === 'approve' ? 'Approve' : confirm === 'reject' ? 'Reject' : 'Issue'}
        tone={confirm === 'reject' ? 'danger' : 'primary'}
        loading={act.isPending}
        onConfirm={() => confirm && act.mutate(confirm)}
        onCancel={() => setConfirm(null)}
      >
        {confirm === 'issue'
          ? `The ${units} compatible unit(s) with the earliest expiry will be issued to ${recipient} and removed from stock.`
          : confirm === 'reject'
            ? 'The requester will see the reason.'
            : 'The requester will be told that the request was approved.'}
      </ConfirmDialog>
    </Card>
  );
}

/**
 * Blood bank staff view of one donor (FR-03, FR-04, UC-02):
 * eligibility with "Check eligibility", profile corrections, confirming the
 * last donation date (UC-02 2a) and, for the Blood Bank Administrator,
 * clearing a failed-screening flag.
 */
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { clearScreeningFlagSchema, localToday, type DonorProfileInput } from '@bbms/shared';
import { api } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Badge, Button, Card, ConfirmDialog, PageHeader, Spinner, TextField } from '../../components/ui';
import { formatDateTime, fromApiError, validate } from '../../lib/forms';
import { DonorProfileForm, initialValues } from './DonorProfileForm';
import { EligibilityPanel } from './EligibilityPanel';
import { formatDate, type DonorDetail } from './types';

export function DonorDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const key = ['donors', id];
  const query = useQuery({ queryKey: key, queryFn: async () => (await api.get<{ data: DonorDetail }>(`/donors/${id}`)).data });
  const donor = query.data;

  const setDonor = async (d: DonorDetail) => {
    queryClient.setQueryData(key, d);
    await queryClient.invalidateQueries({ queryKey: ['donors', 'list'] });
  };

  const check = useMutation({
    mutationFn: () => api.post<{ data: DonorDetail }>(`/donors/${id}/eligibility-check`),
    onSuccess: (res) => setDonor(res.data),
  });

  if (query.isLoading) return <Spinner />;
  if (query.isError || !donor) return <Alert tone="error">{(query.error as Error)?.message ?? 'Donor not found.'}</Alert>;

  return (
    <>
      <Link to="/app/donors" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All donors
      </Link>
      <PageHeader
        title={donor.fullName}
        description={`${donor.email} · ${donor.phone}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="blue">Donor ID {donor.donorCode}</Badge>
            <Badge tone="red">{donor.bloodGroup}</Badge>
            {!donor.accountActive && <Badge tone="amber">Account inactive</Badge>}
            {donor.eligibility.eligible && donor.accountActive && (
              <Link
                to={`/app/donations/new?donorId=${donor.id}`}
                className="rounded-xl bg-brand-600 px-3.5 py-2 text-sm font-semibold text-white shadow-md shadow-brand-600/25 transition-all hover:-translate-y-0.5 hover:shadow-lg"
              >
                Record donation
              </Link>
            )}
          </div>
        }
      />
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-2">
          <EligibilityPanel donor={donor} onCheck={() => check.mutate()} checking={check.isPending} audience="staff" />
          {check.isError && <Alert tone="error">{fromApiError(check.error).message}</Alert>}
          <LastDonationCard donor={donor} onSaved={setDonor} />
          {(donor.screeningFlagged || donor.screeningFlagClearedAt) && (
            <ScreeningFlagCard donor={donor} canClear={user?.role === 'BB_ADMIN'} onSaved={setDonor} />
          )}
        </div>
        <Card title="Profile" className="lg:col-span-3">
          <DonorProfileForm
            key={`${donor.id}-${donor.bloodGroup}`}
            initial={initialValues(donor)}
            submitLabel="Save changes"
            lastDonationEditable={false}
            onSubmit={async (data: DonorProfileInput) => {
              const res = await api.put<{ data: DonorDetail }>(`/donors/${donor.id}`, data);
              await setDonor(res.data);
            }}
          />
        </Card>
      </div>
    </>
  );
}

function LastDonationCard({ donor, onSaved }: { donor: DonorDetail; onSaved: (d: DonorDetail) => Promise<void> }) {
  const [date, setDate] = useState(donor.lastDonationDate ?? '');
  const [never, setNever] = useState(!donor.lastDonationDate);
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const save = useMutation({
    mutationFn: () => api.put<{ data: DonorDetail }>(`/donors/${donor.id}/last-donation`, { lastDonationDate: never ? null : date }),
    onSuccess: async (res) => {
      await onSaved(res.data);
      setMessage({ tone: 'success', text: 'Last donation confirmed.' });
    },
    onError: (err) => {
      const { fields, message: text } = fromApiError(err);
      setError(fields.lastDonationDate);
      setMessage({ tone: 'error', text });
    },
  });

  return (
    <Card title="Last donation">
      <p className="mb-3 text-sm text-slate-600">
        Recorded: <span className="font-medium text-slate-900">{donor.lastDonationDate ? formatDate(donor.lastDonationDate) : 'none'}</span>{' '}
        {donor.lastDonationConfirmed ? <Badge tone="green">Confirmed</Badge> : <Badge tone="amber">Not confirmed</Badge>}
      </p>
      <form
        noValidate
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setError(undefined);
          setMessage(null);
          if (!never && !date) return setError('Enter the date or tick "Never donated"');
          save.mutate();
        }}
      >
        {message && <Alert tone={message.tone}>{message.text}</Alert>}
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} className="h-4 w-4 rounded border-slate-300" />
          Never donated before
        </label>
        {!never && (
          <TextField label="Last donation date" type="date" max={localToday()} value={date} onChange={(e) => setDate(e.target.value)} error={error} required />
        )}
        <Button type="submit" variant="secondary" loading={save.isPending}>
          Confirm last donation
        </Button>
      </form>
    </Card>
  );
}

function ScreeningFlagCard({ donor, canClear, onSaved }: { donor: DonorDetail; canClear: boolean; onSaved: (d: DonorDetail) => Promise<void> }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const clear = useMutation({
    mutationFn: () => api.post<{ data: DonorDetail }>(`/donors/${donor.id}/clear-screening-flag`, { reason }),
    onSuccess: async (res) => {
      setConfirming(false);
      setReason('');
      await onSaved(res.data);
      setMessage({ tone: 'success', text: 'Screening flag cleared.' });
    },
    onError: (err) => {
      setConfirming(false);
      setMessage({ tone: 'error', text: fromApiError(err).message });
    },
  });

  if (!donor.screeningFlagged) {
    return (
      <Card title="Screening flag">
        {message && <Alert tone={message.tone} className="mb-3">{message.text}</Alert>}
        <p className="text-sm text-slate-600">
          Cleared on {formatDateTime(donor.screeningFlagClearedAt)}. Reason: {donor.screeningFlagClearedReason}
        </p>
      </Card>
    );
  }

  return (
    <Card title="Screening flag">
      <Alert tone="warning">
        A donation failed screening{donor.screeningFlaggedAt ? ` (${formatDateTime(donor.screeningFlaggedAt)})` : ''}. The donor cannot donate until a
        Blood Bank Administrator reviews and clears this flag.
      </Alert>
      {message && <Alert tone={message.tone} className="mt-3">{message.text}</Alert>}
      {canClear ? (
        <form
          noValidate
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const { errors } = validate(clearScreeningFlagSchema, { reason });
            setError(errors.reason);
            if (!errors.reason) setConfirming(true);
          }}
        >
          <TextField label="Reason for clearing" value={reason} onChange={(e) => setReason(e.target.value)} error={error} required />
          <Button type="submit" variant="danger">
            Clear flag
          </Button>
        </form>
      ) : (
        <p className="mt-3 text-sm text-slate-600">Only a Blood Bank Administrator can clear this flag.</p>
      )}
      <ConfirmDialog
        open={confirming}
        title="Clear the screening flag?"
        confirmLabel="Clear flag"
        loading={clear.isPending}
        onConfirm={() => clear.mutate()}
        onCancel={() => setConfirming(false)}
      >
        The donor will be allowed to donate again if all other rules are met. This is recorded in the audit log.
      </ConfirmDialog>
    </Card>
  );
}

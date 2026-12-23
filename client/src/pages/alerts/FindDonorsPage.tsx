/**
 * FR-11 / UC-07 steps 3 to 5 (blood bank staff): pick the patient's blood
 * group, see eligible donors whose group can give to it, choose who to
 * contact and how (email, SMS or both), and send the alert.
 * Opened from a request (?requestId=&bloodGroup=) or from the sidebar.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Send } from 'lucide-react';
import { ALERT_CHANNEL_VALUES, BLOOD_GROUPS, sendDonorAlertSchema } from '@bbms/shared';
import { api, qs } from '../../api/client';
import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, PageHeader, SelectField, Spinner, TextAreaField, TextField } from '../../components/ui';
import { fromApiError, validate, type FieldErrors } from '../../lib/forms';
import { formatDate } from '../donors/types';
import type { Candidate, DonorAlert } from './types';

export function FindDonorsPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const requestId = params.get('requestId') ?? '';
  const [bloodGroup, setBloodGroup] = useState(params.get('bloodGroup') ?? '');
  const [city, setCity] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [channels, setChannels] = useState<Set<string>>(new Set(['Email', 'SMS']));
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    if (bloodGroup) setMessage(`Blood group ${bloodGroup} is urgently needed at our blood bank. If you are able to donate in the next few days, please let us know.`);
    setSelected(new Set());
  }, [bloodGroup]);

  const q = useQuery({
    queryKey: ['donor-alerts', 'candidates', { bloodGroup, city, requestId }],
    queryFn: () => api.get<{ compatibleGroups: string[]; data: Candidate[] }>(`/donor-alerts/candidates${qs({ bloodGroup, city, requestId })}`),
    enabled: Boolean(bloodGroup),
  });
  const candidates = useMemo(() => q.data?.data ?? [], [q.data]);

  const sendAlert = useMutation({
    mutationFn: (body: unknown) => api.post<{ data: DonorAlert }>('/donor-alerts', body),
    onSuccess: (res) => navigate(`/app/donor-alerts/${res.data.id}`, { state: { sent: true } }),
    onError: (err) => {
      setConfirm(false);
      const { fields, message: text } = fromApiError(err);
      setErrors(fields);
      setError(text);
    },
  });

  const body = { bloodGroup, requestId: requestId || undefined, donorIds: [...selected], channels: [...channels], message };
  const toggle = <T,>(set: Set<T>, value: T, update: (s: Set<T>) => void) => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    update(next);
  };
  const allSelected = candidates.length > 0 && candidates.every((c) => selected.has(c.id));

  return (
    <>
      <Link to={requestId ? `/app/requests/${requestId}` : '/app/donor-alerts'} className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {requestId ? 'Back to the request' : 'Donor alerts'}
      </Link>
      <PageHeader title="Find donors" description="Only donors who are eligible today and whose blood group can be given to the patient are listed." />
      {error && <Alert tone="error" className="mb-4">{error}</Alert>}
      <Card>
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField label="Patient blood group" value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)} required>
            <option value="">Choose…</option>
            {BLOOD_GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </SelectField>
          <TextField label="City (optional)" value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Lahore" />
          {q.data && (
            <div className="text-sm text-slate-600 sm:pt-7">
              Can receive from: <span className="font-medium text-slate-900">{q.data.compatibleGroups.join(', ')}</span>
            </div>
          )}
        </div>

        {!bloodGroup && <EmptyState>Choose the patient's blood group to see matching donors.</EmptyState>}
        {q.isFetching && <Spinner />}
        {q.isError && <Alert tone="error" className="mt-4">{(q.error as Error).message}</Alert>}
        {q.data && candidates.length === 0 && <EmptyState>No eligible donors match. Try another city, or leave the city empty.</EmptyState>}
        {candidates.length > 0 && (
          <div className="mt-4 overflow-x-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3">
                    <input
                      type="checkbox"
                      aria-label="Select all donors"
                      checked={allSelected}
                      onChange={() => setSelected(allSelected ? new Set() : new Set(candidates.map((c) => c.id)))}
                    />
                  </th>
                  <th className="py-2 pr-3 font-medium">Donor</th>
                  <th className="py-2 pr-3 font-medium">Group</th>
                  <th className="py-2 pr-3 font-medium">City</th>
                  <th className="py-2 pr-3 font-medium">Phone / email</th>
                  <th className="py-2 pr-3 font-medium">Last donation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {candidates.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3">
                      <input type="checkbox" aria-label={`Select ${c.fullName}`} checked={selected.has(c.id)} onChange={() => toggle(selected, c.id, setSelected)} />
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="font-medium text-slate-900">{c.fullName}</span>
                      <div className="font-mono text-xs text-slate-500">{c.donorCode}</div>
                      {c.alreadyAlerted && <Badge tone="blue">Already alerted for this request</Badge>}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={c.exactMatch ? 'red' : 'gray'}>{c.bloodGroup}</Badge>
                    </td>
                    <td className="py-2.5 pr-3">{c.city}</td>
                    <td className="py-2.5 pr-3">
                      {c.phone}
                      <div className="text-xs text-slate-500">{c.email}</div>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600">{c.lastDonationDate ? formatDate(c.lastDonationDate) : 'Never'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {errors.donorIds && <p className="mt-2 text-sm text-red-700" role="alert">{errors.donorIds}</p>}
      </Card>

      {candidates.length > 0 && (
        <Card title="Alert" className="mt-6">
          <form
            noValidate
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setError('');
              const { errors: fe } = validate(sendDonorAlertSchema, body);
              setErrors(fe);
              if (Object.keys(fe).length === 0) setConfirm(true);
            }}
          >
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-slate-700">Send by</legend>
              <div className="flex gap-6">
                {ALERT_CHANNEL_VALUES.map((ch) => (
                  <label key={ch} className="inline-flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={channels.has(ch)} onChange={() => toggle(channels, ch, setChannels)} /> {ch === 'Email' ? 'Email' : 'SMS'}
                  </label>
                ))}
              </div>
              {errors.channels && <p className="mt-1 text-sm text-red-700" role="alert">{errors.channels}</p>}
            </fieldset>
            <TextAreaField label="Message" value={message} onChange={(e) => setMessage(e.target.value)} error={errors.message} maxLength={500} required hint="A link to accept or decline is added to every message." />
            <Button type="submit">
              <Send className="h-4 w-4" aria-hidden="true" /> Send to {selected.size} donor(s)
            </Button>
          </form>
        </Card>
      )}
      <ConfirmDialog
        open={confirm}
        title="Send donor alert?"
        confirmLabel="Send alert"
        tone="primary"
        loading={sendAlert.isPending}
        onConfirm={() => sendAlert.mutate(body)}
        onCancel={() => setConfirm(false)}
      >
        {selected.size} donor(s) will get this message by {[...channels].join(' and ')}.
      </ConfirmDialog>
    </>
  );
}

/**
 * FR-05 / UC-03 record a donation:
 *   1. find the donor (name, Donor ID or phone);
 *   2. see eligibility; the form is blocked when the donor is not eligible (2a);
 *   3. confirm the blood group, enter date, volume and unit ID;
 *   4. record the screening result (Failed needs a note);
 *   5. optionally link it to a donation camp held that day (FR-16).
 * The server checks everything again inside one transaction.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Search } from 'lucide-react';
import { localToday, recordDonationSchema } from '@bbms/shared';
import { api, qs, type Paged } from '../../api/client';
import { Alert, Badge, Button, Card, PageHeader, SelectField, Spinner, TextField } from '../../components/ui';
import { fromApiError, validate, type FieldErrors } from '../../lib/forms';
import { EligibilityBadge } from '../donors/EligibilityBadge';
import { formatDate, type Donor, type DonorDetail } from '../donors/types';
import type { Donation } from '../inventory/types';

interface DonationConfig {
  minVolumeMl: number;
  maxVolumeMl: number;
  defaultVolumeMl: number;
  shelfLifeDays: number;
}

export function RecordDonationPage() {
  const [params, setParams] = useSearchParams();
  const donorId = params.get('donorId');
  return (
    <>
      <Link to="/app/donations" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Donations
      </Link>
      <PageHeader title="Record donation" description="Only eligible donors can donate. Only units that pass screening enter stock." />
      {donorId ? (
        <DonationForm donorId={donorId} onChangeDonor={() => setParams({})} />
      ) : (
        <DonorPicker onPick={(id) => setParams({ donorId: String(id) })} />
      )}
    </>
  );
}

function DonorPicker({ onPick }: { onPick: (id: number) => void }) {
  const [search, setSearch] = useState('');
  const q = useQuery({
    queryKey: ['donors', 'list', { search, pick: true }],
    queryFn: () => api.get<Paged<Donor>>(`/donors${qs({ search, pageSize: 10 })}`),
    enabled: search.trim().length >= 2,
  });
  return (
    <Card title="1. Find the donor">
      <div className="relative max-w-md">
        <TextField label="Search" placeholder="Name, Donor ID or phone" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
        <Search className="pointer-events-none absolute right-3 top-9 h-4 w-4 text-slate-400" aria-hidden="true" />
      </div>
      {q.isFetching && <Spinner />}
      {q.data && q.data.data.length === 0 && <p className="mt-4 text-sm text-slate-500">No donors found.</p>}
      {q.data && q.data.data.length > 0 && (
        <ul className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200">
          {q.data.data.map((d) => (
            <li key={d.id}>
              <button type="button" onClick={() => onPick(d.id)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50">
                <span>
                  <span className="font-medium text-slate-900">{d.fullName}</span>
                  <span className="ml-2 font-mono text-xs text-slate-500">{d.donorCode}</span>
                  <span className="block text-xs text-slate-500">{d.phone} · {d.city}</span>
                </span>
                <span className="flex items-center gap-2">
                  <Badge tone="red">{d.bloodGroup}</Badge>
                  <EligibilityBadge status={d.eligibilityStatus} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function DonationForm({ donorId, onChangeDonor }: { donorId: string; onChangeDonor: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const donorQ = useQuery({ queryKey: ['donors', donorId], queryFn: async () => (await api.get<{ data: DonorDetail }>(`/donors/${donorId}`)).data });
  const config = useQuery({ queryKey: ['donations', 'config'], queryFn: () => api.get<DonationConfig>('/donations/config') });
  const [values, setValues] = useState({ donationDate: localToday(), volumeMl: '', unitCode: '', screeningResult: '', screeningNotes: '', campId: '' });
  // Camps held on the chosen date (not cancelled) can be linked to the donation.
  const camps = useQuery({
    queryKey: ['camps', 'on', values.donationDate],
    queryFn: () => api.get<Paged<{ id: number; name: string; city: string; status: string }>>(`/camps${qs({ from: values.donationDate, to: values.donationDate, pageSize: 50 })}`),
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(values.donationDate),
  });
  const campOptions = (camps.data?.data ?? []).filter((c) => c.status !== 'Cancelled');
  const [groupVerified, setGroupVerified] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (config.data && values.volumeMl === '') setValues((v) => ({ ...v, volumeMl: String(config.data.defaultVolumeMl) }));
  }, [config.data, values.volumeMl]);

  if (donorQ.isLoading || config.isLoading) return <Spinner />;
  if (donorQ.isError || !donorQ.data) return <Alert tone="error">{(donorQ.error as Error)?.message ?? 'Donor not found.'}</Alert>;
  const donor = donorQ.data;
  const eligible = donor.eligibility.eligible;
  const set = (key: keyof typeof values) => (e: { target: { value: string } }) => {
    setValues({ ...values, [key]: e.target.value, ...(key === 'donationDate' ? { campId: '' } : {}) });
    if (errors[key]) setErrors({ ...errors, [key]: '' });
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    const { data, errors: fieldErrors } = validate(recordDonationSchema, {
      donorId: donor.id,
      bloodGroup: donor.bloodGroup,
      ...values,
      screeningResult: values.screeningResult || undefined,
    });
    if (!groupVerified) fieldErrors.groupVerified = `Confirm the donor's blood group is ${donor.bloodGroup}`;
    const cfg = config.data;
    if (cfg && data && (data.volumeMl < cfg.minVolumeMl || data.volumeMl > cfg.maxVolumeMl)) {
      fieldErrors.volumeMl = `Must be ${cfg.minVolumeMl} to ${cfg.maxVolumeMl} mL`;
    }
    setErrors(fieldErrors);
    if (!data || Object.keys(fieldErrors).length) return;
    setBusy(true);
    try {
      const res = await api.post<{ data: Donation }>('/donations', data);
      await queryClient.invalidateQueries({ queryKey: ['donors'] });
      await queryClient.invalidateQueries({ queryKey: ['inventory'] });
      await queryClient.invalidateQueries({ queryKey: ['donations'] });
      void navigate(`/app/donations/${res.data.id}`, { replace: true, state: { created: true } });
    } catch (err) {
      const { fields, message: text } = fromApiError(err);
      setErrors(fields);
      setMessage(text);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card title="Donor" actions={<Button variant="ghost" onClick={onChangeDonor}>Change</Button>}>
        <p className="font-semibold text-slate-900">{donor.fullName}</p>
        <p className="font-mono text-xs text-slate-500">{donor.donorCode}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Badge tone="red">{donor.bloodGroup}</Badge>
          <EligibilityBadge status={donor.eligibility.status} />
        </div>
        <dl className="mt-3 space-y-1 text-sm">
          <div className="flex justify-between">
            <dt className="text-slate-500">Last donation</dt>
            <dd>{donor.lastDonationDate ? formatDate(donor.lastDonationDate) : 'None'}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500">Age / weight</dt>
            <dd>
              {donor.eligibility.age} y / {donor.weightKg} kg
            </dd>
          </div>
        </dl>
        <Link to={`/app/donors/${donor.id}`} className="mt-3 inline-block text-sm font-medium text-brand-700 hover:underline">
          Open donor record
        </Link>
      </Card>

      <Card title="2. Donation and screening" className="lg:col-span-2">
        {!eligible ? (
          <Alert tone="error">
            <p className="font-semibold">This donor cannot donate today.</p>
            <ul className="mt-1 list-disc pl-5">
              {donor.eligibility.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            {donor.eligibility.nextEligibleDate && <p className="mt-1">Next eligible date: {formatDate(donor.eligibility.nextEligibleDate)}</p>}
          </Alert>
        ) : (
          <form onSubmit={submit} noValidate className="space-y-4">
            {message && <Alert tone="error">{message}</Alert>}
            {donor.eligibility.needsLastDonationConfirmation && (
              <Alert tone="warning">
                The last donation date is not confirmed. Ask the donor and confirm it on the donor record if they donated elsewhere.
              </Alert>
            )}
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={groupVerified} onChange={(e) => setGroupVerified(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300" />
              <span>
                I verified the donor&apos;s blood group is <strong>{donor.bloodGroup}</strong>.
                {(errors.groupVerified || errors.bloodGroup) && (
                  <span className="block text-xs text-red-700" role="alert">
                    {errors.groupVerified ?? errors.bloodGroup}
                  </span>
                )}
              </span>
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Donation date" type="date" max={localToday()} value={values.donationDate} onChange={set('donationDate')} error={errors.donationDate} required />
              <TextField
                label="Volume (mL)"
                type="number"
                min={config.data?.minVolumeMl}
                max={config.data?.maxVolumeMl}
                value={values.volumeMl}
                onChange={set('volumeMl')}
                error={errors.volumeMl}
                hint={config.data ? `${config.data.minVolumeMl} to ${config.data.maxVolumeMl} mL` : undefined}
                required
              />
              <TextField
                label="Unit ID"
                value={values.unitCode}
                onChange={set('unitCode')}
                error={errors.unitCode}
                hint="As printed on the blood bag label"
                autoComplete="off"
                required
              />
              <SelectField label="Screening result" value={values.screeningResult} onChange={set('screeningResult')} error={errors.screeningResult} required>
                <option value="">Choose</option>
                <option value="Passed">Passed: add to stock</option>
                <option value="Failed">Failed: discard and flag donor</option>
              </SelectField>
            </div>
            <TextField
              label={values.screeningResult === 'Failed' ? 'Screening notes (required)' : 'Screening notes'}
              value={values.screeningNotes}
              onChange={set('screeningNotes')}
              error={errors.screeningNotes}
            />
            {campOptions.length > 0 && (
              <SelectField label="Donation camp" value={values.campId} onChange={set('campId')} error={errors.campId}>
                <option value="">Not at a camp</option>
                {campOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.city})
                  </option>
                ))}
              </SelectField>
            )}
            {config.data && <p className="text-xs text-slate-500">A unit that passes screening expires {config.data.shelfLifeDays} days after the donation date.</p>}
            <Button type="submit" loading={busy}>
              Save donation
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}

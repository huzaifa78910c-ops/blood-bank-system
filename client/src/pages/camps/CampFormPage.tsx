/**
 * FR-16 / UC-08 step 5 (Blood Bank Administrator): plan or edit a camp.
 * The shortage panel suggests target groups and cities with eligible
 * donors; groups passed in ?groups= (from the shortage report) are
 * pre-selected.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { BLOOD_GROUPS, addDays, campSchema, localToday, MAX_CAMP_DAYS_AHEAD, type BloodGroup } from '@bbms/shared';
import { api } from '../../api/client';
import { Alert, Badge, Button, Card, PageHeader, Spinner, TextAreaField, TextField } from '../../components/ui';
import { fromApiError, validate, type FieldErrors } from '../../lib/forms';
import type { CampDetail, CampSuggestions } from './types';

export function CampFormPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const preset = (params.get('groups') ?? '').split(',').filter((g): g is BloodGroup => (BLOOD_GROUPS as readonly string[]).includes(g));
  const [values, setValues] = useState({ name: '', campDate: addDays(localToday(), 7), location: '', city: '', notes: '' });
  const [groups, setGroups] = useState<Set<BloodGroup>>(new Set(preset));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const existing = useQuery({ queryKey: ['camps', id], queryFn: async () => (await api.get<{ data: CampDetail }>(`/camps/${id}`)).data, enabled: editing });
  const suggestions = useQuery({ queryKey: ['camps', 'suggestions'], queryFn: async () => (await api.get<{ data: CampSuggestions }>('/camps/suggestions')).data });

  useEffect(() => {
    const c = existing.data;
    if (!c) return;
    setValues({ name: c.name, campDate: c.campDate, location: c.location, city: c.city, notes: c.notes ?? '' });
    setGroups(new Set(c.targetGroups));
  }, [existing.data]);

  if (editing && existing.isLoading) return <Spinner />;
  if (editing && existing.data && existing.data.status !== 'Planned') return <Alert tone="warning">A {existing.data.status.toLowerCase()} camp cannot be changed.</Alert>;

  const set = (key: keyof typeof values) => (e: { target: { value: string } }) => {
    setValues({ ...values, [key]: e.target.value });
    if (errors[key]) setErrors({ ...errors, [key]: '' });
  };
  const toggle = (g: BloodGroup) => {
    const next = new Set(groups);
    if (next.has(g)) next.delete(g);
    else next.add(g);
    setGroups(next);
    if (errors.targetGroups) setErrors({ ...errors, targetGroups: '' });
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage('');
    const { data, errors: fe } = validate(campSchema, { ...values, targetGroups: BLOOD_GROUPS.filter((g) => groups.has(g)) });
    setErrors(fe);
    if (!data || Object.keys(fe).length) return;
    setBusy(true);
    try {
      const res = editing ? await api.put<{ data: CampDetail }>(`/camps/${id}`, data) : await api.post<{ data: CampDetail }>('/camps', data);
      await queryClient.invalidateQueries({ queryKey: ['camps'] });
      void navigate(`/app/camps/${res.data.id}`, { replace: true, state: { saved: editing ? 'updated' : 'planned' } });
    } catch (err) {
      const { fields, message: text } = fromApiError(err);
      setErrors(fields);
      setMessage(text);
    } finally {
      setBusy(false);
    }
  }

  const s = suggestions.data;
  return (
    <>
      <Link to={editing ? `/app/camps/${id}` : '/app/camps'} className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {editing ? 'Back to the camp' : 'Donation camps'}
      </Link>
      <PageHeader title={editing ? 'Edit camp' : 'Plan a donation camp'} description="Choose the date, place and the blood groups you most need." />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Camp details" className="lg:col-span-2">
          <form onSubmit={submit} noValidate className="space-y-4">
            {message && <Alert tone="error">{message}</Alert>}
            <TextField label="Camp name" value={values.name} onChange={set('name')} error={errors.name} placeholder="e.g. University blood drive" required />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Date" type="date" min={localToday()} max={addDays(localToday(), MAX_CAMP_DAYS_AHEAD)} value={values.campDate} onChange={set('campDate')} error={errors.campDate} required />
              <TextField label="City" value={values.city} onChange={set('city')} error={errors.city} required />
            </div>
            <TextField label="Venue / address" value={values.location} onChange={set('location')} error={errors.location} required />
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-slate-700">
                Target blood groups <span className="text-brand-600">*</span>
              </legend>
              <div className="flex flex-wrap gap-2">
                {BLOOD_GROUPS.map((g) => (
                  <label
                    key={g}
                    className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${groups.has(g) ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-300 bg-white text-slate-700'}`}
                  >
                    <input type="checkbox" checked={groups.has(g)} onChange={() => toggle(g)} aria-label={`Target ${g}`} /> {g}
                  </label>
                ))}
              </div>
              {errors.targetGroups && (
                <p className="mt-1 text-sm text-red-700" role="alert">
                  {errors.targetGroups}
                </p>
              )}
            </fieldset>
            <TextAreaField label="Notes" value={values.notes} onChange={set('notes')} error={errors.notes} maxLength={1000} />
            <Button type="submit" loading={busy}>
              {editing ? 'Save changes' : 'Plan camp'}
            </Button>
          </form>
        </Card>

        <Card title="Shortage data">
          {suggestions.isLoading && <Spinner />}
          {suggestions.isError && <Alert tone="error">{(suggestions.error as Error).message}</Alert>}
          {s && (
            <div className="space-y-4 text-sm">
              <p className="text-slate-600">
                From the shortage report for {s.from} to {s.to}.
              </p>
              {s.groups.length === 0 ? (
                <Alert tone="success">No blood group is short right now.</Alert>
              ) : (
                <div>
                  <p className="mb-2 font-medium text-slate-900">Groups to target</p>
                  <ul className="space-y-1">
                    {s.groups.map((g) => (
                      <li key={g.bloodGroup} className="flex items-center justify-between gap-2">
                        <span>
                          <Badge tone="red">{g.bloodGroup}</Badge> <span className="text-slate-600">{g.available} in stock, minimum {g.minStock}</span>
                        </span>
                        <span className="font-medium text-slate-900">{g.unitsToCollect} needed</span>
                      </li>
                    ))}
                  </ul>
                  <Button variant="secondary" className="mt-3 w-full" onClick={() => setGroups(new Set(s.groups.map((g) => g.bloodGroup)))}>
                    Use these groups
                  </Button>
                </div>
              )}
              {s.cities.length > 0 && (
                <div>
                  <p className="mb-2 font-medium text-slate-900">Cities with eligible donors of these groups</p>
                  <ul className="space-y-1">
                    {s.cities.map((c) => (
                      <li key={c.city} className="flex justify-between">
                        <button type="button" className="text-brand-700 hover:underline" onClick={() => setValues({ ...values, city: c.city })}>
                          {c.city}
                        </button>
                        <span className="text-slate-600">{c.eligibleDonors} donor(s)</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

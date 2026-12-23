/**
 * FR-07 / UC-05: patients, attendants and hospital staff request blood.
 * Shows live availability for the chosen group (UC-05 step 3/4); a request
 * is still accepted when stock is short and stays Pending (3a).
 */
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, BLOOD_GROUPS, createRequestSchema, localToday, MAX_REQUEST_DAYS_AHEAD, URGENCY_LEVELS } from '@bbms/shared';
import { api, qs, type Hospital } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Button, Card, PageHeader, SelectField, Spinner, TextField } from '../../components/ui';
import { fromApiError, validate, type FieldErrors } from '../../lib/forms';
import { AvailabilityResult } from './AvailabilityResult';
import type { Availability, RequestDetail } from './types';

export function NewRequestPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isHospitalStaff = user?.role === 'HOSPITAL_STAFF';
  const hospitals = useQuery({ queryKey: ['hospitals', 'public'], queryFn: () => api.get<{ data: Hospital[] }>('/hospitals') });
  const [values, setValues] = useState({
    patientName: '',
    hospitalId: isHospitalStaff && user?.hospitalId ? String(user.hospitalId) : '',
    bloodGroup: '',
    unitsRequested: '1',
    urgency: 'Normal',
    requiredDate: localToday(),
    notes: '',
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof values) => (e: { target: { value: string } }) => {
    setValues({ ...values, [key]: e.target.value });
    if (errors[key]) setErrors({ ...errors, [key]: '' });
  };

  const units = Number(values.unitsRequested) || 1;
  const availability = useQuery({
    queryKey: ['availability', { bloodGroup: values.bloodGroup, units }],
    queryFn: () => api.get<Availability>(`/availability${qs({ bloodGroup: values.bloodGroup, units })}`),
    enabled: Boolean(values.bloodGroup),
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    const { data, errors: fieldErrors } = validate(createRequestSchema, {
      ...values,
      hospitalId: values.hospitalId || undefined,
      bloodGroup: values.bloodGroup || undefined,
    });
    setErrors(fieldErrors);
    if (!data) return;
    setBusy(true);
    try {
      const res = await api.post<{ data: RequestDetail }>('/requests', data);
      await queryClient.invalidateQueries({ queryKey: ['requests'] });
      void navigate(`/app/requests/${res.data.id}`, { replace: true, state: { created: true } });
    } catch (err) {
      const { fields, message: text } = fromApiError(err);
      setErrors(fields);
      setMessage(text);
    } finally {
      setBusy(false);
    }
  }

  const ownHospital = hospitals.data?.data.find((h) => h.id === user?.hospitalId);
  return (
    <>
      <PageHeader title="Request blood" description="Your request goes to the blood bank. You can follow its status under My requests." />
      <div className="grid gap-6 lg:grid-cols-5">
        <Card title="Request details" className="lg:col-span-3">
          {hospitals.isLoading ? (
            <Spinner />
          ) : (
            <form onSubmit={submit} noValidate className="space-y-4">
              {message && <Alert tone="error">{message}</Alert>}
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField label="Patient name" value={values.patientName} onChange={set('patientName')} error={errors.patientName} required />
                {isHospitalStaff ? (
                  <TextField label="Hospital" value={ownHospital ? `${ownHospital.name} (${ownHospital.city})` : 'Your hospital'} disabled hint="Requests are made for your own hospital" />
                ) : (
                  <SelectField label="Hospital" value={values.hospitalId} onChange={set('hospitalId')} error={errors.hospitalId} required>
                    <option value="">Choose the hospital</option>
                    {hospitals.data?.data.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name} ({h.city})
                      </option>
                    ))}
                  </SelectField>
                )}
                <SelectField label="Patient blood group" value={values.bloodGroup} onChange={set('bloodGroup')} error={errors.bloodGroup} required>
                  <option value="">Choose</option>
                  {BLOOD_GROUPS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </SelectField>
                <TextField label="Units" type="number" min={1} max={20} value={values.unitsRequested} onChange={set('unitsRequested')} error={errors.unitsRequested} required />
                <SelectField label="Urgency" value={values.urgency} onChange={set('urgency')} error={errors.urgency} required>
                  {[...URGENCY_LEVELS].reverse().map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </SelectField>
                <TextField
                  label="Required by"
                  type="date"
                  min={localToday()}
                  max={addDays(localToday(), MAX_REQUEST_DAYS_AHEAD)}
                  value={values.requiredDate}
                  onChange={set('requiredDate')}
                  error={errors.requiredDate}
                  required
                />
              </div>
              <TextField label="Notes for the blood bank" value={values.notes} onChange={set('notes')} error={errors.notes} />
              <Button type="submit" loading={busy}>
                Submit request
              </Button>
            </form>
          )}
        </Card>
        <Card title="Current availability" className="lg:col-span-2">
          {!values.bloodGroup && <p className="text-sm text-slate-500">Choose the patient's blood group to see stock.</p>}
          {availability.isFetching && <Spinner />}
          {availability.data && !availability.isFetching && <AvailabilityResult result={availability.data} />}
        </Card>
      </div>
    </>
  );
}

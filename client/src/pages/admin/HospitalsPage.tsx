/**
 * Hospitals list used on blood requests and hospital staff accounts.
 * The System Administrator adds hospitals and can deactivate them.
 */
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { hospitalSchema } from '@bbms/shared';
import { api, type Hospital } from '../../api/client';
import { Alert, Badge, Button, Card, EmptyState, PageHeader, Spinner, TextField } from '../../components/ui';
import { fromApiError, validate, type FieldErrors } from '../../lib/forms';

const blank = { name: '', city: '', address: '', phone: '' };

export function HospitalsPage() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['hospitals', 'all'], queryFn: () => api.get<{ data: Hospital[] }>('/hospitals/all') });
  const [values, setValues] = useState(blank);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    const { data, errors: fieldErrors } = validate(hospitalSchema, values);
    setErrors(fieldErrors);
    if (!data) return;
    setBusy(true);
    try {
      await api.post('/hospitals', data);
      setValues(blank);
      setNotice({ tone: 'success', text: `${data.name} added.` });
      await queryClient.invalidateQueries({ queryKey: ['hospitals'] });
    } catch (err) {
      const { fields, message } = fromApiError(err);
      setErrors(fields);
      setNotice({ tone: 'error', text: message });
    } finally {
      setBusy(false);
    }
  }

  async function toggle(h: Hospital) {
    try {
      await api.patch(`/hospitals/${h.id}`, { isActive: !h.isActive });
      await queryClient.invalidateQueries({ queryKey: ['hospitals'] });
    } catch (err) {
      setNotice({ tone: 'error', text: fromApiError(err).message });
    }
  }

  return (
    <>
      <PageHeader title="Hospitals" description="Hospitals that can be chosen on blood requests and hospital staff accounts." />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Add a hospital">
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
            <TextField label="Name" value={values.name} onChange={(e) => setValues({ ...values, name: e.target.value })} error={errors.name} required />
            <TextField label="City" value={values.city} onChange={(e) => setValues({ ...values, city: e.target.value })} error={errors.city} required />
            <TextField label="Address" value={values.address} onChange={(e) => setValues({ ...values, address: e.target.value })} error={errors.address} />
            <TextField label="Phone" type="tel" value={values.phone} onChange={(e) => setValues({ ...values, phone: e.target.value })} error={errors.phone} />
            <Button type="submit" loading={busy}>
              Add hospital
            </Button>
          </form>
        </Card>
        <Card title="All hospitals" className="lg:col-span-2">
          {query.isLoading && <Spinner />}
          {query.isError && <Alert tone="error">{(query.error as Error).message}</Alert>}
          {query.data && query.data.data.length === 0 && <EmptyState>No hospitals yet.</EmptyState>}
          {query.data && query.data.data.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {query.data.data.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <div className="font-medium text-slate-900">{h.name}</div>
                    <div className="text-xs text-slate-500">
                      {h.city}
                      {h.address ? ` · ${h.address}` : ''}
                      {h.phone ? ` · ${h.phone}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {h.isActive ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}
                    <Button variant="ghost" onClick={() => void toggle(h)}>
                      {h.isActive ? 'Deactivate' : 'Activate'}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

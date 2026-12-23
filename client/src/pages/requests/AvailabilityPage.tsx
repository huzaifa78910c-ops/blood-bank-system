/** FR-10 / UC-07: search available blood by group (including compatible groups) and units. */
import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BLOOD_GROUPS } from '@bbms/shared';
import { api, qs } from '../../api/client';
import { Alert, Button, Card, PageHeader, SelectField, Spinner, TextField } from '../../components/ui';
import { AvailabilityResult } from './AvailabilityResult';
import type { Availability } from './types';

export function AvailabilityPage() {
  const [group, setGroup] = useState('');
  const [units, setUnits] = useState('1');
  const [search, setSearch] = useState<{ bloodGroup: string; units: string } | null>(null);
  const [error, setError] = useState<string>();
  const q = useQuery({
    queryKey: ['availability', search],
    queryFn: () => api.get<Availability>(`/availability${qs({ bloodGroup: search!.bloodGroup, units: search!.units })}`),
    enabled: Boolean(search),
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!group) return setError('Choose a blood group');
    setError(undefined);
    setSearch({ bloodGroup: group, units: units || '1' });
  }
  return (
    <>
      <PageHeader title="Search blood availability" description="Shows units of the patient's group and every compatible donor group." />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Search">
          <form onSubmit={submit} noValidate className="space-y-4">
            <SelectField label="Patient blood group" value={group} onChange={(e) => setGroup(e.target.value)} error={error} required>
              <option value="">Choose</option>
              {BLOOD_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </SelectField>
            <TextField label="Units needed" type="number" min={1} max={100} value={units} onChange={(e) => setUnits(e.target.value)} />
            <Button type="submit">Search</Button>
          </form>
        </Card>
        <Card title="Result" className="lg:col-span-2">
          {!search && <p className="text-sm text-slate-500">Choose a blood group to see availability.</p>}
          {q.isFetching && <Spinner />}
          {q.isError && <Alert tone="error">{(q.error as Error).message}</Alert>}
          {q.data && !q.isFetching && <AvailabilityResult result={q.data} />}
        </Card>
      </div>
    </>
  );
}

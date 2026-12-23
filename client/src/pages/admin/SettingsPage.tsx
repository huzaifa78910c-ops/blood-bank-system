/**
 * System settings (SRS 2.2): eligibility rules, expiry alert window, unit
 * shelf life, session timeout and lockout. Each value has an allowed range
 * checked by the server.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { Alert, Button, Card, PageHeader, Spinner, TextField } from '../../components/ui';
import { fromApiError, type FieldErrors } from '../../lib/forms';
import { SiteInfoCard } from './SiteInfoCard';

interface Setting {
  key: string;
  label: string;
  min: number;
  max: number;
  unit: string;
  value: number;
  defaultValue: number;
}

const GROUPS: { title: string; keys: string[] }[] = [
  { title: 'Donor eligibility (FR-04)', keys: ['min_donor_age', 'max_donor_age', 'min_donor_weight_kg', 'min_donation_interval_days'] },
  { title: 'Blood units and expiry (FR-05, FR-12)', keys: ['unit_shelf_life_days', 'expiry_alert_days', 'min_volume_ml', 'max_volume_ml', 'default_volume_ml'] },
  { title: 'Sign-in security (FR-01)', keys: ['session_idle_minutes', 'max_failed_logins', 'lockout_minutes'] },
  { title: 'Automatic backups (NFR-06)', keys: ['backup_enabled', 'backup_hour', 'backup_keep_days'] },
];

export function SettingsPage() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['settings'], queryFn: () => api.get<{ data: Setting[] }>('/settings') });
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (query.data) setValues(Object.fromEntries(query.data.data.map((s) => [s.key, String(s.value)])));
  }, [query.data]);

  if (query.isLoading) return <Spinner />;
  if (query.isError) return <Alert tone="error">{(query.error as Error).message}</Alert>;
  const byKey = Object.fromEntries(query.data!.data.map((s) => [s.key, s]));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    const local: FieldErrors = {};
    const changed: Record<string, number> = {};
    for (const s of query.data!.data) {
      const raw = values[s.key] ?? '';
      const n = Number(raw);
      if (raw.trim() === '' || !Number.isInteger(n)) local[s.key] = 'Enter a whole number';
      else if (n < s.min || n > s.max) local[s.key] = `Must be ${s.min} to ${s.max} ${s.unit}`;
      else if (n !== s.value) changed[s.key] = n;
    }
    setErrors(local);
    if (Object.keys(local).length) return;
    if (!Object.keys(changed).length) {
      setNotice({ tone: 'success', text: 'Nothing changed.' });
      return;
    }
    setBusy(true);
    try {
      await api.put('/settings', changed);
      await queryClient.invalidateQueries({ queryKey: ['settings'] });
      setNotice({ tone: 'success', text: 'Settings saved.' });
    } catch (err) {
      const { fields, message } = fromApiError(err);
      setErrors(fields);
      setNotice({ tone: 'error', text: message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Settings" description="Rules the system applies everywhere. Changes are recorded in the audit log." />
      <form onSubmit={onSubmit} noValidate className="space-y-6">
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        {GROUPS.map((g) => (
          <Card key={g.title} title={g.title}>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {g.keys
                .filter((k) => byKey[k])
                .map((k) => {
                  const s = byKey[k]!;
                  return (
                    <TextField
                      key={k}
                      label={s.unit ? `${s.label} (${s.unit})` : s.label}
                      type="number"
                      inputMode="numeric"
                      min={s.min}
                      max={s.max}
                      value={values[k] ?? ''}
                      onChange={(e) => setValues({ ...values, [k]: e.target.value })}
                      error={errors[k]}
                      hint={`Allowed ${s.min} to ${s.max}. Default ${s.defaultValue}.`}
                    />
                  );
                })}
            </div>
          </Card>
        ))}
        <Button type="submit" loading={busy}>
          Save settings
        </Button>
      </form>
      <div className="mt-10">
        <SiteInfoCard />
      </div>
    </>
  );
}

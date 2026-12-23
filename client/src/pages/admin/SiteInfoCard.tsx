/**
 * "Website details" on Settings: organisation name, tagline, phone numbers,
 * email, address and opening hours shown across the public website.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { siteInfoSchema, type SiteInfo, type SiteInfoInput } from '@bbms/shared';
import { api } from '../../api/client';
import { Alert, Button, Card, TextField } from '../../components/ui';
import { fromApiError, validate, type FieldErrors } from '../../lib/forms';
import { FALLBACK_SITE, SITE_KEY, useSite } from '../../lib/site';

const FIELDS: { key: keyof SiteInfoInput; label: string; hint?: string; wide?: boolean }[] = [
  { key: 'orgName', label: 'Organisation name', hint: 'Shown in the header, footer and sign-in pages' },
  { key: 'tagline', label: 'Tagline', hint: 'One short sentence under the name in the footer' },
  { key: 'phone', label: 'Phone' },
  { key: 'emergencyPhone', label: 'Emergency number', hint: 'Shown at the very top of every page' },
  { key: 'email', label: 'Email' },
  { key: 'hours', label: 'Opening hours' },
  { key: 'address', label: 'Address', wide: true },
];

export function SiteInfoCard() {
  const site = useSite();
  const qc = useQueryClient();
  const [values, setValues] = useState<SiteInfoInput | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Wait for the saved values (not the built-in defaults) before filling the form.
    if (!values && site !== FALLBACK_SITE) {
      const { rules: _rules, ...rest } = site;
      setValues(rest);
    }
  }, [site, values]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!values) return;
    setNotice(null);
    const { data, errors: fieldErrors } = validate(siteInfoSchema, values);
    setErrors(fieldErrors);
    if (!data) return;
    setBusy(true);
    try {
      const res = await api.put<{ data: SiteInfo; message: string }>('/site', data);
      qc.setQueryData(SITE_KEY, { data: res.data });
      setNotice({ tone: 'success', text: res.message });
    } catch (err) {
      const { fields, message } = fromApiError(err);
      setErrors(fields);
      setNotice({ tone: 'error', text: message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Website details">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <p className="text-sm text-slate-600">These details appear on the public website (header, footer, About and Contact pages).</p>
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          {FIELDS.map((f) => (
            <div key={f.key} className={f.wide ? 'sm:col-span-2' : ''}>
              <TextField
                label={f.label}
                value={values?.[f.key] ?? ''}
                onChange={(e) => values && setValues({ ...values, [f.key]: e.target.value })}
                error={errors[f.key]}
                hint={f.hint}
                required
              />
            </div>
          ))}
        </div>
        <Button type="submit" loading={busy}>
          Save website details
        </Button>
      </form>
    </Card>
  );
}

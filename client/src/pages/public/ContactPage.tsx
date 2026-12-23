/** Contact: organisation details and a message form (POST /api/site/contact). */
import { useState, type FormEvent } from 'react';
import { CheckCircle2, Clock, Mail, MapPin, Phone, PhoneCall } from 'lucide-react';
import { CONTACT_TOPICS, contactMessageSchema } from '@bbms/shared';
import { api } from '../../api/client';
import { Alert, Button, SelectField, TextAreaField, TextField } from '../../components/ui';
import { fromApiError, validate, type FieldErrors } from '../../lib/forms';
import { telHref, useSite } from '../../lib/site';
import { useAuth } from '../../auth/AuthContext';
import { PageHero } from './PageHero';

export function ContactPage() {
  const site = useSite();
  const { user } = useAuth();
  const empty = { name: user?.fullName ?? '', email: user?.email ?? '', phone: user?.phone ?? '', topic: '', message: '' };
  const [values, setValues] = useState(empty);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof empty) => (e: { target: { value: string } }) => setValues({ ...values, [k]: e.target.value });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    const { data, errors: fieldErrors } = validate(contactMessageSchema, values);
    setErrors(fieldErrors);
    if (!data) return;
    setBusy(true);
    try {
      const res = await api.post<{ message: string }>('/site/contact', data);
      setSent(res.message);
      setValues(empty);
    } catch (err) {
      const { fields, message: msg } = fromApiError(err);
      setErrors(fields);
      setMessage(msg);
    } finally {
      setBusy(false);
    }
  }

  const items = [
    { icon: PhoneCall, label: 'Emergency blood', value: site.emergencyPhone, href: telHref(site.emergencyPhone) },
    { icon: Phone, label: 'Phone', value: site.phone, href: telHref(site.phone) },
    { icon: Mail, label: 'Email', value: site.email, href: `mailto:${site.email}` },
    { icon: MapPin, label: 'Address', value: site.address },
    { icon: Clock, label: 'Opening hours', value: site.hours },
  ];

  return (
    <>
      <PageHero eyebrow="Contact us" title="We are here to help">
        Questions about donating, a blood request, a donation camp or a partnership? Send a message and our team will reply.
      </PageHero>
      <section className="mx-auto grid max-w-6xl gap-8 px-4 py-14 sm:px-6 lg:grid-cols-[0.8fr_1.2fr]">
        <ul className="space-y-3">
          {items.map(({ icon: Icon, label, value, href }) => (
            <li key={label} className="flex items-start gap-4 rounded-3xl bg-white p-5 ring-1 ring-black/5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</span>
                {href ? (
                  <a href={href} className="mt-0.5 block break-all font-semibold hover:text-brand-700">{value}</a>
                ) : (
                  <span className="mt-0.5 block font-semibold">{value}</span>
                )}
              </span>
            </li>
          ))}
        </ul>

        <div className="rounded-[2rem] bg-white p-6 ring-1 ring-black/5 sm:p-8">
          {sent ? (
            <div className="py-10 text-center" role="status">
              <CheckCircle2 className="mx-auto h-12 w-12 text-ok-600" aria-hidden="true" />
              <h2 className="mt-4 font-[family-name:var(--font-serif)] text-2xl font-semibold">Message sent</h2>
              <p className="mx-auto mt-2 max-w-sm text-slate-600">{sent}</p>
              <Button variant="secondary" className="mt-6" onClick={() => setSent(null)}>
                Send another message
              </Button>
            </div>
          ) : (
            <form onSubmit={onSubmit} noValidate className="space-y-4">
              <h2 className="font-[family-name:var(--font-serif)] text-2xl font-semibold">Send us a message</h2>
              {message && <Alert tone="error">{message}</Alert>}
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField label="Your name" value={values.name} onChange={set('name')} error={errors.name} autoComplete="name" required />
                <TextField label="Email" type="email" value={values.email} onChange={set('email')} error={errors.email} autoComplete="email" required />
                <TextField label="Phone" type="tel" value={values.phone} onChange={set('phone')} error={errors.phone} autoComplete="tel" hint="Optional" />
                <SelectField label="Topic" value={values.topic} onChange={set('topic')} error={errors.topic} required>
                  <option value="">Choose a topic</option>
                  {CONTACT_TOPICS.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </SelectField>
              </div>
              <TextAreaField label="Message" rows={5} value={values.message} onChange={set('message')} error={errors.message} required />
              <p className="text-xs text-slate-500">For an emergency blood need, please call {site.emergencyPhone} instead of writing.</p>
              <Button type="submit" loading={busy}>
                Send message
              </Button>
            </form>
          )}
        </div>
      </section>
    </>
  );
}

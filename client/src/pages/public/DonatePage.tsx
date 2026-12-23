/**
 * Donate blood: a quick, private eligibility check (nothing is sent or
 * saved; it uses the same rules engine and the live settings as the donor
 * profile), what to expect on the day, and where to come.
 */
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Clock, Coffee, Droplets, GlassWater, IdCard, MapPin, Moon, XCircle } from 'lucide-react';
import { evaluateEligibility, localToday, type EligibilityResult } from '@bbms/shared';
import { Button, TextField } from '../../components/ui';
import { Reveal } from '../../components/motion';
import { useSite } from '../../lib/site';
import { PageHero } from './PageHero';

const fmt = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

export function DonatePage() {
  const site = useSite();
  const today = localToday();
  const [form, setForm] = useState({ dateOfBirth: '', weightKg: '', lastDonationDate: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<EligibilityResult | null>(null);

  function check(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.dateOfBirth || form.dateOfBirth > today) errs.dateOfBirth = 'Enter your date of birth';
    const w = Number(form.weightKg);
    if (!form.weightKg || !Number.isFinite(w) || w < 20 || w > 250) errs.weightKg = 'Enter your weight in kg (20 to 250)';
    if (form.lastDonationDate && form.lastDonationDate > today) errs.lastDonationDate = 'This date is in the future';
    setErrors(errs);
    if (Object.keys(errs).length) return setResult(null);
    setResult(
      evaluateEligibility(
        { dateOfBirth: form.dateOfBirth, weightKg: w, lastDonationDate: form.lastDonationDate || null, screeningFlagged: false },
        { minAge: site.rules.minAge, maxAge: site.rules.maxAge, minWeightKg: site.rules.minWeightKg, minIntervalDays: site.rules.intervalDays },
        today,
      ),
    );
  }

  return (
    <>
      <PageHero eyebrow="Donate blood" title={<>Thirty minutes of your day. <em className="text-brand-600">A lifetime</em> for someone else.</>}>
        Check in a few seconds whether you can donate. Nothing you type here is sent or saved.
      </PageHero>

      <section className="mx-auto grid max-w-6xl gap-8 px-4 py-14 sm:px-6 lg:grid-cols-[1fr_1fr]">
        <form onSubmit={check} noValidate className="rounded-[2rem] bg-white p-6 ring-1 ring-black/5 sm:p-8" aria-labelledby="check-title">
          <h2 id="check-title" className="font-[family-name:var(--font-serif)] text-2xl font-semibold">Can I donate?</h2>
          <p className="mt-1 text-sm text-slate-600">
            Rules: {site.rules.minAge} to {site.rules.maxAge} years, at least {site.rules.minWeightKg} kg, and {site.rules.intervalDays} days since your
            last donation.
          </p>
          <div className="mt-6 space-y-4">
            <TextField label="Date of birth" type="date" max={today} value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} error={errors.dateOfBirth} required />
            <TextField label="Weight (kg)" type="number" inputMode="decimal" min={20} max={250} value={form.weightKg} onChange={(e) => setForm({ ...form, weightKg: e.target.value })} error={errors.weightKg} required />
            <TextField
              label="Last donation date"
              type="date"
              max={today}
              value={form.lastDonationDate}
              onChange={(e) => setForm({ ...form, lastDonationDate: e.target.value })}
              error={errors.lastDonationDate}
              hint="Leave empty if you have never donated"
            />
          </div>
          <Button type="submit" className="mt-6 w-full">
            Check now
          </Button>
        </form>

        <div aria-live="polite">
          {!result && (
            <div className="flex h-full flex-col justify-center rounded-[2rem] border-2 border-dashed border-black/10 p-8 text-center">
              <Droplets className="mx-auto h-10 w-10 text-brand-300" aria-hidden="true" />
              <p className="mt-3 font-semibold">Your result will appear here</p>
              <p className="mt-1 text-sm text-slate-500">Staff always confirm your health on the day of donation.</p>
            </div>
          )}
          {result && (
            <div className={`animate-scale-in rounded-[2rem] p-6 sm:p-8 ${result.eligible ? 'bg-ok-600 text-white' : 'bg-ink text-white'}`}>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/70">Your result</p>
              <h2 className="mt-2 font-[family-name:var(--font-serif)] text-3xl font-semibold">
                {result.eligible ? 'Good news: you can donate.' : 'Not just yet.'}
              </h2>
              {!result.eligible && result.nextEligibleDate && <p className="mt-2 text-white/85">You can donate from {fmt(result.nextEligibleDate)}.</p>}
              <ul className="mt-6 space-y-3">
                {result.checks.filter((c) => c.rule !== 'screening').map((c) => (
                  <li key={c.rule} className="flex items-start gap-3 rounded-2xl bg-white/10 px-4 py-3">
                    {c.passed ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /> : <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-brand-300" aria-hidden="true" />}
                    <span>
                      <span className="font-semibold">{c.label}: </span>
                      {c.detail}
                    </span>
                  </li>
                ))}
              </ul>
              <Link to="/register" className="mt-6 inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 font-semibold text-ink">
                {result.eligible ? 'Register and book your donation' : 'Register to get a reminder'} <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>
      </section>

      <section className="border-y border-black/5 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 className="font-[family-name:var(--font-serif)] text-3xl font-semibold">On the day</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: Moon, t: 'Sleep well', d: 'Get a good night’s rest before you come.' },
              { icon: Coffee, t: 'Eat a normal meal', d: 'Do not donate on an empty stomach.' },
              { icon: GlassWater, t: 'Drink water', d: 'An extra 500 ml before and after helps you feel well.' },
              { icon: IdCard, t: 'Bring your ID', d: 'Staff confirm your identity and blood group.' },
            ].map(({ icon: Icon, t, d }, i) => (
              <Reveal key={t} delay={i * 70} className="rounded-3xl bg-paper p-6">
                <Icon className="h-6 w-6 text-brand-600" aria-hidden="true" />
                <h3 className="mt-4 font-semibold">{t}</h3>
                <p className="mt-1 text-sm text-slate-600">{d}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-6 px-4 py-14 sm:px-6 md:grid-cols-2">
        <div className="rounded-3xl bg-white p-6 ring-1 ring-black/5">
          <MapPin className="h-6 w-6 text-brand-600" aria-hidden="true" />
          <h2 className="mt-3 font-semibold">Where to come</h2>
          <p className="mt-1 text-slate-600">{site.address}</p>
        </div>
        <div className="rounded-3xl bg-white p-6 ring-1 ring-black/5">
          <Clock className="h-6 w-6 text-brand-600" aria-hidden="true" />
          <h2 className="mt-3 font-semibold">When</h2>
          <p className="mt-1 text-slate-600">{site.hours}</p>
        </div>
      </section>
    </>
  );
}

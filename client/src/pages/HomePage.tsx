/**
 * Public home page. Everything dynamic on it comes from the API:
 *  - organisation details and donor rules from GET /api/site (Settings)
 *  - system status from GET /api/health
 *  - blood compatibility from GET /api/meta/blood-groups (database)
 */
import { useState } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Building2,
  CalendarClock,
  ClipboardCheck,
  Droplet,
  HeartHandshake,
  PackageCheck,
  Plus,
  Scale,
  ShieldCheck,
  Stethoscope,
  UserRound,
} from 'lucide-react';
import { apiGet, type BloodGroupInfo, type HealthResponse } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Reveal } from '../components/motion';
import { useSite } from '../lib/site';
import { faqItems } from '../lib/faq';

const audiences = [
  {
    icon: HeartHandshake,
    title: 'Donors',
    text: 'See when you can donate next, your full donation history, and answer urgent requests near you.',
    to: '/register',
    cta: 'Become a donor',
  },
  {
    icon: UserRound,
    title: 'Patients and attendants',
    text: 'Request blood online, follow every step of the request, and see the units issued for it.',
    to: '/register?type=patient',
    cta: 'Request blood',
  },
  {
    icon: Building2,
    title: 'Hospitals',
    text: 'Ward staff send requests for their patients and check which compatible units are in stock.',
    to: '/register?type=hospital',
    cta: 'Hospital sign-up',
  },
  {
    icon: Stethoscope,
    title: 'Blood bank team',
    text: 'Screen donors, record donations, manage stock and expiry, issue blood and plan donation camps.',
    to: '/login',
    cta: 'Staff sign in',
  },
];

const steps = [
  { icon: ClipboardCheck, title: 'Register and check', text: 'Create an account in a minute. The system checks age, weight and the gap since your last donation for you.' },
  { icon: Droplet, title: 'Donate safely', text: 'Staff confirm your health on the day, record the donation and its screening result.' },
  { icon: PackageCheck, title: 'Every unit tracked', text: 'Each unit is stored by blood group with its expiry date. Staff are warned 7 days before it expires.' },
  { icon: ShieldCheck, title: 'Matched to a patient', text: 'Approved requests receive compatible units, the ones that expire first going out first.' },
];

export function HomePage() {
  const { user } = useAuth();
  const site = useSite();
  const groupsQuery = useQuery({
    queryKey: ['blood-groups'],
    queryFn: () => apiGet<{ data: BloodGroupInfo[] }>('/meta/blood-groups'),
  });
  const r = site.rules;
  const faqs = faqItems(site).slice(0, 4);

  return (
    <>
      {/* ---------- Hero ---------- */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute -right-40 -top-40 h-[34rem] w-[34rem] rounded-full bg-brand-100/70 blur-3xl" aria-hidden="true" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pb-16 pt-10 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:pb-24 lg:pt-16">
          <div>
            <p className="inline-flex animate-fade-up items-center gap-2 rounded-full border border-brand-200 bg-white px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-brand-700">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-600" aria-hidden="true" /> {site.orgName}
            </p>
            <h1 className="mt-6 animate-fade-up font-[family-name:var(--font-serif)] text-5xl font-semibold leading-[1.02] tracking-tight [animation-delay:80ms] sm:text-7xl">
              Give blood.
              <br />
              <em className="font-medium text-brand-600">Give time</em> back
              <br />
              to a patient.
            </h1>
            <p className="mt-6 max-w-xl animate-fade-up text-lg leading-relaxed text-slate-600 [animation-delay:160ms]">
              One connected system for donors, patients, hospitals and the blood bank team: from your first donation to the
              unit that reaches a patient, every step is recorded and tracked.
            </p>
            <div className="mt-8 flex animate-fade-up flex-wrap gap-3 [animation-delay:240ms]">
              {user ? (
                <Link to="/app" className="group inline-flex items-center gap-2 rounded-full bg-ink px-6 py-3.5 font-semibold text-white transition-all hover:-translate-y-0.5 hover:bg-black">
                  Open my dashboard <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>
              ) : (
                <>
                  <Link
                    to="/register"
                    className="group inline-flex items-center gap-2 rounded-full bg-brand-600 px-6 py-3.5 font-semibold text-white shadow-lg shadow-brand-700/25 transition-all hover:-translate-y-0.5 hover:bg-brand-700"
                  >
                    Join as a donor <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                  </Link>
                  <Link
                    to="/register?type=patient"
                    className="inline-flex items-center gap-2 rounded-full border border-ink/15 bg-white px-6 py-3.5 font-semibold text-ink transition-all hover:-translate-y-0.5 hover:border-ink/30"
                  >
                    I need blood
                  </Link>
                </>
              )}
            </div>
            <ul className="mt-10 grid max-w-xl animate-fade-up grid-cols-3 gap-3 text-sm [animation-delay:320ms]">
              <HeroFact icon={CalendarClock} value={`${r.minAge}–${r.maxAge}`} label="years old" />
              <HeroFact icon={Scale} value={`${r.minWeightKg} kg+`} label="body weight" />
              <HeroFact icon={Droplet} value={`${r.intervalDays} days`} label="between donations" />
            </ul>
          </div>

          <div className="animate-scale-in [animation-delay:200ms]">
            <BloodMatch query={groupsQuery} />
          </div>
        </div>
      </section>

      {/* ---------- Who it serves ---------- */}
      <section className="border-y border-black/5 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
          <SectionTitle eyebrow="Built for everyone involved" title="One place, four kinds of people" />
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {audiences.map(({ icon: Icon, title, text, to, cta }, i) => (
              <Reveal key={title} delay={i * 80}>
                <Link
                  to={to}
                  className="group flex h-full flex-col rounded-3xl border border-black/5 bg-paper p-6 transition-all duration-300 hover:-translate-y-1 hover:border-brand-200 hover:bg-white hover:shadow-xl hover:shadow-brand-900/5"
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-brand-600 shadow-sm ring-1 ring-black/5 transition-colors group-hover:bg-brand-600 group-hover:text-white">
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <h3 className="mt-5 font-[family-name:var(--font-serif)] text-xl font-semibold">{title}</h3>
                  <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">{text}</p>
                  <span className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
                    {cta} <ArrowUpRight className="h-4 w-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                </Link>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- How it works ---------- */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
        <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <SectionTitle eyebrow="How it works" title="From one arm to another, nothing is lost" align="left" />
            <p className="mt-4 max-w-sm text-slate-600">
              Paper registers and phone calls are replaced by one record for every donor, unit and request, so the right blood
              reaches the right patient in time.
            </p>
            <Link to="/about" className="mt-6 inline-flex items-center gap-1.5 font-semibold text-brand-700 hover:underline">
              Learn more about us <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          <ol className="grid gap-4 sm:grid-cols-2">
            {steps.map(({ icon: Icon, title, text }, i) => (
              <Reveal as="li" key={title} delay={i * 90} className="relative overflow-hidden rounded-3xl bg-white p-6 ring-1 ring-black/5">
                <span className="absolute -right-2 -top-6 font-[family-name:var(--font-serif)] text-8xl font-semibold text-paper-2" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="relative flex h-11 w-11 items-center justify-center rounded-full bg-brand-50 text-brand-600">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="relative mt-4 font-semibold">{title}</h3>
                <p className="relative mt-1.5 text-sm leading-relaxed text-slate-600">{text}</p>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      {/* ---------- Compatibility + status ---------- */}
      <section id="compatibility" className="scroll-mt-24 bg-paper-2/60">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-20">
          <SectionTitle eyebrow="Blood compatibility" title="Who can receive from whom" />
          <div className="mt-10 grid gap-6 lg:grid-cols-3">
            <Reveal className="lg:col-span-2">
              <CompatibilityTable query={groupsQuery} />
            </Reveal>
            <Reveal delay={120}>
              <SystemStatusCard />
            </Reveal>
          </div>
        </div>
      </section>

      {/* ---------- FAQ preview ---------- */}
      <section className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[0.8fr_1.2fr] lg:py-20">
        <div>
          <SectionTitle eyebrow="Questions" title="Good to know before you come" align="left" />
          <Link to="/faq" className="mt-6 inline-flex items-center gap-1.5 font-semibold text-brand-700 hover:underline">
            See all questions <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        <div className="divide-y divide-black/10 border-y border-black/10">
          {faqs.map((f) => (
            <details key={f.q} className="group py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
                {f.q}
                <Plus className="h-5 w-5 shrink-0 text-brand-600 transition-transform group-open:rotate-45" aria-hidden="true" />
              </summary>
              <p className="mt-3 max-w-2xl text-slate-600">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* ---------- Call to action ---------- */}
      {!user && (
        <section className="px-4 pb-20 sm:px-6">
          <Reveal className="relative mx-auto max-w-6xl overflow-hidden rounded-[2.5rem] bg-brand-700 px-6 py-14 text-white sm:px-14">
            <div className="pointer-events-none absolute -right-16 -top-16 h-72 w-72 rounded-full bg-brand-500/60 blur-3xl" aria-hidden="true" />
            <div className="relative grid items-center gap-8 md:grid-cols-[1.4fr_1fr]">
              <div>
                <h2 className="font-[family-name:var(--font-serif)] text-4xl font-semibold leading-tight sm:text-5xl">
                  One donation can help up to three patients.
                </h2>
                <p className="mt-3 max-w-lg text-white/80">Register in a minute and see straight away whether you can donate today.</p>
              </div>
              <div className="flex flex-wrap gap-3 md:justify-end">
                <Link to="/register" className="group inline-flex items-center gap-2 rounded-full bg-white px-6 py-3.5 font-semibold text-brand-700 transition-transform hover:-translate-y-0.5">
                  Join as a donor <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>
                <Link to="/donate" className="inline-flex items-center rounded-full border border-white/40 px-6 py-3.5 font-semibold text-white hover:bg-white/10">
                  Am I eligible?
                </Link>
              </div>
            </div>
          </Reveal>
        </section>
      )}
    </>
  );
}

export function SectionTitle({ eyebrow, title, align = 'center' }: { eyebrow: string; title: string; align?: 'center' | 'left' }) {
  return (
    <Reveal className={align === 'center' ? 'mx-auto max-w-2xl text-center' : ''}>
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">{eyebrow}</p>
      <h2 className="mt-3 font-[family-name:var(--font-serif)] text-3xl font-semibold leading-tight tracking-tight sm:text-[2.6rem]">{title}</h2>
    </Reveal>
  );
}

function HeroFact({ icon: Icon, value, label }: { icon: typeof Droplet; value: string; label: string }) {
  return (
    <li className="rounded-2xl border border-black/5 bg-white px-4 py-3 shadow-sm">
      <Icon className="h-4 w-4 text-brand-600" aria-hidden="true" />
      <p className="mt-2 font-[family-name:var(--font-serif)] text-xl font-semibold">{value}</p>
      <p className="text-xs text-slate-500">{label}</p>
    </li>
  );
}

/** Interactive "pick your blood group" card, from the compatibility table in the database. */
function BloodMatch({ query }: { query: UseQueryResult<{ data: BloodGroupInfo[] }> }) {
  const groups = query.data?.data ?? [];
  const [picked, setPicked] = useState('O-');
  const me = groups.find((g) => g.code === picked);
  const giveTo = groups.filter((g) => g.canReceiveFrom.includes(picked)).map((g) => g.code);

  return (
    <div className="relative mx-auto max-w-md">
      <div className="absolute inset-0 translate-x-3 translate-y-3 rounded-[2rem] bg-brand-600" aria-hidden="true" />
      <div className="relative rounded-[2rem] border border-ink bg-white p-6 sm:p-7">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Blood match</p>
          <Droplet className="h-5 w-5 animate-heartbeat fill-brand-600 text-brand-600" aria-hidden="true" />
        </div>
        <h2 className="mt-2 font-[family-name:var(--font-serif)] text-2xl font-semibold">What is your blood group?</h2>
        {query.isError && <p className="mt-4 text-sm text-brand-700" role="alert">{(query.error as Error).message}</p>}
        <div className="mt-5 grid grid-cols-4 gap-2" role="radiogroup" aria-label="Blood group">
          {(groups.length ? groups.map((g) => g.code) : ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).map((code) => (
            <button
              key={code}
              type="button"
              role="radio"
              aria-checked={picked === code}
              onClick={() => setPicked(code)}
              className={`rounded-xl py-2.5 text-sm font-bold transition-all ${
                picked === code ? 'scale-105 bg-ink text-white shadow-md' : 'bg-paper text-ink hover:bg-paper-2'
              }`}
            >
              {code}
            </button>
          ))}
        </div>
        <dl className="mt-6 space-y-4 text-sm">
          <div>
            <dt className="font-semibold text-slate-500">You can give red cells to</dt>
            <dd className="mt-1.5 flex flex-wrap gap-1.5">
              {giveTo.map((g) => (
                <span key={g} className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-700">{g}</span>
              ))}
              {!groups.length && <span className="text-slate-400">Loading…</span>}
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-slate-500">You can receive from</dt>
            <dd className="mt-1.5 flex flex-wrap gap-1.5">
              {me?.canReceiveFrom.map((g) => (
                <span key={g} className="rounded-full bg-paper-2 px-2.5 py-1 text-xs font-bold text-ink">{g}</span>
              ))}
            </dd>
          </div>
        </dl>
        {giveTo.length === 8 && <p className="mt-5 rounded-xl bg-brand-600 px-4 py-3 text-sm font-medium text-white">O- is the universal donor. Your blood can help anyone.</p>}
        {me?.canReceiveFrom.length === 8 && <p className="mt-5 rounded-xl bg-ink px-4 py-3 text-sm font-medium text-white">AB+ is the universal recipient.</p>}
      </div>
    </div>
  );
}

function SystemStatusCard() {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['health'],
    queryFn: () => apiGet<HealthResponse>('/health'),
    retry: false,
  });

  return (
    <div className="h-full rounded-3xl bg-white p-6 ring-1 ring-black/5">
      <div className="flex items-center gap-3">
        <span className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
          <Activity className="h-5 w-5" aria-hidden="true" />
          {data?.status === 'ok' && <span className="absolute inset-0 animate-ping-slow rounded-xl bg-emerald-400/30" aria-hidden="true" />}
        </span>
        <h2 className="font-bold text-slate-900">System status</h2>
      </div>
      {isLoading && <p className="mt-4 text-sm text-slate-500">Checking…</p>}
      {isError && (
        <div className="mt-4 rounded-lg bg-brand-50 p-3 text-sm text-brand-800" role="alert">
          {(error as Error).message}
          <button type="button" onClick={() => refetch()} className="ml-2 font-medium underline">
            Retry
          </button>
        </div>
      )}
      {data && (
        <dl className="mt-5 space-y-3 text-sm">
          <StatusRow label="API" ok={data.status === 'ok'} value={data.status === 'ok' ? 'Online' : 'Degraded'} />
          <StatusRow
            label="Database"
            ok={data.database === 'connected'}
            value={data.database === 'connected' ? 'Connected' : 'Unreachable'}
          />
        </dl>
      )}
    </div>
  );
}

function StatusRow({ label, ok, value }: { label: string; ok: boolean; value: string }) {
  return (
    <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
      <dt className="text-slate-600">{label}</dt>
      <dd
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
          ok ? 'bg-ok-50 text-ok-700' : 'bg-brand-50 text-brand-700'
        }`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${ok ? 'animate-pulse bg-ok-600' : 'bg-brand-600'}`} aria-hidden="true" />
        {value}
      </dd>
    </div>
  );
}

function CompatibilityTable({ query }: { query: UseQueryResult<{ data: BloodGroupInfo[] }> }) {
  const { data, isLoading, isError, error } = query;
  const [hover, setHover] = useState<{ r: string; d: string } | null>(null);
  const groups = data?.data ?? [];
  const donorOrder = groups.map((g) => g.code);

  return (
    <div className="h-full rounded-3xl bg-white p-6 ring-1 ring-black/5">
      <h2 className="font-bold text-slate-900">Who can receive from whom</h2>
      <p className="mt-1 text-sm text-slate-600">
        Red-cell compatibility used for availability search and issue. O- can donate to all groups; AB+ can receive
        from all groups.
      </p>
      {isLoading && <p className="mt-4 text-sm text-slate-500">Loading…</p>}
      {isError && (
        <p className="mt-4 text-sm text-brand-700" role="alert">
          {(error as Error).message}
        </p>
      )}
      {groups.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
          <table className="w-full min-w-[480px] border-collapse text-center text-sm" onMouseLeave={() => setHover(null)}>
            <caption className="sr-only">Blood group compatibility: rows are recipients, columns are donors</caption>
            <thead>
              <tr>
                <th scope="col" className="p-2 text-left text-xs font-medium uppercase text-slate-500">
                  Recipient \ Donor
                </th>
                {donorOrder.map((d) => (
                  <th key={d} scope="col" className={`p-2 font-semibold transition-colors ${hover?.d === d ? 'text-brand-600' : 'text-slate-700'}`}>
                    {d}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((g, ri) => (
                <tr key={g.code} className="border-t border-slate-100">
                  <th scope="row" className={`p-2 text-left font-semibold transition-colors ${hover?.r === g.code ? 'text-brand-600' : 'text-slate-700'}`}>
                    {g.code}
                  </th>
                  {donorOrder.map((d, ci) => {
                    const ok = g.canReceiveFrom.includes(d);
                    const lit = hover && (hover.r === g.code || hover.d === d);
                    return (
                      <td key={d} className={`p-1.5 transition-colors ${lit ? 'bg-brand-50/70' : ''}`} onMouseEnter={() => setHover({ r: g.code, d })}>
                        <span
                          className={`inline-flex h-7 w-7 animate-scale-in items-center justify-center rounded-full text-xs font-bold transition-transform duration-200 ${
                            ok ? 'bg-brand-600 text-white shadow-sm shadow-brand-600/30' : 'bg-slate-100 text-slate-400'
                          } ${hover?.r === g.code && hover.d === d ? 'scale-125' : ''}`}
                          style={{ animationDelay: `${(ri + ci) * 30}ms` }}
                          aria-label={ok ? `${g.code} can receive from ${d}` : `${g.code} cannot receive from ${d}`}
                        >
                          {ok ? '✓' : '–'}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

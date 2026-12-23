/** About us: what the blood bank does and the values behind the system. */
import { Link } from 'react-router-dom';
import { ArrowRight, BellRing, ClipboardList, Eye, HeartPulse, Lock, Timer } from 'lucide-react';
import { Reveal } from '../../components/motion';
import { useSite } from '../../lib/site';
import { PageHero } from './PageHero';

const values = [
  { icon: HeartPulse, title: 'Donor safety first', text: 'Eligibility rules are checked automatically before anyone donates, and a failed screening is flagged for review.' },
  { icon: Timer, title: 'No unit wasted', text: 'Stock is watched by blood group. Staff are warned before units expire, and the oldest suitable units are issued first.' },
  { icon: BellRing, title: 'Fast in emergencies', text: 'Critical requests go to the top of the queue, and matching donors can be alerted by email and SMS in minutes.' },
  { icon: Lock, title: 'Private by design', text: 'Each person sees only what their role needs. Passwords are encrypted and sessions end after inactivity.' },
  { icon: ClipboardList, title: 'Every action recorded', text: 'Who changed what, and when, is kept in an audit log that cannot be edited.' },
  { icon: Eye, title: 'Clear for everyone', text: 'Simple screens that work on phones, tablets and computers, for donors, patients, hospitals and staff alike.' },
];

export function AboutPage() {
  const site = useSite();
  return (
    <>
      <PageHero eyebrow="About us" title={<>We connect people who give blood with people who <em className="text-brand-600">need it</em>.</>}>
        {site.orgName} runs this system to manage donors, blood stock and blood requests in one place, replacing paper registers,
        spreadsheets and phone calls.
      </PageHero>

      <section className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-2">
        <Reveal>
          <h2 className="font-[family-name:var(--font-serif)] text-3xl font-semibold">Our mission</h2>
          <p className="mt-4 leading-relaxed text-slate-600">
            Every day patients wait for blood after accidents, surgery, childbirth, or because they live with conditions such as
            thalassaemia. Our job is to make sure safe blood of the right group is ready when they need it.
          </p>
          <p className="mt-4 leading-relaxed text-slate-600">
            We do that by keeping an accurate, up-to-date record of every donor, every unit in our fridges and every request we
            receive, and by making it easy for healthy people to donate again and again.
          </p>
        </Reveal>
        <Reveal delay={120} className="grid grid-cols-2 gap-4">
          {[
            ['8', 'blood groups matched'],
            ['24/7', 'emergency issue'],
            [`${site.rules.intervalDays}`, 'days between donations'],
            ['6', 'roles, each with its own view'],
          ].map(([n, l]) => (
            <div key={l} className="rounded-3xl bg-white p-6 ring-1 ring-black/5">
              <p className="font-[family-name:var(--font-serif)] text-4xl font-semibold text-brand-600">{n}</p>
              <p className="mt-1 text-sm text-slate-600">{l}</p>
            </div>
          ))}
        </Reveal>
      </section>

      <section className="border-y border-black/5 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="font-[family-name:var(--font-serif)] text-3xl font-semibold">What we stand for</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {values.map(({ icon: Icon, title, text }, i) => (
              <Reveal key={title} delay={i * 60} className="rounded-3xl bg-paper p-6">
                <Icon className="h-6 w-6 text-brand-600" aria-hidden="true" />
                <h3 className="mt-4 font-semibold">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{text}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6 px-4 py-16 sm:px-6">
        <h2 className="max-w-xl font-[family-name:var(--font-serif)] text-3xl font-semibold">Want to help, or need help? We are one message away.</h2>
        <div className="flex flex-wrap gap-3">
          <Link to="/register" className="inline-flex items-center gap-2 rounded-full bg-brand-600 px-6 py-3.5 font-semibold text-white hover:bg-brand-700">
            Join as a donor <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link to="/contact" className="inline-flex items-center rounded-full border border-ink/15 bg-white px-6 py-3.5 font-semibold">
            Contact us
          </Link>
        </div>
      </section>
    </>
  );
}

import type { ReactNode } from 'react';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import { useSite } from '../../lib/site';

const points = ['Ready to use as soon as you register', 'See when you can donate next', 'Follow every blood request online'];

/** Split-screen card used by the sign-in and registration pages. */
export function AuthCard({ title, subtitle, children, wide }: { title: string; subtitle?: ReactNode; children: ReactNode; wide?: boolean }) {
  const site = useSite();
  return (
    <div className="relative overflow-hidden px-4 py-10 sm:py-14">
      <div className="pointer-events-none absolute -left-40 -top-40 h-96 w-96 rounded-full bg-brand-100/70 blur-3xl" aria-hidden="true" />
      <div
        className={`relative mx-auto grid animate-scale-in overflow-hidden rounded-[2rem] bg-white shadow-[0_30px_80px_-30px_rgb(31_26_29/0.35)] ring-1 ring-black/5 lg:grid-cols-[0.85fr_1.15fr] ${
          wide ? 'max-w-6xl' : 'max-w-5xl'
        }`}
      >
        <aside className="relative hidden overflow-hidden bg-ink p-10 text-white lg:flex lg:flex-col">
          <div className="pointer-events-none absolute -bottom-24 -right-24 h-80 w-80 rounded-full bg-brand-600/40 blur-3xl" aria-hidden="true" />
          <p className="relative text-xs font-semibold uppercase tracking-[0.2em] text-brand-300">{site.orgName}</p>
          <p className="relative mt-4 font-[family-name:var(--font-serif)] text-4xl font-semibold leading-tight">
            Every drop tracked.
            <br />
            <em className="text-brand-300">Every request answered.</em>
          </p>
          <div className="relative my-auto grid grid-cols-4 gap-2 py-10" aria-hidden="true">
            {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((g, i) => (
              <span
                key={g}
                className="animate-fade-up rounded-xl border border-white/10 bg-white/[0.04] py-3 text-center font-[family-name:var(--font-serif)] text-lg font-semibold text-white/80"
                style={{ animationDelay: `${200 + i * 60}ms` }}
              >
                {g}
              </span>
            ))}
          </div>
          <ul className="relative space-y-3 text-sm text-white/85">
            {points.map((p, i) => (
              <li key={p} className="flex animate-fade-up items-center gap-2.5" style={{ animationDelay: `${300 + i * 120}ms` }}>
                <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-300" aria-hidden="true" /> {p}
              </li>
            ))}
          </ul>
          <p className="relative mt-8 flex items-center gap-2 border-t border-white/10 pt-5 text-xs text-white/60">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Encrypted passwords · private by role · audited
          </p>
        </aside>
        <div className="p-6 sm:p-10">
          <h1 className="animate-fade-up font-[family-name:var(--font-serif)] text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{title}</h1>
          {subtitle && <p className="mt-2 animate-fade-up text-sm text-slate-600 [animation-delay:80ms]">{subtitle}</p>}
          <div className="mt-7 animate-fade-up [animation-delay:160ms]">{children}</div>
        </div>
      </div>
    </div>
  );
}

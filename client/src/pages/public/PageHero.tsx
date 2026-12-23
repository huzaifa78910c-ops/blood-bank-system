/** Title band at the top of every public page except Home. */
import type { ReactNode } from 'react';

export function PageHero({ eyebrow, title, children }: { eyebrow: string; title: ReactNode; children?: ReactNode }) {
  return (
    <section className="relative overflow-hidden border-b border-black/5">
      <div className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-brand-100/70 blur-3xl" aria-hidden="true" />
      <div className="relative mx-auto max-w-6xl px-4 pb-14 pt-12 sm:px-6 sm:pt-16">
        <p className="animate-fade-up text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">{eyebrow}</p>
        <h1 className="mt-3 max-w-3xl animate-fade-up font-[family-name:var(--font-serif)] text-4xl font-semibold leading-[1.05] tracking-tight [animation-delay:80ms] sm:text-6xl">
          {title}
        </h1>
        {children && <div className="mt-5 max-w-2xl animate-fade-up text-lg leading-relaxed text-slate-600 [animation-delay:160ms]">{children}</div>}
      </div>
    </section>
  );
}

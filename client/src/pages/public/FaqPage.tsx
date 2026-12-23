/** Questions and answers, grouped by topic, with a quick filter. */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageCircleQuestion, Plus, Search } from 'lucide-react';
import { useSite } from '../../lib/site';
import { faqItems, type FaqItem } from '../../lib/faq';
import { PageHero } from './PageHero';

export function FaqPage() {
  const site = useSite();
  const [q, setQ] = useState('');
  const items = useMemo(() => faqItems(site), [site]);
  const shown = items.filter((i) => `${i.q} ${i.a}`.toLowerCase().includes(q.trim().toLowerCase()));
  const topics = [...new Set(items.map((i) => i.topic))] as FaqItem['topic'][];

  return (
    <>
      <PageHero eyebrow="Help centre" title="Questions and answers">
        Short answers about donating, requesting blood, your account and your privacy.
      </PageHero>
      <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
        <label className="relative block">
          <span className="sr-only">Search the questions</span>
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search, for example “how often” or “password”"
            className="w-full rounded-full border border-black/10 bg-white py-3.5 pl-12 pr-5 shadow-sm outline-none focus:border-brand-400 focus:ring-4 focus:ring-brand-100"
          />
        </label>

        {shown.length === 0 && (
          <div className="mt-10 rounded-3xl bg-white p-8 text-center ring-1 ring-black/5">
            <MessageCircleQuestion className="mx-auto h-8 w-8 text-brand-600" aria-hidden="true" />
            <p className="mt-3 font-semibold">No answer matches “{q}”.</p>
            <p className="mt-1 text-sm text-slate-600">
              Ask the assistant (the chat button at the bottom right) or <Link to="/contact" className="font-semibold text-brand-700 underline">send us a message</Link>.
            </p>
          </div>
        )}

        {topics.map((topic) => {
          const list = shown.filter((i) => i.topic === topic);
          if (!list.length) return null;
          return (
            <div key={topic} className="mt-10">
              <h2 className="font-[family-name:var(--font-serif)] text-2xl font-semibold">{topic}</h2>
              <div className="mt-3 divide-y divide-black/10 border-y border-black/10">
                {list.map((f) => (
                  <details key={f.q} className="group py-5" open={q.trim().length > 1}>
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
                      {f.q}
                      <Plus className="h-5 w-5 shrink-0 text-brand-600 transition-transform group-open:rotate-45" aria-hidden="true" />
                    </summary>
                    <p className="mt-3 text-slate-600">{f.a}</p>
                  </details>
                ))}
              </div>
            </div>
          );
        })}

        <p className="mt-12 rounded-3xl bg-ink p-6 text-white">
          Still have a question? Call <a className="font-semibold underline" href={`tel:${site.phone}`}>{site.phone}</a> or{' '}
          <Link to="/contact" className="font-semibold underline">write to us</Link>.
        </p>
      </section>
    </>
  );
}

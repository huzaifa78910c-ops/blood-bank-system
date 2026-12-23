/**
 * Renders the assistant's short Markdown safely as React elements (never as
 * HTML): paragraphs, "- " bullet and "1." numbered lists, **bold**, and
 * [links](/app/path). App paths open inside the app; other links open in a
 * new tab. Anything else is shown as plain text.
 */
import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

const INLINE = /(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g;

function inline(text: string, onNavigate?: () => void): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
    if (link) {
      const [, label, href] = link as unknown as [string, string, string];
      const cls = 'font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:decoration-brand-600';
      if (href.startsWith('/')) {
        return (
          <Link key={i} to={href} className={cls} onClick={onNavigate}>
            {label}
          </Link>
        );
      }
      if (/^https:\/\//.test(href)) {
        return (
          <a key={i} href={href} target="_blank" rel="noreferrer noopener" className={cls}>
            {label}
          </a>
        );
      }
      return <Fragment key={i}>{label}</Fragment>;
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

export function RichText({ text, onNavigate }: { text: string; onNavigate?: () => void }) {
  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r/g, '').split('\n');
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? 'ol' : 'ul';
    blocks.push(
      <Tag key={blocks.length} className={`${list.ordered ? 'list-decimal' : 'list-disc'} space-y-1 pl-5 marker:text-brand-400`}>
        {list.items.map((it, i) => (
          <li key={i}>{inline(it, onNavigate)}</li>
        ))}
      </Tag>,
    );
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]!);
      continue;
    }
    flush();
    if (!line) continue;
    blocks.push(
      <p key={blocks.length}>{inline(line.replace(/^#+\s*/, ''), onNavigate)}</p>,
    );
  }
  flush();
  return <div className="space-y-2">{blocks}</div>;
}

/**
 * Floating AI assistant (EXT-01), on every page. Answers questions about
 * donating, requesting blood and using the app. The browser sends the
 * conversation to /api/chat; the server calls Claude when an API key is set,
 * otherwise it answers from built-in FAQs. The conversation is kept for this
 * browser tab only (sessionStorage) and can be cleared.
 */
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bot, RotateCcw, Send, Sparkles, X } from 'lucide-react';
import type { RoleCode } from '@bbms/shared';
import { api, ApiError } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { RichText } from './RichText';
import { firstName as firstNameOf } from '../../lib/names';

interface Msg {
  role: 'user' | 'assistant';
  content: string;
  note?: string;
}

const STORE = 'bbms:chat';
const MAX_LEN = 2000;

const SUGGESTIONS: Record<RoleCode | 'guest', string[]> = {
  guest: ['Can I donate blood?', 'How do I register?', 'How do I request blood?', 'Who can give blood to A+?'],
  DONOR: ['Am I eligible to donate?', 'How should I prepare to donate?', 'How often can I donate?'],
  PATIENT: ['How do I request blood?', 'How do I track my request?', 'Who can give blood to A+?', 'Is O- blood available?'],
  HOSPITAL_STAFF: ['How do I submit an urgent request?', 'How do I track a request?', 'How do I search availability?'],
  BB_STAFF: ['How do I record a donation?', 'How do I find a donor?', 'How do I alert donors?', 'How are expired units handled?'],
  BB_ADMIN: ['How do I plan a donation camp?', 'Where are the reports?', 'How do I alert donors?', 'How are expired units handled?'],
  SYS_ADMIN: ['How do backups work?', 'How do I add a staff account?', 'Where do I change eligibility rules?'],
};

function load(): Msg[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(STORE) ?? '[]');
    return Array.isArray(v) ? v.slice(-30) : [];
  } catch {
    return [];
  }
}

export function ChatWidget() {
  const { user } = useAuth();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>(load);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const status = useQuery({ queryKey: ['chat-status'], queryFn: () => api.get<{ data: { ai: boolean } }>('/chat/status'), staleTime: 300_000, enabled: open });
  const ai = status.data?.data.ai;

  useEffect(() => {
    sessionStorage.setItem(STORE, JSON.stringify(messages.slice(-30)));
    scroller.current?.scrollTo?.({ top: scroller.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);

  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 150);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  async function ask(text: string) {
    const question = text.trim().slice(0, MAX_LEN);
    if (!question || busy) return;
    setError(null);
    const next: Msg[] = [...messages, { role: 'user', content: question }];
    setMessages(next);
    setDraft('');
    setBusy(true);
    try {
      const res = await api.post<{ data: { reply: string; source: 'ai' | 'faq'; notice?: string } }>('/chat', {
        messages: next.slice(-12).map(({ role, content }) => ({ role, content: content.slice(0, MAX_LEN) })),
        page: location.pathname,
      });
      setMessages((m) => [...m, { role: 'assistant', content: res.data.reply, note: res.data.notice }]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      setMessages(messages);
      setDraft(question);
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void ask(draft);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void ask(draft);
    }
  }

  const suggestions = SUGGESTIONS[user?.role ?? 'guest'];
  const firstName = (user ? firstNameOf(user.fullName) : undefined);

  return (
    <>
      {open && (
        <section
          role="dialog"
          aria-label="Blood Bank assistant"
          className="fixed inset-x-3 bottom-3 top-16 z-50 flex animate-scale-in flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xl shadow-slate-900/25 sm:inset-auto sm:bottom-24 sm:right-6 sm:h-[min(620px,calc(100vh-8rem))] sm:w-[400px] sm:origin-bottom-right"
        >
          <header className="relative overflow-hidden bg-gradient-to-br from-brand-600 via-brand-700 to-brand-900 px-4 py-3.5 text-white">
            <div className="absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/10 blur-2xl" aria-hidden="true" />
            <div className="relative flex items-center gap-3">
              <span className="relative flex h-10 w-10 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25">
                <Bot className="h-5 w-5" aria-hidden="true" />
                <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-brand-700" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="font-[family-name:var(--font-display)] text-base font-bold leading-tight">Blood Bank Assistant</h2>
                <p className="flex items-center gap-1 text-xs text-brand-100">
                  {ai ? (
                    <>
                      <Sparkles className="h-3 w-3" aria-hidden="true" /> AI answers, powered by Claude
                    </>
                  ) : (
                    'Quick answers about donating and this app'
                  )}
                </p>
              </div>
              {messages.length > 0 && (
                <button type="button" onClick={() => setMessages([])} className="rounded-lg p-2 text-brand-100 transition hover:bg-white/15 hover:text-white" aria-label="Start a new conversation" title="New conversation">
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-2 text-brand-100 transition hover:bg-white/15 hover:text-white" aria-label="Close assistant">
                <X className="h-5 w-5" />
              </button>
            </div>
          </header>

          <div ref={scroller} className="flex-1 space-y-4 overflow-y-auto bg-gradient-to-b from-slate-50 to-white px-4 py-4" aria-live="polite">
            <Bubble role="assistant">
              <p>
                Hi{firstName ? ` ${firstName}` : ''}! I can help with donating blood, requesting blood and finding your way around the app. What would you like to know?
              </p>
            </Bubble>
            {messages.length === 0 && (
              <div className="flex flex-wrap gap-2 pl-10">
                {suggestions.map((s, i) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void ask(s)}
                    style={{ animationDelay: `${120 + i * 60}ms` }}
                    className="animate-fade-up rounded-full border border-brand-200 bg-white px-3 py-1.5 text-xs font-medium text-brand-700 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-400 hover:bg-brand-50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            {messages.map((m, i) => (
              <Bubble key={i} role={m.role} note={m.note}>
                {m.role === 'assistant' ? <RichText text={m.content} onNavigate={() => window.innerWidth < 640 && setOpen(false)} /> : <p className="whitespace-pre-wrap">{m.content}</p>}
              </Bubble>
            ))}
            {busy && (
              <Bubble role="assistant">
                <span className="flex items-center gap-1 py-1" aria-label="Assistant is typing">
                  {[0, 1, 2].map((d) => (
                    <span key={d} className="h-2 w-2 animate-bounce rounded-full bg-brand-400" style={{ animationDelay: `${d * 150}ms` }} />
                  ))}
                </span>
              </Bubble>
            )}
            {error && (
              <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">
                {error}
              </p>
            )}
          </div>

          <form onSubmit={onSubmit} className="border-t border-slate-100 bg-white p-3">
            <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-1.5 transition focus-within:border-brand-400 focus-within:bg-white focus-within:ring-4 focus-within:ring-brand-100">
              <label htmlFor="chat-input" className="sr-only">
                Your question
              </label>
              <textarea
                id="chat-input"
                ref={input}
                rows={1}
                value={draft}
                maxLength={MAX_LEN}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Ask a question…"
                className="max-h-28 min-h-[40px] flex-1 resize-none bg-transparent px-2.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || !draft.trim()}
                aria-label="Send"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white shadow-md shadow-brand-600/30 transition hover:-translate-y-0.5 disabled:translate-y-0 disabled:from-slate-300 disabled:to-slate-300 disabled:shadow-none"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1.5 px-1 text-[11px] text-slate-400">General guidance only. Blood bank staff make the final medical decision.</p>
          </form>
        </section>
      )}

      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={open ? 'Close assistant' : 'Open the Blood Bank assistant'}
        className={`group fixed bottom-5 right-5 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-800 text-white shadow-xl shadow-brand-700/40 transition-all duration-300 hover:scale-110 sm:bottom-6 sm:right-6 ${open ? 'max-sm:hidden' : ''}`}
      >
        {!open && <span className="absolute inset-0 animate-ping-slow rounded-full bg-brand-500" aria-hidden="true" />}
        <span className="relative transition-transform duration-300 group-hover:rotate-[-8deg]">{open ? <X className="h-6 w-6" /> : <Bot className="h-6 w-6" />}</span>
      </button>
    </>
  );
}

function Bubble({ role, note, children }: { role: 'user' | 'assistant'; note?: string; children: ReactNode }) {
  if (role === 'user') {
    return (
      <div className="flex animate-fade-up justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-brand-600 px-3.5 py-2.5 text-sm leading-relaxed text-white shadow-md shadow-brand-600/20">{children}</div>
      </div>
    );
  }
  return (
    <div className="flex animate-fade-up items-end gap-2">
      <span className="mb-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100" aria-hidden="true">
        <Bot className="h-4 w-4" />
      </span>
      <div className="max-w-[85%]">
        <div className="rounded-2xl rounded-bl-md border border-slate-200/80 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-700 shadow-sm">{children}</div>
        {note && <p className="mt-1 px-1 text-[11px] text-slate-400">{note}</p>}
      </div>
    </div>
  );
}

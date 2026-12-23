/**
 * Shared UI kit: one look for every page (SRS 3.3 unified palette, NFR-04
 * simple labelled forms). Every input has a visible label and shows its
 * error message right under it.
 */
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ComponentType, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { AlertTriangle, CheckCircle2, Inbox, Info, Loader2, XCircle } from 'lucide-react';

const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(' ');

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
const variants: Record<Variant, string> = {
  primary:
    'bg-brand-600 text-white shadow-md shadow-brand-700/20 hover:-translate-y-0.5 hover:bg-brand-700 hover:shadow-lg hover:shadow-brand-700/25 disabled:bg-brand-300 disabled:shadow-none disabled:translate-y-0',
  secondary:
    'border border-black/10 bg-white text-ink hover:-translate-y-0.5 hover:border-ink/25 hover:shadow-md disabled:text-slate-400 disabled:translate-y-0 disabled:shadow-none',
  danger:
    'bg-red-700 text-white shadow-md shadow-red-800/20 hover:-translate-y-0.5 hover:bg-red-800 hover:shadow-lg disabled:bg-red-300 disabled:translate-y-0',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
};

export function Button({
  variant = 'primary',
  loading = false,
  className,
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  return (
    <button
      type="button"
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition-all duration-200 active:translate-y-0 active:scale-[0.96] disabled:cursor-not-allowed',
        variants[variant],
        className,
      )}
      disabled={disabled || loading}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

interface FieldProps {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
}

function FieldShell({ id, label, error, hint, required, children }: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className="group">
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-slate-700 transition-colors group-focus-within:text-brand-700">
        {label}
        {required && <span className="text-brand-600"> *</span>}
      </label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-slate-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1 animate-fade-in text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const inputClass = (error?: string) =>
  cx(
    'block w-full rounded-xl border bg-white/90 px-3.5 py-2.5 text-sm text-slate-900 shadow-sm transition-all duration-200 placeholder:text-slate-400 hover:border-slate-400 focus:bg-white focus:outline-none focus:ring-4',
    error ? 'border-red-500 focus:ring-red-100' : 'border-slate-300 focus:border-brand-500 focus:ring-brand-100',
  );

export function TextField({ label, error, hint, required, id, ...rest }: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldShell id={fid} label={label} error={error} hint={hint} required={required}>
      <input
        id={fid}
        className={inputClass(error)}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${fid}-error` : hint ? `${fid}-hint` : undefined}
        required={required}
        {...rest}
      />
    </FieldShell>
  );
}

export function TextAreaField({ label, error, hint, required, id, ...rest }: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldShell id={fid} label={label} error={error} hint={hint} required={required}>
      <textarea
        id={fid}
        className={inputClass(error)}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${fid}-error` : hint ? `${fid}-hint` : undefined}
        required={required}
        rows={3}
        {...rest}
      />
    </FieldShell>
  );
}

export function SelectField({
  label,
  error,
  hint,
  required,
  id,
  children,
  ...rest
}: FieldProps & SelectHTMLAttributes<HTMLSelectElement>) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldShell id={fid} label={label} error={error} hint={hint} required={required}>
      <select
        id={fid}
        className={inputClass(error)}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${fid}-error` : undefined}
        required={required}
        {...rest}
      >
        {children}
      </select>
    </FieldShell>
  );
}

type Tone = 'info' | 'success' | 'warning' | 'error';
const tones: Record<Tone, { box: string; Icon: typeof Info }> = {
  info: { box: 'border-sky-200 bg-sky-50 text-sky-900', Icon: Info },
  success: { box: 'border-ok-600/30 bg-ok-50 text-ok-700', Icon: CheckCircle2 },
  warning: { box: 'border-warn-600/30 bg-warn-50 text-warn-700', Icon: AlertTriangle },
  error: { box: 'border-red-200 bg-red-50 text-red-800', Icon: XCircle },
};

export function Alert({ tone = 'info', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  const { box, Icon } = tones[tone];
  return (
    <div className={cx('flex animate-fade-up gap-2.5 rounded-xl border p-3.5 text-sm shadow-sm', box, className)} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section
      className={cx(
        'spotlight animate-fade-up rounded-2xl bg-white shadow-[0_1px_2px_rgb(31_26_29/0.04),0_10px_30px_-18px_rgb(31_26_29/0.25)] ring-1 ring-black/5 transition-shadow duration-300 hover:shadow-[0_1px_2px_rgb(31_26_29/0.04),0_18px_40px_-20px_rgb(31_26_29/0.3)]',
        className,
      )}
    >
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-black/5 px-5 py-3.5">
          {title && (
            <h2 className="flex items-center gap-2 font-semibold text-ink">
              <span className="h-2 w-2 rounded-full bg-brand-600" aria-hidden="true" />
              {title}
            </h2>
          )}
          {actions}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

const badgeTones = {
  gray: 'bg-slate-100 text-slate-700 ring-slate-200',
  green: 'bg-ok-50 text-ok-700 ring-ok-600/20',
  red: 'bg-red-50 text-red-700 ring-red-600/15',
  amber: 'bg-warn-50 text-warn-700 ring-warn-600/20',
  blue: 'bg-sky-50 text-sky-700 ring-sky-600/15',
} as const;
const badgeDots = { gray: 'bg-slate-400', green: 'bg-ok-600', red: 'bg-red-600', amber: 'bg-warn-600', blue: 'bg-sky-600' } as const;

export function Badge({ tone = 'gray', children }: { tone?: keyof typeof badgeTones; children: ReactNode }) {
  return (
    <span className={cx('inline-flex animate-pop-in items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset', badgeTones[tone])}>
      <span className={cx('h-1.5 w-1.5 rounded-full', badgeDots[tone])} aria-hidden="true" />
      {children}
    </span>
  );
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="space-y-3 py-4" role="status">
      <div className="flex items-center gap-2 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin text-brand-600" aria-hidden="true" /> {label}
      </div>
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          aria-hidden="true"
          className="h-3 animate-shimmer rounded-full bg-gradient-to-r from-slate-100 via-slate-200 to-slate-100 bg-[length:200%_100%]"
          style={{ width: `${92 - i * 18}%` }}
        />
      ))}
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-7 flex animate-fade-up flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-[family-name:var(--font-serif)] text-3xl font-semibold tracking-tight text-ink sm:text-[2.1rem]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-slate-600">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  if (total === 0) return null; // the empty state already explains there is nothing to page through
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-4 text-sm text-slate-600">
      <span>
        {from}–{to} of {total}
      </span>
      <div className="flex gap-2">
        <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

/** Accessible confirmation dialog (never the browser's confirm()). */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  tone = 'danger',
  loading,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  tone?: 'danger' | 'primary';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close?.();
  }, [open]);
  if (!open) return null;
  return (
    <dialog
      ref={ref}
      className="m-auto w-full max-w-md rounded-2xl border border-slate-200 p-0 shadow-2xl backdrop:bg-slate-900/50"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      aria-labelledby="confirm-title"
    >
      <div className="p-5">
        <h2 id="confirm-title" className="text-lg font-semibold text-slate-900">
          {title}
        </h2>
        <div className="mt-2 text-sm text-slate-600">{children}</div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button variant={tone} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

/**
 * Friendly "nothing here yet" panel: an icon, an optional title, a short
 * explanation of what will appear here, and an optional next step.
 */
export function EmptyState({
  children,
  title,
  icon: Icon = Inbox,
  action,
}: {
  children?: ReactNode;
  title?: string;
  icon?: ComponentType<{ className?: string }>;
  action?: ReactNode;
}) {
  return (
    <div className="flex animate-fade-in flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-slate-200 bg-white/60 px-6 py-10 text-center text-sm text-slate-500">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-600" aria-hidden="true">
        <Icon className="h-6 w-6" />
      </span>
      {title && <p className="font-semibold text-slate-800">{title}</p>}
      {children && <div className="max-w-md">{children}</div>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

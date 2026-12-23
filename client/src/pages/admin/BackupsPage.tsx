/**
 * NFR-06 Backups page (System Administrator). Shows whether backups are
 * healthy, the daily schedule and retention, and every backup file. From
 * here the administrator can take a backup now, check a backup (restore it
 * into a temporary database that is deleted afterwards), download it, upload one from another PC, restore
 * it into the live database (after typing RESTORE), or delete it.
 */
import { useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, CheckCircle2, DatabaseBackup, Download, FolderOpen, HardDrive, Loader2, RotateCcw, ShieldAlert, ShieldCheck, Stethoscope, Trash2, Upload } from 'lucide-react';
import { api, ApiError, uploadFile } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, PageHeader, SelectField, Spinner, TextField } from '../../components/ui';

interface Backup {
  file: string;
  kind: 'scheduled' | 'manual' | 'pre-restore' | 'uploaded' | 'command-line';
  createdAt: string;
  createdBy: { id: number; username: string } | null;
  sizeKb: number;
  sha256: string;
  durationSeconds: number;
  schemaVersion: string | null;
  note?: string;
}

interface Status {
  enabled: boolean;
  hour: number;
  keepDays: number;
  alwaysKeep: number;
  nextRunAt: string | null;
  folder: string;
  database: string;
  count: number;
  totalSizeKb: number;
  lastBackup: Backup | null;
  healthy: boolean;
  tools: { ok: boolean; message: string };
  busy: string | null;
  lastError: { at: string; message: string } | null;
}

interface VerifyResult {
  ok: boolean;
  message: string;
  seconds: number;
  tables: { table: string; backupRows: number; liveRows: number }[];
}

const KIND: Record<Backup['kind'], { label: string; tone: 'gray' | 'green' | 'blue' | 'amber' }> = {
  scheduled: { label: 'Automatic', tone: 'green' },
  manual: { label: 'Manual', tone: 'blue' },
  'pre-restore': { label: 'Safety copy', tone: 'amber' },
  uploaded: { label: 'Uploaded', tone: 'gray' },
  'command-line': { label: 'Command line', tone: 'gray' },
};

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
/** "Today, 2:00 AM", "Tomorrow, 2:00 AM" or a date. */
function friendly(iso: string) {
  const d = new Date(iso);
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const t = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (day === today) return `Today, ${t}`;
  if (day === today + 86_400_000) return `Tomorrow, ${t}`;
  if (day === today - 86_400_000) return `Yesterday, ${t}`;
  return when(iso);
}
const size = (kb: number) => (kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`);
const hourLabel = (h: number) => new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export function BackupsPage() {
  const qc = useQueryClient();
  const { logout } = useAuth();
  const q = useQuery({ queryKey: ['backups'], queryFn: () => api.get<{ data: { status: Status; backups: Backup[] } }>('/backups'), refetchInterval: 30_000 });
  const [notice, setNotice] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [verify, setVerify] = useState<{ file: string; result: VerifyResult } | null>(null);
  const [restoreFile, setRestoreFile] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [deleteFile, setDeleteFile] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  if (q.isLoading) return <Spinner />;
  if (q.isError || !q.data) return <Alert tone="error">{(q.error as Error)?.message}</Alert>;
  const { status: st, backups } = q.data.data;
  const refresh = () => qc.invalidateQueries({ queryKey: ['backups'] });

  async function run(label: string, fn: () => Promise<void>) {
    setNotice(null);
    setWorking(label);
    try {
      await fn();
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof ApiError ? err.message : 'Something went wrong.' });
    } finally {
      setWorking(null);
      void refresh();
    }
  }

  const backupNow = () =>
    run('backup', async () => {
      const r = await api.post<{ data: Backup }>('/backups');
      setNotice({ tone: 'success', text: `Backup saved: ${r.data.file} (${size(r.data.sizeKb)}).` });
    });

  const check = (file: string) =>
    run(`verify:${file}`, async () => {
      const r = await api.post<{ data: VerifyResult }>(`/backups/${encodeURIComponent(file)}/verify`);
      setVerify({ file, result: r.data });
    });

  const remove = (file: string) =>
    run(`delete:${file}`, async () => {
      await api.delete(`/backups/${encodeURIComponent(file)}`);
      setDeleteFile(null);
      setNotice({ tone: 'success', text: `Deleted ${file}.` });
    });

  const upload = (file: File | undefined) =>
    file &&
    run('upload', async () => {
      const r = await uploadFile<{ data: Backup }>(`/backups/upload?name=${encodeURIComponent(file.name)}`, file);
      setNotice({ tone: 'success', text: `Uploaded as ${r.data.file}. Use “Check” before restoring it.` });
      if (fileInput.current) fileInput.current.value = '';
    });

  async function restore() {
    if (!restoreFile) return;
    setWorking(`restore:${restoreFile}`);
    try {
      await api.post(`/backups/${encodeURIComponent(restoreFile)}/restore`, { confirm: confirmText });
      sessionStorage.setItem('bbms:restored', restoreFile);
      await logout().catch(() => undefined);
      window.location.assign('/login?restored=1');
    } catch (err) {
      setNotice({ tone: 'error', text: err instanceof ApiError ? err.message : 'Restore failed.' });
      setWorking(null);
      setRestoreFile(null);
      void refresh();
    }
  }

  return (
    <>
      <PageHeader
        title="Backups"
        description="Automatic daily database backups, with checks and one-click restore. Every action is recorded in the audit log."
        actions={
          <>
            <input ref={fileInput} type="file" accept=".gz,application/gzip" className="sr-only" id="backup-upload" onChange={(e) => void upload(e.target.files?.[0])} />
            <Button variant="secondary" onClick={() => fileInput.current?.click()} loading={working === 'upload'} disabled={Boolean(working)}>
              <Upload className="h-4 w-4" aria-hidden="true" /> Upload backup
            </Button>
            <Button onClick={() => void backupNow()} loading={working === 'backup'} disabled={Boolean(working) || !st.tools.ok}>
              <DatabaseBackup className="h-4 w-4" aria-hidden="true" /> Back up now
            </Button>
          </>
        }
      />

      {notice && (
        <Alert tone={notice.tone} className="mb-5">
          {notice.text}
        </Alert>
      )}
      {!st.tools.ok && (
        <Alert tone="error" className="mb-5">
          {st.tools.message}
        </Alert>
      )}
      {st.lastError && (
        <Alert tone="error" className="mb-5">
          Last backup attempt failed on {when(st.lastError.at)}: {st.lastError.message}
        </Alert>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatusTile
          tone={st.healthy ? 'ok' : 'bad'}
          icon={st.healthy ? ShieldCheck : ShieldAlert}
          label="Protection"
          value={st.healthy ? 'Up to date' : st.lastBackup ? 'Backup overdue' : 'No backup yet'}
          sub={st.lastBackup ? `Last: ${friendly(st.lastBackup.createdAt)}` : 'Take the first backup now'}
        />
        <StatusTile
          icon={CalendarClock}
          label="Next automatic backup"
          value={st.nextRunAt ? friendly(st.nextRunAt) : 'Off'}
          sub={st.enabled ? `Daily at ${hourLabel(st.hour)}` : 'Automatic backups are switched off'}
        />
        <StatusTile icon={HardDrive} label="Stored" value={`${st.count} backup${st.count === 1 ? '' : 's'}`} sub={`${size(st.totalSizeKb)} in total`} />
        <StatusTile icon={RotateCcw} label="Kept for" value={`${st.keepDays} days`} sub={`The newest ${st.alwaysKeep} are always kept`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Backup files" className="lg:col-span-2">
          {backups.length === 0 ? (
            <EmptyState>No backups yet. Click “Back up now”.</EmptyState>
          ) : (
            <ul className="-mx-2 divide-y divide-slate-100">
              {backups.map((b, i) => {
                const k = KIND[b.kind];
                const busyHere = working?.endsWith(`:${b.file}`);
                return (
                  <li key={b.file} className="animate-fade-up px-2 py-3.5" style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">{when(b.createdAt)}</span>
                          <Badge tone={k.tone}>{k.label}</Badge>
                          {i === 0 && <Badge tone="green">Newest</Badge>}
                        </div>
                        <div className="mt-1 truncate font-mono text-xs text-slate-500" title={b.file}>
                          {b.file}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {size(b.sizeKb)}
                          {b.createdBy && ` · by ${b.createdBy.username}`}
                          {b.note && ` · ${b.note}`}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <IconAction label="Check" icon={Stethoscope} onClick={() => void check(b.file)} busy={working === `verify:${b.file}`} disabled={Boolean(working)} />
                        <a
                          href={`/api/backups/${encodeURIComponent(b.file)}/download`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-brand-200 hover:text-brand-700"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" /> Download
                        </a>
                        <IconAction
                          label="Restore"
                          icon={RotateCcw}
                          onClick={() => {
                            setConfirmText('');
                            setRestoreFile(b.file);
                          }}
                          disabled={Boolean(working)}
                          danger
                        />
                        <IconAction label="Delete" icon={Trash2} onClick={() => setDeleteFile(b.file)} busy={working === `delete:${b.file}`} disabled={Boolean(working) || backups.length <= 1} />
                      </div>
                    </div>
                    {busyHere && working?.startsWith('verify') && <p className="mt-2 text-xs text-slate-500">Restoring into a temporary copy to check it…</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <div className="space-y-6">
          <ScheduleCard st={st} onSaved={() => void refresh()} />
          <Card title="Where backups are saved">
            <p className="flex items-start gap-2 break-all text-sm text-slate-600">
              <FolderOpen className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
              {st.folder}
            </p>
            <p className="mt-3 text-xs text-slate-500">
              For extra safety, copy the newest file to a USB drive or cloud folder now and then. Each file holds the whole database (“{st.database}”) and has a checksum to detect damage.
            </p>
          </Card>
        </div>
      </div>

      {verify && (
        <ConfirmDialog open title={verify.result.ok ? 'Backup check passed' : 'Backup check failed'} confirmLabel="Close" tone="primary" onConfirm={() => setVerify(null)} onCancel={() => setVerify(null)}>
          <div className="space-y-3">
            <p className={`flex items-start gap-2 ${verify.result.ok ? 'text-ok-700' : 'text-red-700'}`}>
              {verify.result.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />}
              {verify.result.message}
            </p>
            {verify.result.tables.length > 0 && (
              <div className="max-h-64 overflow-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Table</th>
                      <th className="px-3 py-2 text-right font-semibold">In backup</th>
                      <th className="px-3 py-2 text-right font-semibold">Live now</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {verify.result.tables.map((t) => (
                      <tr key={t.table}>
                        <td className="px-3 py-1.5 font-mono">{t.table}</td>
                        <td className="px-3 py-1.5 text-right">{t.backupRows}</td>
                        <td className={`px-3 py-1.5 text-right ${t.liveRows !== t.backupRows ? 'font-semibold text-warn-700' : ''}`}>{t.liveRows}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </ConfirmDialog>
      )}

      <ConfirmDialog
        open={Boolean(restoreFile)}
        title="Restore this backup?"
        confirmLabel="Restore now"
        loading={Boolean(working?.startsWith('restore'))}
        onConfirm={() => void (confirmText === 'RESTORE' ? restore() : undefined)}
        onCancel={() => setRestoreFile(null)}
      >
        <div className="space-y-3">
          <p>
            All current data will be replaced with the data in <strong className="break-all">{restoreFile}</strong>. Anything entered after that backup will be gone.
          </p>
          <ul className="list-disc space-y-1 pl-5 text-xs">
            <li>A safety copy of today&apos;s data is taken first, so you can undo this.</li>
            <li>The app pauses for a moment, and everyone is signed out.</li>
          </ul>
          <TextField label="Type RESTORE to confirm" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" />
          {working?.startsWith('restore') && (
            <p className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Restoring. Do not close this page.
            </p>
          )}
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(deleteFile)}
        title="Delete this backup?"
        confirmLabel="Delete"
        loading={Boolean(working?.startsWith('delete'))}
        onConfirm={() => deleteFile && void remove(deleteFile)}
        onCancel={() => setDeleteFile(null)}
      >
        <span className="break-all">{deleteFile}</span> will be permanently deleted.
      </ConfirmDialog>
    </>
  );
}

function StatusTile({ icon: Icon, label, value, sub, tone }: { icon: typeof HardDrive; label: string; value: string; sub: string; tone?: 'ok' | 'bad' }) {
  const ring = tone === 'ok' ? 'from-ok-600 to-emerald-500' : tone === 'bad' ? 'from-red-600 to-orange-500' : 'from-brand-500 to-brand-700';
  return (
    <div className="animate-fade-up rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex items-center gap-3">
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br ${ring} text-white shadow-md`}>
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-500">{label}</div>
          <div className="truncate font-[family-name:var(--font-display)] text-base font-bold text-slate-900">{value}</div>
        </div>
      </div>
      <div className="mt-2 text-xs text-slate-500">{sub}</div>
    </div>
  );
}

function IconAction({ label, icon: Icon, onClick, busy, disabled, danger }: { label: string; icon: typeof HardDrive; onClick: () => void; busy?: boolean; disabled?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
        danger ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100' : 'border-slate-200 bg-white text-slate-700 hover:border-brand-200 hover:text-brand-700'
      }`}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Icon className="h-3.5 w-3.5" aria-hidden="true" />} {label}
    </button>
  );
}

function ScheduleCard({ st, onSaved }: { st: Status; onSaved: () => void }) {
  const [enabled, setEnabled] = useState(st.enabled ? '1' : '0');
  const [hour, setHour] = useState(String(st.hour));
  const [keep, setKeep] = useState(String(st.keepDays));
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    const k = Number(keep);
    if (!Number.isInteger(k) || k < 1 || k > 365) {
      setMsg({ tone: 'error', text: 'Keep backups for 1 to 365 days.' });
      return;
    }
    setBusy(true);
    try {
      await api.put('/settings', { backup_enabled: Number(enabled), backup_hour: Number(hour), backup_keep_days: k });
      setMsg({ tone: 'success', text: 'Schedule saved.' });
      onSaved();
    } catch (err) {
      setMsg({ tone: 'error', text: err instanceof ApiError ? err.message : 'Could not save.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Schedule">
      <form onSubmit={save} className="space-y-4" noValidate>
        <SelectField label="Automatic daily backup" value={enabled} onChange={(e) => setEnabled(e.target.value)}>
          <option value="1">On</option>
          <option value="0">Off</option>
        </SelectField>
        <SelectField label="Time of day" value={hour} onChange={(e) => setHour(e.target.value)} hint="Runs when the server is on; if the PC was off, it runs as soon as the server starts.">
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h} value={h}>
              {hourLabel(h)}
            </option>
          ))}
        </SelectField>
        <TextField label="Keep backups for (days)" type="number" min={1} max={365} value={keep} onChange={(e) => setKeep(e.target.value)} />
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <Button type="submit" variant="secondary" loading={busy} className="w-full">
          Save schedule
        </Button>
      </form>
    </Card>
  );
}

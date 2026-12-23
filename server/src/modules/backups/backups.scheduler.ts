/**
 * NFR-06 automatic daily backup, run by the API server itself (no Windows
 * Task Scheduler setup needed). Every 5 minutes it checks: if automatic
 * backups are on, today's backup time (Settings: backup_hour) has passed, and
 * no backup has been taken since then, it takes one. So if the PC was off at
 * the backup time, the backup runs as soon as the server starts again, and
 * at most about 24 hours of data can ever be lost.
 */
import { getNumberSetting } from '../../lib/settings.js';
import { listBackups } from './backup.core.js';
import { isRestoring, runBackup } from './backups.service.js';

const CHECK_EVERY_MS = 5 * 60_000;

/** The most recent scheduled backup time at or before now. */
export function lastDueTime(hour: number, now = new Date()): Date {
  const due = new Date(now);
  due.setHours(hour, 0, 0, 0);
  if (due > now) due.setDate(due.getDate() - 1);
  return due;
}

/** True when an automatic backup should run now. */
export function isBackupDue(hour: number, lastBackupAt: Date | null, now = new Date()): boolean {
  return !lastBackupAt || lastBackupAt < lastDueTime(hour, now);
}

export async function checkAndRun(now = new Date()): Promise<boolean> {
  if ((await getNumberSetting('backup_enabled')) !== 1 || isRestoring()) return false;
  const hour = await getNumberSetting('backup_hour');
  const last = listBackups().find((b) => b.kind !== 'uploaded');
  if (!isBackupDue(hour, last ? new Date(last.createdAt) : null, now)) return false;
  await runBackup('scheduled');
  return true;
}

export function startBackupScheduler(): NodeJS.Timeout {
  const run = () => void checkAndRun().catch((err) => console.error('[backup] automatic backup failed:', (err as Error).message));
  // First check one minute after start, so start-up stays fast.
  const first = setTimeout(run, 60_000);
  first.unref();
  const timer = setInterval(run, CHECK_EVERY_MS);
  timer.unref();
  return timer;
}

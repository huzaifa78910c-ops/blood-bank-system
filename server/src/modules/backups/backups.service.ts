/**
 * Backups page logic (NFR-06, System Administrator): take a backup now, list,
 * check (restore drill), restore, upload, download and delete backups.
 *
 * Only one backup job runs at a time. While a backup is restored into the live
 * database, the API answers every other request with 503 "maintenance" (see
 * maintenanceGuard), because tables are being replaced underneath it.
 * Before a live restore, a safety backup of the current data is taken, so a
 * restore of the wrong file can itself be undone.
 * Every action is written to the audit log.
 */
import { createWriteStream, existsSync, mkdirSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import type { Request, RequestHandler } from 'express';
import { db } from '../../db/knex.js';
import { SCHEMA_VERSION } from '../../db/schema.js';
import { recordAudit } from '../../lib/audit.js';
import { MemorySessionStore } from '../../middleware/session.js';
import { AppError } from '../../lib/errors.js';
import { getNumberSetting, invalidateSettingsCache } from '../../lib/settings.js';
import {
  ACTIVE_DATABASE,
  ALWAYS_KEEP,
  BACKUP_DIR,
  applyRetention,
  backupPath,
  checkIntegrity,
  createBackup,
  deleteBackupFiles,
  isBackupName,
  listBackups,
  logLine,
  restoreInto,
  restoreDrill,
  schemaVersionOf,
  sha256File,
  toolsStatus,
  writeManifest,
  type BackupKind,
  type BackupManifest,
} from './backup.core.js';

// ---------- One job at a time, and maintenance mode during a live restore ----------

let busy: string | null = null;
let maintenance: { since: string; reason: string } | null = null;
let lastError: { at: string; message: string } | null = null;

async function exclusive<T>(label: string, fn: () => Promise<T>): Promise<T> {
  if (busy) throw new AppError(409, 'BACKUP_BUSY', `Please wait: a ${busy} is already running.`);
  busy = label;
  try {
    return await fn();
  } finally {
    busy = null;
  }
}

/** Express middleware: 503 for every API call while the live database is being restored. */
export const maintenanceGuard: RequestHandler = (req, res, next) => {
  if (!maintenance || req.path.startsWith('/health')) return next();
  res.status(503).set('Retry-After', '30').json({
    error: { code: 'MAINTENANCE', message: 'The database is being restored from a backup. Please try again in a minute.' },
  });
};

export function isRestoring() {
  return maintenance !== null;
}

// ---------- Status and list ----------

const actor = (req?: Request) => (req?.user ? { id: req.user.id, username: req.user.username } : null);

function publicView(b: BackupManifest) {
  return { ...b, sizeKb: Math.max(1, Math.round(b.sizeBytes / 1024)) };
}

/** Next time the automatic backup will run, in server PC local time. */
export function nextScheduledRun(hour: number, now = new Date()): Date {
  const next = new Date(now);
  next.setHours(hour, 0, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next;
}

export async function status() {
  const enabled = (await getNumberSetting('backup_enabled')) === 1;
  const hour = await getNumberSetting('backup_hour');
  const keepDays = await getNumberSetting('backup_keep_days');
  const backups = listBackups();
  const last = backups[0] ?? null;
  const tools = toolsStatus();
  const ageHours = last ? (Date.now() - new Date(last.createdAt).getTime()) / 3_600_000 : null;
  return {
    enabled,
    hour,
    keepDays,
    alwaysKeep: ALWAYS_KEEP,
    nextRunAt: enabled ? nextScheduledRun(hour).toISOString() : null,
    folder: BACKUP_DIR,
    database: ACTIVE_DATABASE,
    count: backups.length,
    totalSizeKb: Math.round(backups.reduce((s, b) => s + b.sizeBytes, 0) / 1024),
    lastBackup: last ? publicView(last) : null,
    // NFR-06 allows at most 24 hours of data loss.
    healthy: tools.ok && ageHours !== null && ageHours <= 26,
    tools,
    busy,
    lastError,
  };
}

export function list() {
  return listBackups().map(publicView);
}

// ---------- Actions ----------

export async function runBackup(kind: BackupKind, req?: Request, note?: string) {
  return exclusive('backup', async () => {
    try {
      const manifest = await createBackup({ kind, createdBy: actor(req), note });
      const deleted = applyRetention(await getNumberSetting('backup_keep_days'));
      lastError = null;
      await recordAudit({ req, userId: req ? undefined : null, action: 'BACKUP_CREATED', entityType: 'backup', entityId: manifest.file, newValues: { kind, sizeBytes: manifest.sizeBytes, deletedOld: deleted } });
      return publicView(manifest);
    } catch (err) {
      lastError = { at: new Date().toISOString(), message: (err as Error).message };
      logLine(`FAILED ${kind} backup: ${(err as Error).message}`);
      await recordAudit({ req, userId: req ? undefined : null, action: 'BACKUP_FAILED', entityType: 'backup', newValues: { kind, error: (err as Error).message.slice(0, 500) } }).catch(() => undefined);
      throw new AppError(500, 'BACKUP_FAILED', `Backup failed: ${(err as Error).message}`);
    }
  });
}

function requireExisting(name: string) {
  if (!isBackupName(name) || !existsSync(backupPath(name))) throw AppError.notFound('Backup not found.');
  return backupPath(name);
}

export function downloadPath(name: string) {
  return requireExisting(name);
}

/** Restore drill: loads the backup into a temporary database, compares row counts with live data, then deletes it. */
export async function verify(name: string, req: Request) {
  requireExisting(name);
  return exclusive('backup check', async () => {
    const integrity = await checkIntegrity(name);
    if (!integrity.ok) {
      await recordAudit({ req, action: 'BACKUP_VERIFIED', entityType: 'backup', entityId: name, newValues: { ok: false, message: integrity.message } });
      return { ok: false, message: integrity.message, seconds: 0, tables: [] };
    }
    try {
      const { seconds, restored, live } = await restoreDrill(name);
      const tables = Object.entries(restored).map(([table, rows]) => ({ table, backupRows: rows, liveRows: live[table] ?? 0 }));
      const result = { ok: true, message: `Backup restored into a temporary copy in ${seconds} s and compared with the live data; the temporary copy was then deleted. ${integrity.message}`, seconds, tables };
      await recordAudit({ req, action: 'BACKUP_VERIFIED', entityType: 'backup', entityId: name, newValues: { ok: true, seconds, tables: tables.length } });
      return result;
    } catch (err) {
      await recordAudit({ req, action: 'BACKUP_VERIFIED', entityType: 'backup', entityId: name, newValues: { ok: false, message: (err as Error).message.slice(0, 500) } });
      throw new AppError(500, 'BACKUP_VERIFY_FAILED', `Restore check failed: ${(err as Error).message}`);
    }
  });
}

/**
 * Disaster recovery: replaces the live database with the backup.
 * 1. checks the file  2. takes a safety backup  3. maintenance mode on
 * 4. restores  5. checks the backup has this app's table layout (if not,
 * the safety backup is put back)  6. maintenance off, everyone signed out, audit.
 */
export async function restoreLive(name: string, req: Request) {
  requireExisting(name);
  const who = actor(req);
  const ip = req.ip;
  return exclusive('restore', async () => {
    const integrity = await checkIntegrity(name);
    if (!integrity.ok) throw AppError.badRequest(`This backup cannot be restored: ${integrity.message}`);

    const safety = await createBackup({ kind: 'pre-restore', createdBy: who, note: `Taken automatically before restoring ${name}` });
    await recordAudit({ req, action: 'BACKUP_RESTORE_STARTED', entityType: 'backup', entityId: name, newValues: { safetyBackup: safety.file } });

    maintenance = { since: new Date().toISOString(), reason: `Restoring ${name}` };
    const t0 = Date.now();
    try {
      await restoreInto(name, ACTIVE_DATABASE);
      const version = await schemaVersionOf(ACTIVE_DATABASE);
      if (version !== SCHEMA_VERSION) {
        // A backup from an older version of the app (different tables): put the current data back.
        await restoreInto(safety.file, ACTIVE_DATABASE);
        throw new AppError(
          400,
          'BACKUP_OLD_VERSION',
          'This backup was made by an older version of the app with a different set of tables, so it cannot be restored here. Your data was not changed.',
        );
      }
      invalidateSettingsCache();
      // Accounts may differ in the restored data, so everyone signs in again.
      MemorySessionStore.clearAll();
    } catch (err) {
      if (err instanceof AppError) throw err;
      lastError = { at: new Date().toISOString(), message: (err as Error).message };
      logLine(`FAILED restore of ${name}: ${(err as Error).message}. Safety backup: ${safety.file}`);
      throw new AppError(500, 'RESTORE_FAILED', `Restore failed: ${(err as Error).message}. Your data before the restore is saved in ${safety.file}; restore that file to go back.`);
    } finally {
      maintenance = null;
    }
    const seconds = Math.round((Date.now() - t0) / 100) / 10;
    logLine(`OK restored ${name} into ${ACTIVE_DATABASE} in ${seconds} s (safety backup ${safety.file})`);
    // Written into the restored database, so the history shows the restore.
    await db('audit_logs').insert({
      user_id: who && (await db('users').where({ id: who.id }).first('id')) ? who.id : null,
      action: 'BACKUP_RESTORED',
      entity_type: 'backup',
      entity_id: name.slice(0, 64),
      new_values: JSON.stringify({ seconds, safetyBackup: safety.file, restoredBy: who?.username ?? null }),
      ip_address: ip ?? null,
    });
    return { restored: name, seconds, safetyBackup: safety.file };
  });
}

export async function remove(name: string, req: Request) {
  requireExisting(name);
  if (busy) throw new AppError(409, 'BACKUP_BUSY', `Please wait: a ${busy} is running.`);
  const all = listBackups();
  if (all.length <= 1) throw AppError.badRequest('This is the only backup. Take another backup before deleting it.');
  deleteBackupFiles(name);
  logLine(`Deleted backup ${name} by ${req.user?.username}`);
  await recordAudit({ req, action: 'BACKUP_DELETED', entityType: 'backup', entityId: name });
}

const GZIP_MAGIC = Buffer.from([0x1f, 0x8b]);
export const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024; // 1 GB

/** Saves an uploaded .sql.gz (e.g. a backup copied from another PC) so it can be checked and restored. */
export async function upload(originalName: string, body: Readable, req: Request) {
  const base = path.basename(originalName || '').replace(/[^A-Za-z0-9_.-]/g, '_');
  if (!base.endsWith('.sql.gz')) throw AppError.badRequest('Choose a backup file ending in .sql.gz.');
  return exclusive('upload', async () => {
    mkdirSync(BACKUP_DIR, { recursive: true });
    let name = `uploaded-${base}`.slice(0, 120);
    if (!name.endsWith('.sql.gz')) name = `${name.replace(/\.sql\.gz$/, '')}.sql.gz`;
    for (let i = 2; existsSync(path.join(BACKUP_DIR, name)); i++) name = `uploaded-${i}-${base}`.slice(0, 120);
    const file = path.join(BACKUP_DIR, name);
    let bytes = 0;
    let head: Buffer | null = null;
    try {
      await pipeline(
        body,
        async function* (source) {
          for await (const chunk of source as AsyncIterable<Buffer>) {
            if (!head) head = chunk.subarray(0, 2);
            bytes += chunk.length;
            if (bytes > MAX_UPLOAD_BYTES) throw AppError.badRequest('The file is larger than 1 GB.');
            yield chunk;
          }
        },
        createWriteStream(file),
      );
    } catch (err) {
      if (existsSync(file)) unlinkSync(file);
      throw err instanceof AppError ? err : AppError.badRequest('The upload did not finish. Try again.');
    }
    if (!bytes || !head || !(head as Buffer).equals(GZIP_MAGIC)) {
      unlinkSync(file);
      throw AppError.badRequest('This is not a gzip backup file (.sql.gz).');
    }
    const integrity = await checkIntegrity(name);
    if (!integrity.ok) {
      unlinkSync(file);
      throw AppError.badRequest(integrity.message);
    }
    const manifest: BackupManifest = {
      file: name,
      database: ACTIVE_DATABASE,
      kind: 'uploaded',
      createdAt: new Date().toISOString(),
      createdBy: actor(req),
      sizeBytes: statSync(file).size,
      sha256: await sha256File(file),
      durationSeconds: 0,
      schemaVersion: null,
      note: `Uploaded as ${base}`,
    };
    writeManifest(file, manifest);
    logLine(`Uploaded backup ${name} by ${req.user?.username}`);
    await recordAudit({ req, action: 'BACKUP_UPLOADED', entityType: 'backup', entityId: name, newValues: { sizeBytes: manifest.sizeBytes } });
    return publicView(manifest);
  });
}

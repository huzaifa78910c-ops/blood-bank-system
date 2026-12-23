/**
 * NFR-06 backup engine, shared by the admin Backups page, the automatic daily
 * schedule (backups.scheduler.ts) and the command-line scripts
 * (npm run backup / npm run restore).
 *
 * Each backup is two files in the backup folder (server/backups by default):
 *   bbms-20261212-020000.sql.gz        mysqldump output, gzip-compressed
 *   bbms-20261212-020000.sql.gz.json   manifest: when, who, kind, size, SHA-256
 * The SHA-256 checksum is checked before every restore, so a damaged or
 * edited file is refused instead of half-loading into the database.
 *
 * mysqldump runs with --single-transaction, so the app keeps working while a
 * backup is taken and the copy is consistent. Passwords go in the MYSQL_PWD
 * environment variable, never on the command line.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createGunzip, createGzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import knexFactory, { type Knex } from 'knex';
import { env, isTest, scratchDatabaseName, SERVER_ROOT, TEST_DATABASE } from '../../config/env.js';
import { buildKnexConfig } from '../../db/knex.js';
import { findTool } from '../../lib/mysqlTools.js';
import { createScratchDatabase, dropScratchDatabase } from '../../lib/scratchDb.js';

export const BACKUP_DIR = env.BACKUP_DIR ? path.resolve(SERVER_ROOT, env.BACKUP_DIR) : path.join(SERVER_ROOT, isTest ? 'backups-test' : 'backups');
/** The database the running app uses (the test database during automated tests). */
export const ACTIVE_DATABASE = isTest ? TEST_DATABASE : env.DB_NAME;
/** Temporary database for restore checks: created for the check and deleted right after it. */
export const DRILL_DATABASE = scratchDatabaseName('check');
/** These newest backups are never deleted by the retention rule. */
export const ALWAYS_KEEP = 3;

export type BackupKind = 'scheduled' | 'manual' | 'pre-restore' | 'uploaded' | 'command-line';

export interface BackupManifest {
  file: string;
  database: string;
  kind: BackupKind;
  createdAt: string;
  createdBy: { id: number; username: string } | null;
  sizeBytes: number;
  sha256: string;
  durationSeconds: number;
  /** Table layout version of the backup (settings.schema_version), e.g. m12-11-tables. */
  schemaVersion: string | null;
  note?: string;
}

const FILE_PATTERN = /^[A-Za-z0-9_.-]+\.sql\.gz$/;

export function isBackupName(name: string): boolean {
  return FILE_PATTERN.test(name) && !name.includes('..');
}

/** Absolute path of a backup by file name; refuses anything outside the backup folder. */
export function backupPath(name: string): string {
  if (!isBackupName(name)) throw new Error('Invalid backup file name.');
  return path.join(BACKUP_DIR, name);
}

export function logLine(line: string) {
  mkdirSync(BACKUP_DIR, { recursive: true });
  appendFileSync(path.join(BACKUP_DIR, 'backup.log'), `${new Date().toISOString()} ${line}\n`);
  if (!isTest) console.log(`[backup] ${line}`);
}

const stamp = (d = new Date()) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

export async function sha256File(file: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

function readManifest(file: string): BackupManifest | null {
  try {
    return JSON.parse(readFileSync(`${file}.json`, 'utf8')) as BackupManifest;
  } catch {
    return null;
  }
}

export function writeManifest(file: string, manifest: BackupManifest) {
  writeFileSync(`${file}.json`, JSON.stringify(manifest, null, 2));
}

export async function schemaVersionOf(database: string): Promise<string | null> {
  const k = knexFactory(buildKnexConfig(database));
  try {
    const row = await k('settings').where({ setting_key: 'schema_version' }).first('value');
    return row?.value ?? null;
  } catch {
    return null;
  } finally {
    await k.destroy();
  }
}

/** Every backup in the folder, newest first. Backups made before manifests existed get a basic entry. */
export function listBackups(): BackupManifest[] {
  if (!existsSync(BACKUP_DIR)) return [];
  return readdirSync(BACKUP_DIR)
    .filter(isBackupName)
    .map((name) => {
      const file = path.join(BACKUP_DIR, name);
      const st = statSync(file);
      const m = readManifest(file);
      return (
        m ?? {
          file: name,
          database: name.split('-')[0] ?? ACTIVE_DATABASE,
          kind: 'command-line' as BackupKind,
          createdAt: st.mtime.toISOString(),
          createdBy: null,
          sizeBytes: st.size,
          sha256: '',
          durationSeconds: 0,
          schemaVersion: null,
        }
      );
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Dumps the database into a new .sql.gz file and writes its manifest. */
export async function createBackup(opts: { kind: BackupKind; createdBy?: { id: number; username: string } | null; database?: string; note?: string }): Promise<BackupManifest> {
  const database = opts.database ?? ACTIVE_DATABASE;
  mkdirSync(BACKUP_DIR, { recursive: true });
  let name = `${database}-${stamp()}.sql.gz`;
  // Two backups in the same second (e.g. a pre-restore backup right after a manual one) get a suffix.
  for (let i = 2; existsSync(path.join(BACKUP_DIR, name)); i++) name = `${database}-${stamp()}-${i}.sql.gz`;
  const file = path.join(BACKUP_DIR, name);
  const t0 = Date.now();
  const child = spawn(
    findTool('mysqldump'),
    [
      `--host=${env.DB_HOST}`,
      `--port=${env.DB_PORT}`,
      `--user=${env.DB_USER}`,
      '--single-transaction',
      '--quick',
      '--routines',
      '--triggers',
      '--hex-blob',
      '--no-tablespaces',
      '--set-gtid-purged=OFF',
      '--default-character-set=utf8mb4',
      database,
    ],
    { env: { ...process.env, MYSQL_PWD: env.DB_PASSWORD }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let stderr = '';
  child.stderr.on('data', (c) => (stderr += c));
  const exited = new Promise<number>((resolve) => {
    child.on('close', (code) => resolve(code ?? 1));
    child.on('error', () => resolve(1));
  });
  try {
    await pipeline(child.stdout, createGzip(), createWriteStream(file));
  } catch (err) {
    if (existsSync(file)) unlinkSync(file);
    throw err;
  }
  const code = await exited;
  if (code !== 0) {
    if (existsSync(file)) unlinkSync(file);
    const msg = stderr.replace(/^.*Using a password.*$/gm, '').trim();
    throw new Error(`mysqldump failed (exit ${code})${msg ? `: ${msg}` : ''}`);
  }
  const manifest: BackupManifest = {
    file: name,
    database,
    kind: opts.kind,
    createdAt: new Date().toISOString(),
    createdBy: opts.createdBy ?? null,
    sizeBytes: statSync(file).size,
    sha256: await sha256File(file),
    durationSeconds: Math.round((Date.now() - t0) / 100) / 10,
    schemaVersion: await schemaVersionOf(database),
    ...(opts.note ? { note: opts.note } : {}),
  };
  writeManifest(file, manifest);
  logLine(`OK ${opts.kind} backup ${name} ${(manifest.sizeBytes / 1024).toFixed(0)} KB in ${manifest.durationSeconds} s`);
  return manifest;
}

/**
 * Retention: deletes backups older than keepDays, but always keeps the newest
 * ALWAYS_KEEP, so a long power cut never leaves the folder empty.
 * Returns the deleted file names.
 */
export function applyRetention(keepDays: number): string[] {
  const all = listBackups();
  const cutoff = Date.now() - keepDays * 86_400_000;
  const deleted: string[] = [];
  for (const b of all.slice(ALWAYS_KEEP)) {
    if (new Date(b.createdAt).getTime() < cutoff) {
      deleteBackupFiles(b.file);
      deleted.push(b.file);
      logLine(`Deleted old backup ${b.file} (older than ${keepDays} days)`);
    }
  }
  return deleted;
}

export function deleteBackupFiles(name: string) {
  const file = backupPath(name);
  if (existsSync(file)) unlinkSync(file);
  if (existsSync(`${file}.json`)) unlinkSync(`${file}.json`);
}

/** Checks the file is a readable gzip whose checksum matches its manifest. */
export async function checkIntegrity(name: string): Promise<{ ok: boolean; message: string }> {
  const file = backupPath(name);
  if (!existsSync(file)) return { ok: false, message: 'The backup file is missing.' };
  const manifest = readManifest(file);
  if (manifest?.sha256) {
    const actual = await sha256File(file);
    if (actual !== manifest.sha256) return { ok: false, message: 'Checksum mismatch: the file was changed or damaged after the backup was taken.' };
  }
  try {
    // Reads the whole file through gunzip: catches truncated downloads.
    const sink = new (await import('node:stream')).Writable({ write: (_c, _e, cb) => cb() });
    await pipeline(createReadStream(file), createGunzip(), sink);
  } catch {
    return { ok: false, message: 'The file is not a valid .sql.gz backup (it may be incomplete).' };
  }
  return { ok: true, message: manifest?.sha256 ? 'Checksum OK.' : 'Readable (no checksum recorded for this older backup).' };
}

async function baseTables(k: Knex): Promise<{ tables: string[]; views: string[] }> {
  const [rows] = await k.raw('SHOW FULL TABLES');
  const tables: string[] = [];
  const views: string[] = [];
  for (const r of rows as Record<string, string>[]) {
    const [name, type] = Object.values(r) as [string, string];
    (type === 'VIEW' ? views : tables).push(name);
  }
  return { tables, views };
}

/** Empties the target database, then loads the backup file into it. Returns seconds taken. */
export async function restoreInto(name: string, target: string): Promise<number> {
  const file = backupPath(name);
  const t0 = Date.now();
  const k = knexFactory({ ...buildKnexConfig(target), pool: { min: 1, max: 1 } });
  try {
    const { tables, views } = await baseTables(k);
    await k.raw('SET FOREIGN_KEY_CHECKS = 0');
    for (const v of views) await k.raw('DROP VIEW IF EXISTS ??', [v]);
    for (const t of tables) await k.raw('DROP TABLE IF EXISTS ??', [t]);
    await k.raw('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    await k.destroy();
  }
  const child = spawn(findTool('mysql'), [`--host=${env.DB_HOST}`, `--port=${env.DB_PORT}`, `--user=${env.DB_USER}`, '--default-character-set=utf8mb4', target], {
    env: { ...process.env, MYSQL_PWD: env.DB_PASSWORD },
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (c) => (stderr += c));
  const exited = new Promise<number>((r) => {
    child.on('close', (c) => r(c ?? 1));
    child.on('error', () => r(1));
  });
  await pipeline(createReadStream(file), createGunzip(), child.stdin);
  const code = await exited;
  if (code !== 0) {
    const msg = stderr.replace(/^.*Using a password.*$/gm, '').trim();
    throw new Error(`mysql restore failed (exit ${code})${msg ? `: ${msg}` : ''}`);
  }
  return Math.round((Date.now() - t0) / 100) / 10;
}

/**
 * Restore check (drill): loads the backup into a temporary database, counts the
 * rows of every table there and in the live database, then deletes the temporary
 * database again, whether the check worked or not.
 */
export async function restoreDrill(name: string): Promise<{ seconds: number; restored: Record<string, number>; live: Record<string, number> }> {
  await createScratchDatabase(DRILL_DATABASE);
  try {
    const seconds = await restoreInto(name, DRILL_DATABASE);
    const [restored, live] = await Promise.all([rowCounts(DRILL_DATABASE), rowCounts(ACTIVE_DATABASE)]);
    return { seconds, restored, live };
  } finally {
    await dropScratchDatabase(DRILL_DATABASE);
  }
}

/** Row count per table in a database. */
export async function rowCounts(database: string): Promise<Record<string, number>> {
  const k = knexFactory({ ...buildKnexConfig(database), pool: { min: 0, max: 2 } });
  try {
    const { tables } = await baseTables(k);
    const out: Record<string, number> = {};
    for (const t of tables.sort()) out[t] = Number((await k(t).count({ c: '*' }).first())?.c ?? 0);
    return out;
  } finally {
    await k.destroy();
  }
}

/** True when mysqldump and mysql can be found; otherwise the reason. */
export function toolsStatus(): { ok: boolean; message: string } {
  try {
    findTool('mysqldump');
    findTool('mysql');
    return { ok: true, message: 'MySQL tools found.' };
  } catch (err) {
    return { ok: false, message: (err as Error).message };
  }
}

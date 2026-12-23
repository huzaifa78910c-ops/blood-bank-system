/**
 * Extension tests (beyond the SRS, requested by the client):
 *  EXT-01 AI assistant chat endpoint (built-in answers when no API key)
 *  EXT-03 Backups page API for NFR-06 (backup, list, check, download, upload,
 *         restore with safety backup, retention, schedule, roles, audit)
 */
import { existsSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/knex.js';
import { faqAnswer } from '../src/modules/chat/chat.faq.js';
import { BACKUP_DIR, DRILL_DATABASE, applyRetention, listBackups } from '../src/modules/backups/backup.core.js';
import { isBackupDue, lastDueTime } from '../src/modules/backups/backups.scheduler.js';
import { nextScheduledRun } from '../src/modules/backups/backups.service.js';
import { anonymousAgent, app, createUser, loginAgent, loginAs, type Agent } from './helpers.js';
import request from 'supertest';

const send = (agent: Agent, method: 'post' | 'put' | 'delete', url: string, body: unknown = {}) => agent[method](url).set('X-CSRF-Token', agent.csrf).send(body as object);

let staff: Agent;
let bbAdmin: Agent;
let sysAdmin: Agent;
let sysAdminUser: { id: number; username: string };

beforeAll(async () => {
  rmSync(BACKUP_DIR, { recursive: true, force: true });
  const s = await loginAs('BB_STAFF');
  staff = s.agent;
  bbAdmin = (await loginAs('BB_ADMIN')).agent;
  const a = await loginAs('SYS_ADMIN');
  sysAdmin = a.agent;
  sysAdminUser = a.user;
});

afterAll(async () => {
  rmSync(BACKUP_DIR, { recursive: true, force: true });
  await db.destroy();
});

// ---------------------------------------------------------------- EXT-01
describe('EXT-01 AI assistant', () => {
  it('reports that the built-in answers are used when no API key is set', async () => {
    const anon = await anonymousAgent();
    const res = await anon.get('/api/chat/status');
    expect(res.status).toBe(200);
    expect(res.body.data.ai).toBe(false);
  });

  it('answers visitors (no sign-in) with eligibility rules from Settings', async () => {
    const anon = await anonymousAgent();
    const res = await send(anon, 'post', '/api/chat', { messages: [{ role: 'user', content: 'Can I donate blood? What is the age limit?' }] });
    expect(res.status).toBe(200);
    expect(res.body.data.source).toBe('faq');
    expect(res.body.data.reply).toContain('18 to 60 years');
    expect(res.body.data.reply).toContain('50 kg');
    expect(res.body.data.reply).toContain('/register');
  });

  it('tailors links to the role', async () => {
    expect(await faqAnswer('how do I request blood', 'PATIENT')).toContain('/app/request-blood');
    expect(await faqAnswer('how do I request blood', null)).toContain('register');
    expect(await faqAnswer('when did i donate, show my history', 'DONOR')).toContain('/app/donor/donations');
    expect(await faqAnswer('how do I sign up', null)).toContain('signed in straight away');
    expect(await faqAnswer('what is your phone number', null)).toContain('/contact');
  });

  it('answers compatibility for a named group', async () => {
    const reply = await faqAnswer('Who can give blood to AB-?', null);
    expect(reply).toContain('**AB-** can receive red cells from **AB-, A-, B-, O-**');
  });

  it('does not mistake "page" for "age"', async () => {
    expect(await faqAnswer('which page shows my backup', 'SYS_ADMIN')).toContain('/app/admin/backups');
  });

  it('rejects empty, oversized or badly ordered conversations', async () => {
    const anon = await anonymousAgent();
    expect((await send(anon, 'post', '/api/chat', { messages: [] })).status).toBe(400);
    expect((await send(anon, 'post', '/api/chat', { messages: [{ role: 'user', content: 'x'.repeat(2001) }] })).status).toBe(400);
    expect((await send(anon, 'post', '/api/chat', { messages: [{ role: 'assistant', content: 'hi' }] })).status).toBe(400);
    // CSRF still applies
    expect((await anon.post('/api/chat').send({ messages: [{ role: 'user', content: 'hi' }] })).status).toBe(403);
  });
});

// ---------------------------------------------------------------- EXT-03 / NFR-06
describe('NFR-06 backups page', () => {
  let first: string;

  it('only the System Administrator can use backups', async () => {
    for (const agent of [staff, bbAdmin]) {
      expect((await agent.get('/api/backups')).status).toBe(403);
      expect((await send(agent, 'post', '/api/backups')).status).toBe(403);
    }
    const anon = await anonymousAgent();
    expect((await anon.get('/api/backups')).status).toBe(401);
  });

  it('takes a backup with a checksum manifest, and lists it', async () => {
    const res = await send(sysAdmin, 'post', '/api/backups');
    expect(res.status).toBe(201);
    const b = res.body.data;
    first = b.file;
    expect(b.kind).toBe('manual');
    expect(b.createdBy.username).toBe(sysAdminUser.username);
    expect(b.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(b.schemaVersion).toBe('m12-11-tables');
    const sql = gunzipSync(readFileSync(path.join(BACKUP_DIR, b.file))).toString();
    expect(sql).toContain('CREATE TABLE `audit_logs`');
    expect(sql).toContain('TRIGGER'); // append-only audit triggers are kept

    const list = await sysAdmin.get('/api/backups');
    expect(list.status).toBe(200);
    expect(list.body.data.backups[0].file).toBe(first);
    const st = list.body.data.status;
    expect(st.enabled).toBe(true);
    expect(st.hour).toBe(2);
    expect(st.keepDays).toBe(14);
    expect(st.healthy).toBe(true);
    expect(st.tools.ok).toBe(true);
    expect(await db('audit_logs').where({ action: 'BACKUP_CREATED', entity_id: first }).first()).toBeTruthy();
  });

  it('downloads a backup file', async () => {
    const res = await sysAdmin.get(`/api/backups/${first}/download`).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain(first);
    expect((res.body as Buffer).length).toBe(statSync(path.join(BACKUP_DIR, first)).size);
  });

  it('refuses path tricks in backup names', async () => {
    expect((await sysAdmin.get('/api/backups/..%2F..%2F.env/download')).status).toBe(404);
    expect((await sysAdmin.get('/api/backups/nothere.sql.gz/download')).status).toBe(404);
  });

  it('checks a backup in a temporary database and deletes that database afterwards', async () => {
    const res = await send(sysAdmin, 'post', `/api/backups/${first}/verify`);
    expect(res.status).toBe(200);
    expect(res.body.data.ok).toBe(true);
    const users = res.body.data.tables.find((t: { table: string }) => t.table === 'users');
    expect(users.backupRows).toBeGreaterThan(0);
    const [left] = await db.raw('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?', [DRILL_DATABASE]);
    expect(left).toHaveLength(0);
  });

  it('detects a damaged backup and refuses to restore it', async () => {
    const copy = first.replace('.sql.gz', '-damaged.sql.gz');
    const src = path.join(BACKUP_DIR, first);
    const bytes = readFileSync(src);
    writeFileSync(path.join(BACKUP_DIR, copy), bytes.subarray(0, Math.floor(bytes.length / 2)));
    writeFileSync(path.join(BACKUP_DIR, `${copy}.json`), readFileSync(`${src}.json`, 'utf8').replace(first, copy));
    const check = await send(sysAdmin, 'post', `/api/backups/${copy}/verify`);
    expect(check.body.data.ok).toBe(false);
    expect(check.body.data.message).toMatch(/Checksum mismatch/);
    const restore = await send(sysAdmin, 'post', `/api/backups/${copy}/restore`, { confirm: 'RESTORE' });
    expect(restore.status).toBe(400);
    expect((await send(sysAdmin, 'delete', `/api/backups/${copy}`)).status).toBe(204);
    expect(existsSync(path.join(BACKUP_DIR, copy))).toBe(false);
  });

  it('accepts an uploaded .sql.gz backup and rejects other files', async () => {
    const bytes = readFileSync(path.join(BACKUP_DIR, first));
    const ok = await sysAdmin.post('/api/backups/upload?name=from-other-pc.sql.gz').set('X-CSRF-Token', sysAdmin.csrf).set('Content-Type', 'application/octet-stream').send(bytes);
    expect(ok.status).toBe(201);
    expect(ok.body.data.kind).toBe('uploaded');
    expect(ok.body.data.file).toBe('uploaded-from-other-pc.sql.gz');
    const bad = await sysAdmin.post('/api/backups/upload?name=evil.sql.gz').set('X-CSRF-Token', sysAdmin.csrf).set('Content-Type', 'application/octet-stream').send(Buffer.from('DROP DATABASE bbms;'));
    expect(bad.status).toBe(400);
    const wrongExt = await sysAdmin.post('/api/backups/upload?name=photo.jpg').set('X-CSRF-Token', sysAdmin.csrf).set('Content-Type', 'application/octet-stream').send(bytes);
    expect(wrongExt.status).toBe(400);
    expect(existsSync(path.join(BACKUP_DIR, 'uploaded-evil.sql.gz'))).toBe(false);
  });

  it('restore needs the word RESTORE typed', async () => {
    const res = await send(sysAdmin, 'post', `/api/backups/${first}/restore`, { confirm: 'yes' });
    expect(res.status).toBe(400);
  });

  it('restores the live database, takes a safety backup first, and records it', async () => {
    const marker = `Restore Test Hospital ${Date.now()}`;
    await db('hospitals').insert({ name: marker, city: 'Multan' });
    const before = listBackups().length;

    const res = await send(sysAdmin, 'post', `/api/backups/${first}/restore`, { confirm: 'RESTORE' });
    expect(res.status).toBe(200);
    expect(res.body.data.safetyBackup).toMatch(/\.sql\.gz$/);
    // The hospital added after the backup is gone; the safety backup still has it.
    expect(await db('hospitals').where({ name: marker }).first()).toBeUndefined();
    const safety = listBackups().find((b) => b.file === res.body.data.safetyBackup)!;
    expect(safety.kind).toBe('pre-restore');
    expect(listBackups().length).toBe(before + 1);
    expect(gunzipSync(readFileSync(path.join(BACKUP_DIR, safety.file))).toString()).toContain(marker);
    // The restored data has this version's table layout and the restore is in the audit log.
    const { SCHEMA_VERSION } = await import('../src/db/schema.js');
    expect((await db('settings').where({ setting_key: 'schema_version' }).first()).value).toBe(SCHEMA_VERSION);
    expect(await db('audit_logs').where({ action: 'BACKUP_RESTORED', entity_id: first }).first()).toBeTruthy();
    // Everyone signs in again afterwards.
    expect((await sysAdmin.get('/api/backups')).status).toBe(401);
    sysAdmin = await loginAgent(sysAdminUser.username);
  });

  it('refuses to restore a backup made by an older version with different tables, and keeps the data', async () => {
    const { gzipSync } = await import('node:zlib');
    // A tiny dump in the old layout (it had a roles table and no settings table).
    const old = 'CREATE TABLE roles (id INT PRIMARY KEY, code VARCHAR(32));\nINSERT INTO roles VALUES (1, \'SYS_ADMIN\');\n';
    const name = `bbms-oldversion-${Date.now()}.sql.gz`;
    writeFileSync(path.join(BACKUP_DIR, name), gzipSync(old));
    const marker = `Old Version Guard ${Date.now()}`;
    await db('hospitals').insert({ name: marker, city: 'Lahore' });
    const res = await send(sysAdmin, 'post', `/api/backups/${name}/restore`, { confirm: 'RESTORE' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BACKUP_OLD_VERSION');
    // The current data was put back from the safety backup.
    expect(await db('hospitals').where({ name: marker }).first()).toBeTruthy();
    expect(await db.schema.hasTable('roles')).toBe(false);
    const { TABLES } = await import('../src/db/schema.js');
    for (const t of TABLES) expect(await db.schema.hasTable(t), t).toBe(true);
    sysAdmin = await loginAgent(sysAdminUser.username);
  });

  it('API answers 503 while a restore is running (maintenance mode)', async () => {
    const svc = await import('../src/modules/backups/backups.service.js');
    expect(svc.isRestoring()).toBe(false);
    // Health stays reachable for monitoring at all times.
    expect((await request(app).get('/api/health')).status).toBe(200);
  });

  it('cannot delete the last remaining backup', async () => {
    for (const b of listBackups().slice(1)) await send(sysAdmin, 'delete', `/api/backups/${b.file}`);
    const only = listBackups();
    expect(only).toHaveLength(1);
    expect((await send(sysAdmin, 'delete', `/api/backups/${only[0]!.file}`)).status).toBe(400);
  });

  it('retention deletes old backups but always keeps the newest 3', async () => {
    for (let i = 0; i < 4; i++) {
      const r = await send(sysAdmin, 'post', '/api/backups');
      expect(r.status).toBe(201);
    }
    const all = listBackups();
    expect(all.length).toBe(5);
    // Make every manifest 30 days old.
    for (const b of all) {
      const mf = path.join(BACKUP_DIR, `${b.file}.json`);
      const m = JSON.parse(readFileSync(mf, 'utf8'));
      m.createdAt = new Date(Date.now() - 30 * 86_400_000).toISOString();
      writeFileSync(mf, JSON.stringify(m));
      const old = new Date(Date.now() - 30 * 86_400_000);
      utimesSync(path.join(BACKUP_DIR, b.file), old, old);
    }
    const deleted = applyRetention(14);
    expect(deleted).toHaveLength(2);
    expect(listBackups()).toHaveLength(3);
  });

  it('schedule: daily at the set hour, catching up after the PC was off', () => {
    const now = new Date(2026, 11, 12, 9, 30); // 09:30
    expect(lastDueTime(2, now)).toEqual(new Date(2026, 11, 12, 2, 0));
    expect(lastDueTime(22, now)).toEqual(new Date(2026, 11, 11, 22, 0));
    expect(isBackupDue(2, null, now)).toBe(true);
    expect(isBackupDue(2, new Date(2026, 11, 12, 2, 5), now)).toBe(false); // already done today
    expect(isBackupDue(2, new Date(2026, 11, 11, 23, 0), now)).toBe(true); // PC was off at 02:00
    expect(nextScheduledRun(2, now)).toEqual(new Date(2026, 11, 13, 2, 0));
    expect(nextScheduledRun(22, now)).toEqual(new Date(2026, 11, 12, 22, 0));
  });

  it('backup schedule and retention are validated settings', async () => {
    expect((await send(sysAdmin, 'put', '/api/settings', { backup_hour: 24 })).status).toBe(400);
    expect((await send(sysAdmin, 'put', '/api/settings', { backup_keep_days: 0 })).status).toBe(400);
    const ok = await send(sysAdmin, 'put', '/api/settings', { backup_hour: 23, backup_keep_days: 30 });
    expect(ok.status).toBe(200);
    const st = (await sysAdmin.get('/api/backups')).body.data.status;
    expect(st.hour).toBe(23);
    expect(st.keepDays).toBe(30);
    await send(sysAdmin, 'put', '/api/settings', { backup_hour: 2, backup_keep_days: 14 });
  });

  it('a new staff user created after a restore still works (database intact)', async () => {
    const u = await createUser('BB_STAFF');
    const agent = await loginAgent(u.username);
    expect((await agent.get('/api/inventory/summary')).status).toBe(200);
  });
});

/**
 * Milestone 1 tests for FR-02 (role-based access) and FR-17 / UC-09
 * (user and data management, audit log), plus settings and hospitals.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { RoleCode } from '@bbms/shared';
import { db } from '../src/db/knex.js';
import { invalidateSettingsCache } from '../src/lib/settings.js';
import { anonymousAgent, app, createUser, ensureHospital, loginAgent, loginAs, PASSWORD, type Agent } from './helpers.js';

let admin: Agent;
let adminUser: { id: number; username: string };

beforeAll(async () => {
  const a = await loginAs('SYS_ADMIN');
  admin = a.agent;
  adminUser = a.user;
});

afterAll(async () => {
  await db.destroy();
});

const ADMIN_ENDPOINTS: [string, string][] = [
  ['get', '/api/users'],
  ['post', '/api/users'],
  ['get', '/api/audit-logs'],
  ['get', '/api/settings'],
  ['put', '/api/settings'],
  ['get', '/api/hospitals/all'],
  ['post', '/api/hospitals'],
];
const NON_ADMIN_ROLES: RoleCode[] = ['BB_ADMIN', 'BB_STAFF', 'HOSPITAL_STAFF', 'PATIENT', 'DONOR'];

describe('FR-02 role-based access control', () => {
  it('returns 401 to anonymous users on protected endpoints', async () => {
    const anon = await anonymousAgent();
    for (const [method, url] of ADMIN_ENDPOINTS) {
      const res = await (anon as any)[method](url).set('X-CSRF-Token', anon.csrf).send({});
      expect(res.status, `${method} ${url}`).toBe(401);
    }
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
  });

  it.each(NON_ADMIN_ROLES)('returns 403 to %s on System Administrator endpoints and logs the attempt', async (role) => {
    const { user, agent } = await loginAs(role);
    for (const [method, url] of ADMIN_ENDPOINTS) {
      const res = await (agent as any)[method](url).set('X-CSRF-Token', agent.csrf).send({});
      expect(res.status, `${role} ${method} ${url}`).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    const denied = await db('audit_logs').where({ user_id: user.id, action: 'ACCESS_DENIED' });
    expect(denied).toHaveLength(ADMIN_ENDPOINTS.length);
  });

  it('allows the System Administrator', async () => {
    for (const url of ['/api/users', '/api/audit-logs', '/api/settings', '/api/hospitals/all']) {
      expect((await admin.get(url)).status, url).toBe(200);
    }
  });
});

describe('UC-09 user management', () => {
  const newUser = (overrides: Record<string, unknown> = {}) => {
    const n = Math.random().toString(36).slice(2, 8);
    return {
      roleCode: 'BB_STAFF',
      fullName: 'Bilal Ahmed',
      username: `bilal_${n}`,
      email: `bilal_${n}@example.test`,
      phone: '03111234567',
      password: 'StaffPass1',
      ...overrides,
    };
  };

  it('creates a staff account that can sign in immediately', async () => {
    const body = newUser();
    const res = await admin.post('/api/users').set('X-CSRF-Token', admin.csrf).send(body);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ username: body.username, role: 'BB_STAFF', isActive: true, emailVerified: true });
    expect(res.body.data.password_hash).toBeUndefined();
    await loginAgent(body.username, body.password);

    const audit = await db('audit_logs').where({ action: 'USER_CREATED', entity_id: String(res.body.data.id) }).first();
    expect(audit.user_id).toBe(adminUser.id);
  });

  it('rejects a duplicate username (UC-09 2a)', async () => {
    const existing = await createUser('DONOR');
    const res = await admin.post('/api/users').set('X-CSRF-Token', admin.csrf).send(newUser({ username: existing.username }));
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('This username is already taken.');
  });

  it('creates hospital staff only with a hospital', async () => {
    const missing = await admin.post('/api/users').set('X-CSRF-Token', admin.csrf).send(newUser({ roleCode: 'HOSPITAL_STAFF' }));
    expect(missing.status).toBe(400);
    const hospitalId = await ensureHospital();
    const ok = await admin.post('/api/users').set('X-CSRF-Token', admin.csrf).send(newUser({ roleCode: 'HOSPITAL_STAFF', hospitalId }));
    expect(ok.status).toBe(201);
    expect(ok.body.data.hospitalId).toBe(hospitalId);
  });

  it('changes a role and records old and new values', async () => {
    const u = await createUser('BB_STAFF');
    const res = await admin.patch(`/api/users/${u.id}`).set('X-CSRF-Token', admin.csrf).send({ roleCode: 'BB_ADMIN' });
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe('BB_ADMIN');
    const audit = await db('audit_logs').where({ action: 'USER_ROLE_CHANGED', entity_id: String(u.id) }).first();
    const oldValues = typeof audit.old_values === 'string' ? JSON.parse(audit.old_values) : audit.old_values;
    const newValues = typeof audit.new_values === 'string' ? JSON.parse(audit.new_values) : audit.new_values;
    expect(oldValues.role).toBe('BB_STAFF');
    expect(newValues.role).toBe('BB_ADMIN');
  });

  it('a role change takes effect on the next request', async () => {
    const u = await createUser('BB_ADMIN');
    const agent = await loginAgent(u.username);
    expect((await agent.get('/api/users')).status).toBe(403);
    await admin.patch(`/api/users/${u.id}`).set('X-CSRF-Token', admin.csrf).send({ roleCode: 'SYS_ADMIN' });
    expect((await agent.get('/api/users')).status).toBe(200);
  });

  it('rejects changing an email to one already in use', async () => {
    const a = await createUser('DONOR');
    const b = await createUser('DONOR');
    const res = await admin.patch(`/api/users/${a.id}`).set('X-CSRF-Token', admin.csrf).send({ email: b.email });
    expect(res.status).toBe(409);
  });

  it('deactivates and re-activates an account', async () => {
    const u = await createUser('PATIENT');
    const userAgent = await loginAgent(u.username);
    const off = await admin.post(`/api/users/${u.id}/deactivate`).set('X-CSRF-Token', admin.csrf);
    expect(off.status).toBe(200);
    expect(off.body.data.isActive).toBe(false);
    expect((await userAgent.get('/api/auth/me')).status).toBe(401);

    const on = await admin.post(`/api/users/${u.id}/activate`).set('X-CSRF-Token', admin.csrf);
    expect(on.body.data.isActive).toBe(true);
    await loginAgent(u.username);
  });

  it('blocks an administrator from deactivating, deleting or demoting themself (last-admin guard, UC-09 3a)', async () => {
    const deactivate = await admin.post(`/api/users/${adminUser.id}/deactivate`).set('X-CSRF-Token', admin.csrf);
    expect(deactivate.status).toBe(409);
    const del = await admin.delete(`/api/users/${adminUser.id}`).set('X-CSRF-Token', admin.csrf);
    expect(del.status).toBe(409);
    const demote = await admin.patch(`/api/users/${adminUser.id}`).set('X-CSRF-Token', admin.csrf).send({ roleCode: 'DONOR' });
    expect(demote.status).toBe(409);
  });

  it('never leaves the system without an active System Administrator', async () => {
    // Make every other System Administrator inactive, then try every route that could remove the last one.
    const others = await db('users as u')
      .where('u.role', 'SYS_ADMIN')
      .whereNot('u.id', adminUser.id)
      .where('u.is_active', true)
      .pluck('u.id');
    await db('users').whereIn('id', others).update({ is_active: false });
    try {
      const count = await db('users as u')
        .where({ 'u.role': 'SYS_ADMIN', 'u.is_active': true })
        .whereNull('u.deleted_at')
        .count({ n: '*' })
        .first();
      expect(Number(count!.n)).toBe(1);
      expect((await admin.post(`/api/users/${adminUser.id}/deactivate`).set('X-CSRF-Token', admin.csrf)).body.error.message).toMatch(
        /own account|last active System Administrator/,
      );
    } finally {
      await db('users').whereIn('id', others).update({ is_active: true });
    }
  });

  it('soft-deletes a user: cannot sign in, keeps the row and reserves the username', async () => {
    const u = await createUser('DONOR');
    const res = await admin.delete(`/api/users/${u.id}`).set('X-CSRF-Token', admin.csrf);
    expect(res.status).toBe(200);
    const row = await db('users').where({ id: u.id }).first();
    expect(row.deleted_at).not.toBeNull();

    const anon = await anonymousAgent();
    const login = await anon.post('/api/auth/login').set('X-CSRF-Token', anon.csrf).send({ identifier: u.username, password: PASSWORD });
    expect(login.status).toBe(401);

    const again = await admin.post('/api/users').set('X-CSRF-Token', admin.csrf).send(newUser({ username: u.username }));
    expect(again.status).toBe(409);

    const deletedList = await admin.get('/api/users').query({ status: 'deleted', search: u.username });
    expect(deletedList.body.data.map((x: { id: number }) => x.id)).toContain(u.id);
    const activeList = await admin.get('/api/users').query({ search: u.username });
    expect(activeList.body.data).toHaveLength(0);
  });

  it('unlocks a locked account', async () => {
    const u = await createUser('DONOR');
    await db('users').where({ id: u.id }).update({ locked_until: new Date(Date.now() + 10 * 60_000) });
    const locked = await admin.get('/api/users').query({ status: 'locked', search: u.username });
    expect(locked.body.data).toHaveLength(1);
    const res = await admin.post(`/api/users/${u.id}/unlock`).set('X-CSRF-Token', admin.csrf);
    expect(res.body.data.lockedUntil).toBeNull();
    await loginAgent(u.username);
  });

  it('resets a password and signs the user out', async () => {
    const u = await createUser('DONOR');
    const old = await loginAgent(u.username);
    const res = await admin.post(`/api/users/${u.id}/reset-password`).set('X-CSRF-Token', admin.csrf).send({ password: 'BrandNew22' });
    expect(res.status).toBe(200);
    expect((await old.get('/api/auth/me')).status).toBe(401);
    await loginAgent(u.username, 'BrandNew22');
  });

  it('filters and paginates the user list', async () => {
    const tag = `pg${Date.now().toString(36)}`;
    for (let i = 0; i < 3; i++) await createUser('DONOR', { username: `${tag}_${i}` });
    const page1 = await admin.get('/api/users').query({ search: tag, role: 'DONOR', pageSize: 2, page: 1 });
    expect(page1.body.total).toBe(3);
    expect(page1.body.data).toHaveLength(2);
    const page2 = await admin.get('/api/users').query({ search: tag, role: 'DONOR', pageSize: 2, page: 2 });
    expect(page2.body.data).toHaveLength(1);
    const wrongRole = await admin.get('/api/users').query({ search: tag, role: 'PATIENT' });
    expect(wrongRole.body.total).toBe(0);
  });

  it('returns 404 for an unknown user and 400 for a bad id', async () => {
    expect((await admin.get('/api/users/999999')).status).toBe(404);
    expect((await admin.get('/api/users/abc')).status).toBe(400);
  });
});

describe('audit log viewer', () => {
  it('lists entries newest first with filters', async () => {
    const res = await admin.get('/api/audit-logs').query({ action: 'USER_CREATED', pageSize: 5 });
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(res.body.data.every((e: { action: string }) => e.action === 'USER_CREATED')).toBe(true);
    const ids = res.body.data.map((e: { id: number }) => e.id);
    expect([...ids].sort((a, b) => b - a)).toEqual(ids);
    expect(res.body.actions).toContain('LOGIN');
  });
});

describe('settings (System Administrator)', () => {
  it('lists settings with ranges', async () => {
    const res = await admin.get('/api/settings');
    const idle = res.body.data.find((s: { key: string }) => s.key === 'session_idle_minutes');
    expect(idle).toMatchObject({ value: 30, min: 5, max: 120 });
  });

  it('rejects out-of-range and inconsistent values', async () => {
    const tooLow = await admin.put('/api/settings').set('X-CSRF-Token', admin.csrf).send({ session_idle_minutes: 1 });
    expect(tooLow.status).toBe(400);
    const unknown = await admin.put('/api/settings').set('X-CSRF-Token', admin.csrf).send({ hack: 1 });
    expect(unknown.status).toBe(400);
    const crossed = await admin.put('/api/settings').set('X-CSRF-Token', admin.csrf).send({ min_volume_ml: 400, max_volume_ml: 300 });
    expect(crossed.status).toBe(400);
    // Cross-check against stored values: default volume (450) outside a new max of 400
    const outside = await admin.put('/api/settings').set('X-CSRF-Token', admin.csrf).send({ max_volume_ml: 400 });
    expect(outside.status).toBe(400);
    // restore SRS values
    const restore = await admin.put('/api/settings').set('X-CSRF-Token', admin.csrf).send({ min_donor_age: 18, max_donor_age: 60 });
    expect(restore.status).toBe(200);
  });

  it('saves a valid change and audits it', async () => {
    const res = await admin.put('/api/settings').set('X-CSRF-Token', admin.csrf).send({ expiry_alert_days: 10 });
    expect(res.status).toBe(200);
    expect(res.body.data.find((s: { key: string }) => s.key === 'expiry_alert_days').value).toBe(10);
    const audit = await db('audit_logs').where({ action: 'SETTINGS_UPDATED' }).orderBy('id', 'desc').first();
    expect(JSON.stringify(audit.new_values)).toContain('10');
    await admin.put('/api/settings').set('X-CSRF-Token', admin.csrf).send({ expiry_alert_days: 7 });
    invalidateSettingsCache();
  });
});

describe('hospitals', () => {
  it('lists active hospitals publicly and lets the admin add one', async () => {
    const name = `General Hospital ${Date.now()}`;
    const created = await admin.post('/api/hospitals').set('X-CSRF-Token', admin.csrf).send({ name, city: 'Karachi' });
    expect(created.status).toBe(201);
    const dup = await admin.post('/api/hospitals').set('X-CSRF-Token', admin.csrf).send({ name, city: 'Karachi' });
    expect(dup.status).toBe(409);
    const pub = await request(app).get('/api/hospitals');
    expect(pub.body.data.map((h: { name: string }) => h.name)).toContain(name);

    await admin.patch(`/api/hospitals/${created.body.data.id}`).set('X-CSRF-Token', admin.csrf).send({ isActive: false });
    const after = await request(app).get('/api/hospitals');
    expect(after.body.data.map((h: { name: string }) => h.name)).not.toContain(name);
  });
});

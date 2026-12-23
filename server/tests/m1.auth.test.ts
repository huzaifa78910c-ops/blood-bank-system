/**
 * Milestone 1 tests for FR-01 (authentication) and UC-01 (registration):
 * sign-up signs the user in (no email verification), login by username or email, 5-attempt lockout for
 * 15 minutes, 30-minute idle expiry, CSRF, logout, deactivated users.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/db/knex.js';
import { MemorySessionStore } from '../src/middleware/session.js';
import { testOutbox } from '../src/lib/mailer.js';
import { invalidateSettingsCache } from '../src/lib/settings.js';
import { anonymousAgent, createUser, ensureHospital, loginAgent, PASSWORD } from './helpers.js';

afterAll(async () => {
  await db.destroy();
});

beforeEach(() => {
  testOutbox.length = 0;
});

function validRegistration(overrides: Record<string, unknown> = {}) {
  const n = Math.random().toString(36).slice(2, 8);
  return {
    roleCode: 'DONOR',
    fullName: 'Ayesha Khan',
    username: `ayesha_${n}`,
    email: `ayesha_${n}@example.test`,
    phone: '03001234567',
    password: 'Secure123',
    ...overrides,
  };
}

describe('UC-01 registration (signed in straight away)', () => {
  it('registers a donor and signs them in at once, with no verification email', async () => {
    const agent = await anonymousAgent();
    const body = validRegistration();
    const reg = await agent.post('/api/auth/register').set('X-CSRF-Token', agent.csrf).send(body);
    expect(reg.status).toBe(201);
    expect(reg.body.user).toMatchObject({ username: body.username, role: 'DONOR', roleLabel: 'Blood Donor' });
    expect(reg.body.csrfToken).toBeTruthy();
    expect(testOutbox).toHaveLength(0);

    // Password is stored as a bcrypt hash only
    const row = await db('users').where({ username: body.username }).first();
    expect(row.password_hash).toMatch(/^\$2[aby]\$12\$/);

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(body.email);

    // The new session works for state-changing requests with the new token
    const out = await agent.post('/api/auth/logout').set('X-CSRF-Token', reg.body.csrfToken);
    expect(out.status).toBe(200);

    const fresh = await anonymousAgent();
    const login = await fresh.post('/api/auth/login').set('X-CSRF-Token', fresh.csrf).send({ identifier: body.email, password: body.password });
    expect(login.status).toBe(200);
  });

  it('records the registration and first sign-in in the audit log', async () => {
    const agent = await anonymousAgent();
    const body = validRegistration();
    const reg = await agent.post('/api/auth/register').set('X-CSRF-Token', agent.csrf).send(body);
    const actions = await db('audit_logs').where({ user_id: reg.body.user.id }).pluck('action');
    expect(actions).toEqual(expect.arrayContaining(['USER_REGISTERED', 'LOGIN']));
  });

  it('no longer offers the verification endpoints', async () => {
    const agent = await anonymousAgent();
    const res = await agent.post('/api/auth/resend-verification').set('X-CSRF-Token', agent.csrf).send({ email: 'nobody@example.test' });
    expect(res.status).toBe(404);
  });

  it('shows an alert when the email is already registered (UC-01 3b)', async () => {
    const existing = await createUser('PATIENT');
    const agent = await anonymousAgent();
    const res = await agent
      .post('/api/auth/register')
      .set('X-CSRF-Token', agent.csrf)
      .send(validRegistration({ email: existing.email.toUpperCase() }));
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('This email is already registered.');
  });

  it('rejects a duplicate username', async () => {
    const existing = await createUser('PATIENT');
    const agent = await anonymousAgent();
    const res = await agent.post('/api/auth/register').set('X-CSRF-Token', agent.csrf).send(validRegistration({ username: existing.username }));
    expect(res.status).toBe(409);
    expect(res.body.error.details).toContainEqual({ field: 'username', message: 'This username is already taken' });
  });

  it('returns a field error for each missing or invalid field (UC-01 3a)', async () => {
    const agent = await anonymousAgent();
    const res = await agent
      .post('/api/auth/register')
      .set('X-CSRF-Token', agent.csrf)
      .send({ roleCode: 'DONOR', fullName: 'A', username: 'x', email: 'not-an-email', phone: '12', password: 'short' });
    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['fullName', 'username', 'email', 'phone', 'password']));
  });

  it('does not allow self-registration as staff or administrator', async () => {
    const agent = await anonymousAgent();
    for (const roleCode of ['SYS_ADMIN', 'BB_ADMIN', 'BB_STAFF']) {
      const res = await agent.post('/api/auth/register').set('X-CSRF-Token', agent.csrf).send(validRegistration({ roleCode }));
      expect(res.status).toBe(400);
    }
  });

  it('requires a valid hospital for hospital staff', async () => {
    const agent = await anonymousAgent();
    const missing = await agent.post('/api/auth/register').set('X-CSRF-Token', agent.csrf).send(validRegistration({ roleCode: 'HOSPITAL_STAFF' }));
    expect(missing.status).toBe(400);
    expect(missing.body.error.details[0].field).toBe('hospitalId');

    const unknown = await agent
      .post('/api/auth/register')
      .set('X-CSRF-Token', agent.csrf)
      .send(validRegistration({ roleCode: 'HOSPITAL_STAFF', hospitalId: 999999 }));
    expect(unknown.status).toBe(400);

    const hospitalId = await ensureHospital();
    const ok = await agent
      .post('/api/auth/register')
      .set('X-CSRF-Token', agent.csrf)
      .send(validRegistration({ roleCode: 'HOSPITAL_STAFF', hospitalId, designation: 'Ward Nurse' }));
    expect(ok.status).toBe(201);
  });
});

describe('FR-01 login, lockout and sessions', () => {
  it('logs in with username or email', async () => {
    const u = await createUser('BB_STAFF');
    expect((await loginAgent(u.username)).csrf).toBeTruthy();
    expect((await loginAgent(u.email)).csrf).toBeTruthy();
  });

  it('gives the same error for an unknown user and a wrong password', async () => {
    const u = await createUser('DONOR');
    const agent = await anonymousAgent();
    const unknown = await agent.post('/api/auth/login').set('X-CSRF-Token', agent.csrf).send({ identifier: 'ghost_user', password: PASSWORD });
    const wrong = await agent.post('/api/auth/login').set('X-CSRF-Token', agent.csrf).send({ identifier: u.username, password: 'Wrong1234' });
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body.error.message).toBe(wrong.body.error.message);
  });

  it('locks the account for 15 minutes after 5 failed attempts, even for the right password', async () => {
    const u = await createUser('PATIENT');
    const agent = await anonymousAgent();
    const attempt = (password: string) =>
      agent.post('/api/auth/login').set('X-CSRF-Token', agent.csrf).send({ identifier: u.username, password });

    for (let i = 1; i <= 4; i++) {
      const res = await attempt('Wrong1234');
      expect(res.status).toBe(401);
      expect(res.body.error.details.attemptsLeft).toBe(5 - i);
    }
    const fifth = await attempt('Wrong1234');
    expect(fifth.status).toBe(423);
    expect(fifth.body.error.code).toBe('ACCOUNT_LOCKED');

    const row = await db('users').where({ id: u.id }).first();
    const minutes = (new Date(row.locked_until).getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(14);
    // MySQL DATETIME rounds fractional seconds to the nearest second, so allow +1 s.
    expect(minutes).toBeLessThanOrEqual(15 + 1 / 60);

    const correctWhileLocked = await attempt(PASSWORD);
    expect(correctWhileLocked.status).toBe(423);

    // After the lock runs out, the right password works and the counter resets.
    await db('users').where({ id: u.id }).update({ locked_until: new Date(Date.now() - 1000) });
    const after = await attempt(PASSWORD);
    expect(after.status).toBe(200);
    const reset = await db('users').where({ id: u.id }).first();
    expect(reset.failed_login_count).toBe(0);
    expect(reset.locked_until).toBeNull();

    const audit = await db('audit_logs').where({ entity_type: 'user', entity_id: String(u.id), action: 'ACCOUNT_LOCKED' });
    expect(audit).toHaveLength(1);
  });

  it('ends the session after 30 minutes of inactivity', async () => {
    const u = await createUser('DONOR');
    const agent = await loginAgent(u.username);
    expect((await agent.get('/api/auth/me')).status).toBe(200);

    // Pretend the last request was 31 minutes ago.
    MemorySessionStore.editForUser(u.id, (data) => {
      data.lastActivity = Date.now() - 31 * 60_000;
    });
    const res = await agent.get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('SESSION_EXPIRED');
  });

  it('keeps the session alive while the user is active (29 minutes idle)', async () => {
    const u = await createUser('DONOR');
    const agent = await loginAgent(u.username);
    MemorySessionStore.editForUser(u.id, (data) => {
      data.lastActivity = Date.now() - 29 * 60_000;
    });
    expect((await agent.get('/api/auth/me')).status).toBe(200);
  });

  it('uses the idle timeout from settings', async () => {
    await db('settings').where({ setting_key: 'session_idle_minutes' }).update({ value: '10' });
    invalidateSettingsCache();
    try {
      const u = await createUser('DONOR');
      const agent = await loginAgent(u.username);
      MemorySessionStore.editForUser(u.id, (data) => {
        data.lastActivity = Date.now() - 11 * 60_000;
      });
      expect((await agent.get('/api/auth/me')).status).toBe(401);
    } finally {
      await db('settings').where({ setting_key: 'session_idle_minutes' }).update({ value: '30' });
      invalidateSettingsCache();
    }
  });

  it('sets a secure-by-default session cookie', async () => {
    const agent = await anonymousAgent();
    const u = await createUser('DONOR');
    const res = await agent.post('/api/auth/login').set('X-CSRF-Token', agent.csrf).send({ identifier: u.username, password: PASSWORD });
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toContain('bbms.sid=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
  });

  it('rejects state-changing requests without the CSRF token', async () => {
    const u = await createUser('DONOR');
    const agent = await anonymousAgent();
    const res = await agent.post('/api/auth/login').send({ identifier: u.username, password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
    const wrong = await agent.post('/api/auth/login').set('X-CSRF-Token', 'x'.repeat(64)).send({ identifier: u.username, password: PASSWORD });
    expect(wrong.status).toBe(403);
  });

  it('logs out and forgets the session', async () => {
    const u = await createUser('DONOR');
    const agent = await loginAgent(u.username);
    const out = await agent.post('/api/auth/logout').set('X-CSRF-Token', agent.csrf);
    expect(out.status).toBe(200);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('refuses login for a deactivated account and signs out its live session', async () => {
    const u = await createUser('HOSPITAL_STAFF');
    const agent = await loginAgent(u.username);
    await db('users').where({ id: u.id }).update({ is_active: false });
    expect((await agent.get('/api/auth/me')).status).toBe(401);

    const fresh = await anonymousAgent();
    const res = await fresh.post('/api/auth/login').set('X-CSRF-Token', fresh.csrf).send({ identifier: u.username, password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_DISABLED');
  });

  it('never writes passwords to the audit log', async () => {
    const rows = await db('audit_logs').select('old_values', 'new_values');
    const text = JSON.stringify(rows);
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain('Secure123');
    expect(text.toLowerCase()).not.toContain('password_hash');
  });
});

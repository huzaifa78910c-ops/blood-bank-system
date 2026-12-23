/**
 * Website content tests (extension requested by the client):
 * organisation details on Settings, public site info, Contact page messages.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_SITE_INFO } from '@bbms/shared';
import { db } from '../src/db/knex.js';
import { anonymousAgent, loginAs, type Agent } from './helpers.js';

const send = (agent: Agent, method: 'post' | 'put' | 'patch', url: string, body: unknown = {}) =>
  agent[method](url).set('X-CSRF-Token', agent.csrf).send(body as object);

let sysAdmin: Agent;
let bbAdmin: Agent;
let staff: Agent;

beforeAll(async () => {
  await db('settings').where('setting_key', 'like', 'site_%').del();
  sysAdmin = (await loginAs('SYS_ADMIN')).agent;
  bbAdmin = (await loginAs('BB_ADMIN')).agent;
  staff = (await loginAs('BB_STAFF')).agent;
});

afterAll(async () => {
  await db('settings').where('setting_key', 'like', 'site_%').del();
  await db.destroy();
});

const site = {
  orgName: 'Sunrise Blood Centre',
  tagline: 'Safe blood for every patient.',
  phone: '042-111-222-333',
  emergencyPhone: '1122',
  email: 'hello@sunrise.test',
  address: '12 Mall Road, Lahore',
  hours: 'Every day, 8 AM to 8 PM',
};

describe('Website details', () => {
  it('shows defaults and the live donor rules to anyone', async () => {
    const anon = await anonymousAgent();
    const res = await anon.get('/api/site');
    expect(res.status).toBe(200);
    expect(res.body.data.orgName).toBe(DEFAULT_SITE_INFO.site_org_name);
    expect(res.body.data.rules).toMatchObject({ minAge: 18, maxAge: 60, minWeightKg: 50, intervalDays: 90 });
  });

  it('only the System Administrator can change them, and the change is audited', async () => {
    expect((await send(bbAdmin, 'put', '/api/site', site)).status).toBe(403);
    const anon = await anonymousAgent();
    expect((await send(anon, 'put', '/api/site', site)).status).toBe(401);

    const res = await send(sysAdmin, 'put', '/api/site', site);
    expect(res.status).toBe(200);
    expect(res.body.data.orgName).toBe('Sunrise Blood Centre');
    expect((await anon.get('/api/site')).body.data.address).toBe('12 Mall Road, Lahore');
    const audit = await db('audit_logs').where({ action: 'SITE_INFO_UPDATED' }).orderBy('id', 'desc').first();
    expect((typeof audit.new_values === 'string' ? JSON.parse(audit.new_values) : audit.new_values).orgName).toBe('Sunrise Blood Centre');
  });

  it('validates every field', async () => {
    const res = await send(sysAdmin, 'put', '/api/site', { ...site, orgName: '', email: 'not-an-email', tagline: 'x'.repeat(200) });
    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['orgName', 'email', 'tagline']));
  });
});

describe('Contact page messages', () => {
  const message = { name: 'Bilal Hussain', email: 'bilal@example.test', topic: 'Becoming a donor', message: 'How do I join the next donation camp?' };

  it('anyone can send a message; it is stored as New and audited', async () => {
    const anon = await anonymousAgent();
    const res = await send(anon, 'post', '/api/site/contact', message);
    expect(res.status).toBe(201);
    const row = await db('contact_messages').where({ id: res.body.data.id }).first();
    expect(row).toMatchObject({ name: 'Bilal Hussain', status: 'New', phone: null });
    expect(await db('audit_logs').where({ action: 'CONTACT_MESSAGE_RECEIVED', entity_id: row.id }).first()).toBeTruthy();
  });

  it('rejects invalid messages with field errors', async () => {
    const anon = await anonymousAgent();
    const res = await send(anon, 'post', '/api/site/contact', { name: 'B', email: 'x', topic: 'Spam', message: 'short' });
    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['name', 'email', 'topic', 'message']));
  });

  it('needs the CSRF token', async () => {
    const anon = await anonymousAgent();
    expect((await anon.post('/api/site/contact').send(message)).status).toBe(403);
  });

  it('administrators read and close messages; others cannot', async () => {
    const anon = await anonymousAgent();
    const { body } = await send(anon, 'post', '/api/site/contact', { ...message, phone: '03001234567' });
    expect((await staff.get('/api/site/contact')).status).toBe(403);
    expect((await anon.get('/api/site/contact')).status).toBe(401);

    const list = await bbAdmin.get('/api/site/contact?status=New');
    expect(list.status).toBe(200);
    expect(list.body.newCount).toBeGreaterThan(0);
    expect(list.body.data.some((m: { id: number }) => m.id === body.data.id)).toBe(true);

    expect((await send(sysAdmin, 'patch', `/api/site/contact/${body.data.id}`, { status: 'Closed' })).status).toBe(200);
    const closed = await sysAdmin.get('/api/site/contact?status=Closed');
    const m = closed.body.data.find((x: { id: number }) => x.id === body.data.id);
    expect(m.status).toBe('Closed');
    expect(m.handledBy).toBeTruthy();
    expect((await send(sysAdmin, 'patch', '/api/site/contact/999999', { status: 'Read' })).status).toBe(404);
    expect((await send(sysAdmin, 'patch', `/api/site/contact/${body.data.id}`, { status: 'Done' })).status).toBe(400);
  });
});

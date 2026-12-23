/**
 * Milestone 6 API tests: FR-16 donation camp planning (UC-08 step 5).
 * Shortage-based suggestions, create / edit / complete / cancel / delete
 * rules, donations recorded at a camp, validation, roles and audit.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localToday } from '@bbms/shared';
import { db } from '../src/db/knex.js';
import { anonymousAgent, loginAs, type Agent } from './helpers.js';

const TODAY = localToday();
const send = (agent: Agent, method: 'post' | 'put' | 'delete', url: string, body: unknown = {}) => agent[method](url).set('X-CSRF-Token', agent.csrf).send(body as object);
const city = `Campville${Date.now().toString(36).replace(/[0-9]/g, 'q')}`;
let staff: Agent;
let bbAdmin: Agent;
let bbAdminId: number;
let seq = 0;

const camp = (patch: Record<string, unknown> = {}) => ({
  name: 'University Blood Drive',
  campDate: addDays(TODAY, 14),
  location: 'Main Hall, Punjab University',
  city,
  targetGroups: ['O-', 'B+'],
  notes: 'Bring 20 bags',
  ...patch,
});
async function plan(patch: Record<string, unknown> = {}) {
  const res = await send(bbAdmin, 'post', '/api/camps', camp(patch));
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return res.body.data;
}
async function newDonor(bloodGroup: string) {
  const { agent } = await loginAs('DONOR');
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  const res = await send(agent, 'post', '/api/donors/me', {
    fullName: `Camp Donor ${letters[++seq % 26]}`,
    phone: '03001234567',
    gender: 'Female',
    dateOfBirth: '1995-05-05',
    weightKg: 60,
    bloodGroup,
    address: '2 Camp Road',
    city,
  });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return res.body.data;
}

beforeAll(async () => {
  staff = (await loginAs('BB_STAFF')).agent;
  const a = await loginAs('BB_ADMIN');
  bbAdmin = a.agent;
  bbAdminId = a.user.id;
});

afterAll(async () => {
  await db.destroy();
});

describe('FR-16 plan a camp', () => {
  it('records date, location and target groups, and audits it', async () => {
    const c = await plan();
    expect(c).toMatchObject({ name: 'University Blood Drive', campDate: addDays(TODAY, 14), city, status: 'Planned', donationCount: 0 });
    expect(c.targetGroups).toEqual(['B+', 'O-']); // blood group order
    const audit = await db('audit_logs').where({ action: 'CAMP_CREATED', entity_id: String(c.id) }).first();
    expect(audit.user_id).toBe(bbAdminId);
  });

  it('validates every field', async () => {
    const res = await send(bbAdmin, 'post', '/api/camps', { name: 'x', campDate: addDays(TODAY, -1), location: '', city: '', targetGroups: [] });
    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((d: any) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['name', 'campDate', 'location', 'city', 'targetGroups']));
    expect((await send(bbAdmin, 'post', '/api/camps', camp({ campDate: addDays(TODAY, 400) }))).status).toBe(400);
    expect((await send(bbAdmin, 'post', '/api/camps', camp({ targetGroups: ['Z+'] }))).status).toBe(400);
  });

  it('edits a planned camp and keeps old values in the audit log', async () => {
    const c = await plan();
    const res = await send(bbAdmin, 'put', `/api/camps/${c.id}`, camp({ name: 'City Mall Drive', targetGroups: ['A-'] }));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: 'City Mall Drive', targetGroups: ['A-'] });
    const audit = await db('audit_logs').where({ action: 'CAMP_UPDATED', entity_id: String(c.id) }).first();
    const old = typeof audit.old_values === 'string' ? JSON.parse(audit.old_values) : audit.old_values;
    expect(old.name).toBe('University Blood Drive');
  });

  it('lists camps with filters, upcoming planned camps first', async () => {
    await plan({ name: 'Later Drive', campDate: addDays(TODAY, 30) });
    await plan({ name: 'Sooner Drive', campDate: addDays(TODAY, 2) });
    const res = await staff.get('/api/camps').query({ search: city, status: 'Planned', pageSize: 100 });
    expect(res.status).toBe(200);
    const dates = res.body.data.map((c: any) => c.campDate);
    expect(dates).toEqual([...dates].sort());
    const ranged = await staff.get('/api/camps').query({ search: city, from: addDays(TODAY, 20), to: addDays(TODAY, 40) });
    expect(ranged.body.data.map((c: any) => c.name)).toEqual(['Later Drive']);
  });
});

describe('FR-16 camp status and donations', () => {
  it('records a donation at a camp held today and shows the outcome', async () => {
    const c = await plan({ campDate: TODAY, targetGroups: ['AB+'] });
    const donor = await newDonor('AB+');
    const unitCode = `CAMP-${Date.now().toString(36).toUpperCase()}`;
    const res = await send(staff, 'post', '/api/donations', { donorId: donor.id, bloodGroup: 'AB+', donationDate: TODAY, volumeMl: 450, unitCode, screeningResult: 'Passed', campId: c.id });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ campId: c.id, campName: c.name });
    const detail = (await staff.get(`/api/camps/${c.id}`)).body.data;
    expect(detail.outcome).toEqual({ donations: 1, unitsCollected: 1, volumeMl: 450 });
    expect(detail.groups.find((g: any) => g.bloodGroup === 'AB+')).toMatchObject({ target: true, donorsInCity: 1, donations: 1 });
    expect(detail.donations[0].unitCode).toBe(unitCode);

    // cannot cancel a camp with donations, can complete it
    let s = await send(bbAdmin, 'post', `/api/camps/${c.id}/status`, { status: 'Cancelled' });
    expect(s.status).toBe(409);
    s = await send(bbAdmin, 'post', `/api/camps/${c.id}/status`, { status: 'Completed', note: '1 unit collected' });
    expect(s.status).toBe(200);
    expect(s.body.data.status).toBe('Completed');
    expect(s.body.data.notes).toContain('Completed: 1 unit collected');
    // closed camps cannot be edited, re-closed or deleted
    expect((await send(bbAdmin, 'put', `/api/camps/${c.id}`, camp())).status).toBe(409);
    expect((await send(bbAdmin, 'post', `/api/camps/${c.id}/status`, { status: 'Completed' })).status).toBe(409);
    expect((await send(bbAdmin, 'delete', `/api/camps/${c.id}`)).status).toBe(409);
    expect(await db('audit_logs').where({ action: 'CAMP_COMPLETED', entity_id: String(c.id) }).first()).toBeTruthy();
  });

  it('refuses a donation on another day or at a cancelled or unknown camp', async () => {
    const future = await plan({ campDate: addDays(TODAY, 5) });
    const donor = await newDonor('O-');
    const base = { donorId: donor.id, bloodGroup: 'O-', donationDate: TODAY, volumeMl: 450, screeningResult: 'Passed' };
    let res = await send(staff, 'post', '/api/donations', { ...base, unitCode: `CMP-A-${Date.now().toString(36)}`, campId: future.id });
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('campId');
    const today = await plan({ campDate: TODAY });
    expect((await send(bbAdmin, 'post', `/api/camps/${today.id}/status`, { status: 'Cancelled', note: 'Venue closed' })).status).toBe(200);
    res = await send(staff, 'post', '/api/donations', { ...base, unitCode: `CMP-B-${Date.now().toString(36)}`, campId: today.id });
    expect(res.status).toBe(400);
    res = await send(staff, 'post', '/api/donations', { ...base, unitCode: `CMP-C-${Date.now().toString(36)}`, campId: 99999999 });
    expect(res.status).toBe(400);
    // nothing was saved for the refused donations
    expect(Number((await db('donations').where({ donor_id: donor.id }).count({ c: '*' }).first())!.c)).toBe(0);
  });

  it('completes only on or after the camp date; deletes only planned camps without donations', async () => {
    const c = await plan({ campDate: addDays(TODAY, 3) });
    expect((await send(bbAdmin, 'post', `/api/camps/${c.id}/status`, { status: 'Completed' })).status).toBe(409);
    expect((await send(bbAdmin, 'post', `/api/camps/${c.id}/status`, { status: 'Maybe' })).status).toBe(400);
    expect((await send(bbAdmin, 'delete', `/api/camps/${c.id}`)).status).toBe(204);
    expect((await staff.get(`/api/camps/${c.id}`)).status).toBe(404);
    const row = await db('donation_camps').where({ id: c.id }).first();
    expect(row.deleted_at).not.toBeNull();
    expect(await db('audit_logs').where({ action: 'CAMP_DELETED', entity_id: String(c.id) }).first()).toBeTruthy();
  });
});

describe('FR-16 shortage suggestions', () => {
  it('lists groups below minimum, most needed first, with cities of eligible donors', async () => {
    await db('settings').where({ setting_key: 'min_stock_AB-' }).update({ value: '40' });
    await newDonor('AB-');
    const res = await bbAdmin.get('/api/camps/suggestions');
    expect(res.status).toBe(200);
    const groups = res.body.data.groups;
    const abNeg = groups.find((g: any) => g.bloodGroup === 'AB-');
    expect(abNeg.unitsToCollect).toBeGreaterThan(0);
    const needed = groups.map((g: any) => g.unitsToCollect);
    expect(needed).toEqual([...needed].sort((a: number, b: number) => b - a));
    expect(res.body.data.cities.some((c: any) => c.city === city)).toBe(true);
    expect((await bbAdmin.get('/api/camps/suggestions').query({ from: TODAY, to: addDays(TODAY, 1) })).status).toBe(400);
    await db('settings').where({ setting_key: 'min_stock_AB-' }).update({ value: '5' });
  });
});

describe('FR-16 access control', () => {
  it('lets only the Blood Bank Administrator plan and change camps; staff can read', async () => {
    const c = await plan();
    expect((await staff.get(`/api/camps/${c.id}`)).status).toBe(200);
    expect((await send(staff, 'post', '/api/camps', camp())).status).toBe(403);
    expect((await send(staff, 'put', `/api/camps/${c.id}`, camp())).status).toBe(403);
    expect((await send(staff, 'post', `/api/camps/${c.id}/status`, { status: 'Cancelled' })).status).toBe(403);
    expect((await send(staff, 'delete', `/api/camps/${c.id}`)).status).toBe(403);
    expect((await staff.get('/api/camps/suggestions')).status).toBe(403);
    for (const role of ['DONOR', 'PATIENT', 'HOSPITAL_STAFF', 'SYS_ADMIN'] as const) {
      const { agent } = await loginAs(role);
      expect((await agent.get('/api/camps')).status).toBe(403);
      expect((await send(agent, 'post', '/api/camps', camp())).status).toBe(403);
    }
    expect((await (await anonymousAgent()).get('/api/camps')).status).toBe(401);
  });
});

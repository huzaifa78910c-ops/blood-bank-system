/**
 * Milestone 4 API tests: FR-07 request submission, FR-08 tracking,
 * FR-09 approval / rejection / issue (earliest expiry first), FR-10
 * availability with compatible groups. Edge cases: stock shortage, expired
 * units never issued, double issue, partial issue, unauthorized access.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localToday, type BloodGroup } from '@bbms/shared';
import { db } from '../src/db/knex.js';
import { anonymousAgent, createUser, ensureHospital, loginAgent, loginAs, type Agent, unitStatusRows } from './helpers.js';

const TODAY = localToday();
let staff: Agent;
let staffId: number;
let bbAdmin: Agent;
let bbAdminId: number;
let patient: Agent;
let patientId: number;
let hospitalId: number;
let donorId: number;
let seq = 0;

/** Adds Available units directly (as if donated earlier), expiring `days` from today. */
async function addUnits(group: BloodGroup, count: number, days = 20, status = 'Available') {
  const ids: number[] = [];
  for (let i = 0; i < count; i++) {
    const [donationId] = await db('donations').insert({
      donor_id: donorId,
      donation_date: addDays(TODAY, days - 35),
      volume_ml: 450,
      screening_result: 'Passed',
      recorded_by: staffId,
      screened_by: staffId,
    });
    const [id] = await db('blood_units').insert({
      unit_code: `M4-${Date.now().toString(36).toUpperCase()}-${++seq}`,
      donation_id: donationId,
      blood_group: group,
      collection_date: addDays(TODAY, days - 35),
      expiry_date: addDays(TODAY, days),
      volume_ml: 450,
      status,
    });
    ids.push(id!);
  }
  return ids;
}

const send = (agent: Agent, method: 'post' | 'put', url: string, body: unknown = {}) => agent[method](url).set('X-CSRF-Token', agent.csrf).send(body as object);
const newRequest = (patch: Record<string, unknown> = {}) => ({
  patientName: 'Fatima Noor',
  hospitalId,
  bloodGroup: 'O-',
  unitsRequested: 1,
  urgency: 'Normal',
  requiredDate: addDays(TODAY, 2),
  ...patch,
});
async function submit(patch: Record<string, unknown> = {}, agent = patient) {
  const res = await send(agent, 'post', '/api/requests', newRequest(patch));
  expect(res.status).toBe(201);
  return res.body.data;
}
async function availableCount(group: string) {
  const r = await db('blood_units as u').where({ 'u.blood_group': group, 'u.status': 'Available' }).where('u.expiry_date', '>=', TODAY).count({ c: '*' }).first();
  return Number(r!.c);
}

beforeAll(async () => {
  const s = await loginAs('BB_STAFF');
  staff = s.agent;
  staffId = s.user.id;
  const a = await loginAs('BB_ADMIN');
  bbAdmin = a.agent;
  bbAdminId = a.user.id;
  const p = await loginAs('PATIENT');
  patient = p.agent;
  patientId = p.user.id;
  hospitalId = await ensureHospital();
  const donorUser = await createUser('DONOR');
  [donorId] = await db('donors').insert({
    user_id: donorUser.id,
    donor_code: `M4-${Date.now()}`,
    gender: 'Male',
    date_of_birth: '1990-01-01',
    weight_kg: 70,
    blood_group: 'O-',
    phone: '03001234567',
    address: 'x street',
    city: 'Lahore',
  });
});

afterAll(async () => {
  await db.destroy();
});

describe('FR-07 / UC-05 submit a request', () => {
  it('saves a Pending request with a code, timeline and audit entry', async () => {
    const r = await submit({ bloodGroup: 'A+', unitsRequested: 2 });
    expect(r.requestCode).toMatch(/^REQ-\d{6}$/);
    expect(r.status).toBe('Pending');
    expect(r.timeline).toHaveLength(1);
    expect(r.timeline[0].toStatus).toBe('Pending');
    expect(await db('audit_logs').where({ action: 'REQUEST_CREATED', entity_id: String(r.id) }).first()).toBeTruthy();
    // Blood bank staff are told about new requests.
    expect(await db('notifications').where({ user_id: staffId, type: 'NEW_REQUEST' }).where('link', `/app/requests/${r.id}`).first()).toBeTruthy();
  });

  it('highlights invalid fields (UC-05 3b)', async () => {
    const res = await send(patient, 'post', '/api/requests', {
      patientName: '',
      hospitalId: 0,
      bloodGroup: 'Q+',
      unitsRequested: 0,
      urgency: 'Soon',
      requiredDate: addDays(TODAY, -1),
    });
    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((d: { field: string }) => d.field);
    for (const f of ['patientName', 'hospitalId', 'bloodGroup', 'unitsRequested', 'urgency', 'requiredDate']) expect(fields).toContain(f);
    expect((await send(patient, 'post', '/api/requests', newRequest({ unitsRequested: 21 }))).status).toBe(400);
    expect((await send(patient, 'post', '/api/requests', newRequest({ requiredDate: addDays(TODAY, 91) }))).status).toBe(400);
    expect((await send(patient, 'post', '/api/requests', newRequest({ hospitalId: 99999999 }))).status).toBe(400);
  });

  it('flags a shortage and keeps the request Pending when compatible stock is short (UC-05 3a)', async () => {
    const r = await submit({ bloodGroup: 'AB-', unitsRequested: 20 });
    expect(r.status).toBe('Pending');
    expect(r.shortageFlagged).toBe(true);
    expect(r.timeline[0].note).toMatch(/Shortage/);
    expect(await db('notifications').where({ user_id: staffId, type: 'SHORTAGE' }).where('link', `/app/requests/${r.id}`).first()).toBeTruthy();
  });

  it('alerts Blood Bank Administrators about Urgent and Critical requests only', async () => {
    const normal = await submit({ urgency: 'Normal' });
    const critical = await submit({ urgency: 'Critical' });
    expect(await db('notifications').where({ user_id: bbAdminId, type: 'URGENT_REQUEST', link: `/app/requests/${critical.id}` }).first()).toBeTruthy();
    expect(await db('notifications').where({ user_id: bbAdminId, type: 'URGENT_REQUEST', link: `/app/requests/${normal.id}` }).first()).toBeFalsy();
  });

  it('hospital staff always request for their own hospital', async () => {
    const own = await ensureHospital('Own Hospital');
    const hs = await createUser('HOSPITAL_STAFF', { hospitalId: own });
    const agent = await loginAgent(hs.username);
    const r = await submit({ hospitalId }, agent);
    expect(r.hospitalId).toBe(own);
  });
});

describe('FR-08 request tracking', () => {
  it('requesters see their own requests with status and timestamps, not other people’s', async () => {
    const mine = await submit();
    const list = await patient.get('/api/requests/mine');
    expect(list.body.data.map((r: { id: number }) => r.id)).toContain(mine.id);
    expect(list.body.data[0].createdAt).toBeTruthy();

    const other = await loginAs('PATIENT');
    expect((await other.agent.get(`/api/requests/${mine.id}`)).status).toBe(404);
    expect((await other.agent.get('/api/requests/mine')).body.data.map((r: { id: number }) => r.id)).not.toContain(mine.id);
  });
});

describe('FR-09 / UC-06 approve, reject and issue', () => {
  it('rejection needs a reason; a rejected request cannot be approved', async () => {
    const r = await submit();
    expect((await send(staff, 'post', `/api/requests/${r.id}/reject`, { reason: '' })).status).toBe(400);
    const res = await send(staff, 'post', `/api/requests/${r.id}/reject`, { reason: 'Duplicate request' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('Rejected');
    expect(res.body.data.rejectionReason).toBe('Duplicate request');
    expect((await send(staff, 'post', `/api/requests/${r.id}/approve`)).status).toBe(409);
    expect(await db('notifications').where({ user_id: patientId, link: `/app/requests/${r.id}` }).where('title', 'like', '%rejected%').first()).toBeTruthy();
  });

  it('issue requires approval first', async () => {
    await addUnits('O-', 1, 30);
    const r = await submit();
    const res = await send(staff, 'post', `/api/requests/${r.id}/issue`, { units: 1, recipientName: 'Fatima Noor' });
    expect(res.status).toBe(409);
  });

  it('issues compatible units earliest expiry first, never an expired unit, and fulfils the request', async () => {
    const expired = await addUnits('O-', 1, -1); // past expiry, still marked Available
    const soon = await addUnits('O-', 2, 0); // expires today: still usable
    await addUnits('O-', 1, 25);
    const before = await availableCount('O-');
    const r = await submit({ unitsRequested: 2 });
    await send(staff, 'post', `/api/requests/${r.id}/approve`);

    const preview = await staff.get(`/api/requests/${r.id}/issue-preview`);
    expect(preview.body.units.map((u: { id: number }) => u.id).sort()).toEqual([...soon].sort());

    const res = await send(staff, 'post', `/api/requests/${r.id}/issue`, { units: 2, recipientName: 'Fatima Noor' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('Fulfilled');
    expect(res.body.data.unitsIssued).toBe(2);
    const issuedIds = res.body.data.issues[0].units.map((u: { id: number }) => u.id);
    expect(issuedIds.sort()).toEqual([...soon].sort());
    expect(issuedIds).not.toContain(expired[0]);
    expect((await db('blood_units').where({ id: expired[0] }).first()).status).toBe('Expired');
    expect(await availableCount('O-')).toBe(before - 2);
    expect(res.body.data.issues[0].recipientName).toBe('Fatima Noor');
    expect(res.body.data.timeline.map((t: { toStatus: string }) => t.toStatus)).toEqual(['Pending', 'Approved', 'Fulfilled']);
    expect(await unitStatusRows(soon, 'Issued').count({ c: '*' }).first()).toEqual({ c: 2 });
    expect(await db('audit_logs').where({ action: 'BLOOD_ISSUED', entity_id: String(r.id) }).first()).toBeTruthy();
    // The requester is told and can see the issue.
    const mine = await patient.get(`/api/requests/${r.id}`);
    expect(mine.body.data.status).toBe('Fulfilled');
    expect(await db('notifications').where({ user_id: patientId, link: `/app/requests/${r.id}` }).where('title', 'like', '%fulfilled%').first()).toBeTruthy();
    // Nothing more can be issued or rejected.
    expect((await send(staff, 'post', `/api/requests/${r.id}/issue`, { units: 1, recipientName: 'Fatima Noor' })).status).toBe(409);
    expect((await send(staff, 'post', `/api/requests/${r.id}/reject`, { reason: 'Too late now' })).status).toBe(409);
  });

  it('uses compatible groups: an AB+ patient can receive any group', async () => {
    await addUnits('B-', 1, 1);
    const r = await submit({ bloodGroup: 'AB+' });
    await send(bbAdmin, 'post', `/api/requests/${r.id}/approve`);
    const res = await send(bbAdmin, 'post', `/api/requests/${r.id}/issue`, { units: 1, recipientName: 'Fatima Noor' });
    expect(res.status).toBe(200);
    // A- patient can never receive B- or A+.
    const a = await submit({ bloodGroup: 'A-' });
    const preview = await staff.get(`/api/requests/${a.id}/issue-preview`);
    for (const u of preview.body.units) expect(['A-', 'O-']).toContain(u.bloodGroup);
  });

  it('insufficient stock: refuses to over-issue; a partial issue keeps the request Approved (gap 4)', async () => {
    // B+ recipient takes B+, B-, O+, O-. Use a large request so stock is short.
    const r = await submit({ bloodGroup: 'B+', unitsRequested: 20 });
    await send(staff, 'post', `/api/requests/${r.id}/approve`);
    const preview = await staff.get(`/api/requests/${r.id}/issue-preview`);
    const have = preview.body.totalCompatible as number;
    expect(have).toBeLessThan(20);
    const tooMany = await send(staff, 'post', `/api/requests/${r.id}/issue`, { units: have + 1, recipientName: 'Fatima Noor' });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error.code).toBe('INSUFFICIENT_STOCK');
    await addUnits('B+', 1, 10);
    const part = await send(staff, 'post', `/api/requests/${r.id}/issue`, { units: 1, recipientName: 'Fatima Noor' });
    expect(part.status).toBe(200);
    expect(part.body.data.status).toBe('Approved');
    expect(part.body.data.unitsIssued).toBe(1);
    expect((await send(staff, 'post', `/api/requests/${r.id}/issue`, { units: 20, recipientName: 'Fatima Noor' })).status).toBe(400);
    expect((await send(staff, 'post', `/api/requests/${r.id}/reject`, { reason: 'Changed mind' })).status).toBe(409);
  });

  it('two staff issuing at the same time never issue the same unit (no negative stock)', async () => {
    // A- recipient: A- and O- units. Make exactly one fresh A- unit the only extra stock.
    const r1 = await submit({ bloodGroup: 'A-' });
    const r2 = await submit({ bloodGroup: 'A-' });
    await send(staff, 'post', `/api/requests/${r1.id}/approve`);
    await send(staff, 'post', `/api/requests/${r2.id}/approve`);
    // Use up any existing compatible stock so exactly one unit remains.
    const existing = await db('blood_units as u')
      .whereIn('u.blood_group', ['A-', 'O-'])
      .where({ 'u.status': 'Available' })
      .pluck('u.id');
    if (existing.length) await db('blood_units').whereIn('id', existing).update({ status: 'Discarded', discard_reason: 'test cleanup' });
    const [only] = await addUnits('A-', 1, 5);
    const [a, b] = await Promise.all([
      send(staff, 'post', `/api/requests/${r1.id}/issue`, { units: 1, recipientName: 'Patient One' }),
      send(bbAdmin, 'post', `/api/requests/${r2.id}/issue`, { units: 1, recipientName: 'Patient Two' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    // The unit belongs to exactly one of the two requests.
    expect([r1.id, r2.id]).toContain((await db('blood_units').where({ id: only }).first()).request_id);
    expect(await db('blood_units').whereIn('request_id', [r1.id, r2.id]).count({ c: '*' }).first()).toEqual({ c: 1 });
    expect(await availableCount('A-')).toBe(0);
  });

  it('staff queue lists Pending first, most urgent first', async () => {
    await submit({ urgency: 'Normal' });
    await submit({ urgency: 'Critical' });
    const res = await staff.get('/api/requests?status=Pending&pageSize=100');
    const urgencies = res.body.data.map((r: { urgency: string }) => r.urgency);
    const rank = { Critical: 0, Urgent: 1, Normal: 2 } as Record<string, number>;
    expect(urgencies.map((u: string) => rank[u])).toEqual([...urgencies.map((u: string) => rank[u])].sort());
  });
});

describe('FR-10 / UC-07 search availability', () => {
  it('returns compatible groups with units and nearest expiry, exact group first, within 3 seconds', async () => {
    await addUnits('O+', 2, 9);
    const anyone = await loginAs('DONOR');
    const started = Date.now();
    const res = await anyone.agent.get('/api/availability?bloodGroup=A%2B&units=1');
    expect(Date.now() - started).toBeLessThan(3000);
    expect(res.status).toBe(200);
    expect(res.body.groups.map((g: { bloodGroup: string }) => g.bloodGroup).sort()).toEqual(['A+', 'A-', 'O+', 'O-'].sort());
    expect(res.body.groups[0].bloodGroup).toBe('A+');
    const oPlus = res.body.groups.find((g: { bloodGroup: string }) => g.bloodGroup === 'O+');
    expect(oPlus.availableUnits).toBeGreaterThanOrEqual(2);
    expect(oPlus.nearestExpiry).toBeTruthy();
    expect(res.body.sufficient).toBe(true);
    const lots = await anyone.agent.get('/api/availability?bloodGroup=A%2B&units=100');
    expect(lots.body.sufficient).toBe(false);
    expect((await anyone.agent.get('/api/availability?bloodGroup=Z')).status).toBe(400);
  });
});

describe('Access control for requests', () => {
  it('only patients and hospital staff submit; only blood bank staff approve, reject and issue', async () => {
    const r = await submit();
    for (const role of ['DONOR', 'SYS_ADMIN', 'BB_STAFF'] as const) {
      const { agent } = await loginAs(role);
      expect((await send(agent, 'post', '/api/requests', newRequest())).status).toBe(403);
    }
    for (const role of ['DONOR', 'PATIENT', 'HOSPITAL_STAFF', 'SYS_ADMIN'] as const) {
      const { agent } = await loginAs(role);
      expect((await agent.get('/api/requests')).status).toBe(403);
      expect((await send(agent, 'post', `/api/requests/${r.id}/approve`)).status).toBe(403);
      expect((await send(agent, 'post', `/api/requests/${r.id}/issue`, { units: 1, recipientName: 'X Y' })).status).toBe(403);
    }
    const anon = await anonymousAgent();
    expect((await anon.get('/api/availability?bloodGroup=A%2B')).status).toBe(401);
    expect((await anon.get(`/api/requests/${r.id}`)).status).toBe(401);
  });

  it('notifications belong to their owner', async () => {
    const mine = await patient.get('/api/notifications');
    expect(mine.status).toBe(200);
    const someone = await db('notifications').whereNot({ user_id: patientId }).first();
    await send(patient, 'post', `/api/notifications/${someone.id}/read`);
    expect((await db('notifications').where({ id: someone.id }).first()).read_at).toBeNull();
    await send(patient, 'post', '/api/notifications/read-all');
    expect((await patient.get('/api/notifications')).body.unread).toBe(0);
  });
});

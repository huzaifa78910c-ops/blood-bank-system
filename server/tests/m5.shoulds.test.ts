/**
 * Milestone 5 API tests (Should Have):
 *   FR-11 / UC-07 donor alerts by email and SMS, delivery failure and retry
 *            (5a), accept / decline by link and by signed-in donor.
 *   FR-13 donor donation history and next eligible date.
 *   FR-14 date filters on blood units and requests.
 *   FR-15 / UC-08 five reports, empty range (3a), PDF export.
 * Plus role checks on every new endpoint. Runs against the real test DB.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localToday } from '@bbms/shared';
import { db } from '../src/db/knex.js';
import { testMailControl, testOutbox } from '../src/lib/mailer.js';
import { testSmsControl, testSmsOutbox } from '../src/lib/sms.js';
import { anonymousAgent, ensureHospital, loginAs, type Agent } from './helpers.js';

const TODAY = localToday();
const yearsAgo = (n: number) => {
  const [y, m, d] = TODAY.split('-').map(Number);
  return new Date(Date.UTC(y! - n, m! - 1, d!)).toISOString().slice(0, 10);
};
const send = (agent: Agent, method: 'post' | 'put', url: string, body: unknown = {}) => agent[method](url).set('X-CSRF-Token', agent.csrf).send(body as object);
const city = `Testabad${Date.now().toString(36)}`;

let staff: Agent;
let bbAdmin: Agent;
let bbAdminId: number;
let patient: Agent;
let sysAdmin: Agent;
let hospitalId: number;
let seq = 0;

async function newDonor(bloodGroup: string, patch: Record<string, unknown> = {}) {
  const { agent, user } = await loginAs('DONOR');
  const res = await send(agent, 'post', '/api/donors/me', {
    fullName: `Donor ${'abcdefghijklmnopqrstuvwxyz'[++seq % 26]}${'abcdefghijklmnopqrstuvwxyz'[Math.floor(seq / 26) % 26]}`,
    phone: `0300${String(1000000 + seq).slice(-7)}`,
    gender: 'Male',
    dateOfBirth: yearsAgo(30),
    weightKg: 70,
    bloodGroup,
    address: '1 Test Street',
    city,
    ...patch,
  });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return { agent, user, donor: res.body.data };
}

function tokenFrom(text: string) {
  const m = /token=([0-9a-f]{64})/.exec(text);
  expect(m).toBeTruthy();
  return m![1]!;
}

beforeAll(async () => {
  staff = (await loginAs('BB_STAFF')).agent;
  const a = await loginAs('BB_ADMIN');
  bbAdmin = a.agent;
  bbAdminId = a.user.id;
  patient = (await loginAs('PATIENT')).agent;
  sysAdmin = (await loginAs('SYS_ADMIN')).agent;
  hospitalId = await ensureHospital();
});

afterEach(() => {
  testMailControl.fail = false;
  testSmsControl.fail = false;
});

afterAll(async () => {
  await db.destroy();
});

describe('FR-11 / UC-07 donor alerts', () => {
  it('finds only eligible donors whose group can give to the patient', async () => {
    const oNeg = await newDonor('O-');
    const aNeg = await newDonor('A-');
    const bPos = await newDonor('B+'); // B+ cannot give to A-
    const recent = await newDonor('A-', { lastDonationDate: addDays(TODAY, -10) }); // inside the interval
    const res = await staff.get('/api/donor-alerts/candidates').query({ bloodGroup: 'A-', city });
    expect(res.status).toBe(200);
    expect(res.body.compatibleGroups.sort()).toEqual(['A-', 'O-']);
    const ids = res.body.data.map((d: any) => d.id);
    expect(ids).toContain(oNeg.donor.id);
    expect(ids).toContain(aNeg.donor.id);
    expect(ids).not.toContain(bPos.donor.id);
    expect(ids).not.toContain(recent.donor.id);
    // exact group listed first
    expect(res.body.data[0].bloodGroup).toBe('A-');
  });

  it('sends email and SMS, records deliveries, notifies donors in-app, and audits', async () => {
    const d1 = await newDonor('AB+');
    const d2 = await newDonor('O+');
    const mailBefore = testOutbox.length;
    const smsBefore = testSmsOutbox.length;
    const res = await send(staff, 'post', '/api/donor-alerts', {
      bloodGroup: 'AB+',
      donorIds: [d1.donor.id, d2.donor.id],
      channels: ['Email', 'SMS'],
      message: 'Urgent need for AB+ blood at the city blood bank.',
    });
    expect(res.status).toBe(201);
    const alert = res.body.data;
    expect(alert.summary).toMatchObject({ donors: 2, sent: 4, failed: 0, accepted: 0 });
    expect(alert.recipients.every((r: any) => r.deliveryStatus === 'Sent')).toBe(true);
    expect(testOutbox.length - mailBefore).toBe(2);
    expect(testSmsOutbox.length - smsBefore).toBe(2);
    expect(testSmsOutbox.at(-1)!.text.length).toBeLessThan(250);
    expect(await db('notifications').where({ user_id: d1.user.id, type: 'DONOR_ALERT' }).first()).toBeTruthy();
    expect(await db('audit_logs').where({ action: 'DONOR_ALERT_SENT', entity_id: String(alert.id) }).first()).toBeTruthy();
    // tokens are stored only as hashes
    const stored = await db('notifications').where({ alert_id: alert.id, type: 'DONOR_ALERT' }).pluck('response_token_hash');
    const token = tokenFrom(testOutbox.at(-1)!.text);
    expect(stored).not.toContain(token);
    expect(stored.every((h: string) => /^[0-9a-f]{64}$/.test(h))).toBe(true);
  });

  it('rejects incompatible, ineligible, unknown and deactivated donors', async () => {
    const bPos = await newDonor('B+');
    let res = await send(staff, 'post', '/api/donor-alerts', { bloodGroup: 'O-', donorIds: [bPos.donor.id], channels: ['Email'], message: 'Need O- blood today please.' });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/not compatible/);

    const recent = await newDonor('O-', { lastDonationDate: addDays(TODAY, -5) });
    res = await send(staff, 'post', '/api/donor-alerts', { bloodGroup: 'O-', donorIds: [recent.donor.id], channels: ['Email'], message: 'Need O- blood today please.' });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/not eligible/);

    res = await send(staff, 'post', '/api/donor-alerts', { bloodGroup: 'O-', donorIds: [99999999], channels: ['Email'], message: 'Need O- blood today please.' });
    expect(res.status).toBe(400);

    const off = await newDonor('O-');
    await db('users').where({ id: off.user.id }).update({ is_active: false });
    res = await send(staff, 'post', '/api/donor-alerts', { bloodGroup: 'O-', donorIds: [off.donor.id], channels: ['Email'], message: 'Need O- blood today please.' });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/deactivated/);

    res = await send(staff, 'post', '/api/donor-alerts', { bloodGroup: 'O-', donorIds: [], channels: [], message: 'x' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('marks failed deliveries and retries them with a fresh link (UC-07 5a)', async () => {
    const d = await newDonor('A+');
    testMailControl.fail = true;
    let res = await send(staff, 'post', '/api/donor-alerts', { bloodGroup: 'A+', donorIds: [d.donor.id], channels: ['Email', 'SMS'], message: 'A+ blood needed this week, please help.' });
    expect(res.status).toBe(201);
    const alert = res.body.data;
    const email = alert.recipients.find((r: any) => r.channel === 'Email');
    expect(email.deliveryStatus).toBe('Failed');
    expect(email.error).toMatch(/Simulated/);
    expect(alert.recipients.find((r: any) => r.channel === 'SMS').deliveryStatus).toBe('Sent');

    testMailControl.fail = false;
    const before = testOutbox.length;
    res = await send(staff, 'post', `/api/donor-alerts/${alert.id}/retry`);
    expect(res.status).toBe(200);
    expect(res.body.data.summary.failed).toBe(0);
    expect(testOutbox.length - before).toBe(1);
    expect(await db('audit_logs').where({ action: 'DONOR_ALERT_RETRIED', entity_id: String(alert.id) }).first()).toBeTruthy();

    res = await send(staff, 'post', `/api/donor-alerts/${alert.id}/retry`);
    expect(res.status).toBe(409);
  });

  it('lets a donor accept by link without signing in, and tells the sender', async () => {
    const d = await newDonor('B-');
    const res = await send(bbAdmin, 'post', '/api/donor-alerts', { bloodGroup: 'B-', donorIds: [d.donor.id], channels: ['SMS'], message: 'B- donors needed at the blood bank.' });
    const alertId = res.body.data.id;
    const token = tokenFrom(testSmsOutbox.at(-1)!.text);
    const anon = await anonymousAgent();
    let r = await anon.get('/api/donor-alerts/respond').query({ token });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ bloodGroup: 'B-', response: 'Pending' });
    r = await send(anon, 'post', '/api/donor-alerts/respond', { token, response: 'Accepted' });
    expect(r.status).toBe(200);
    expect(r.body.data.response).toBe('Accepted');
    const detail = await staff.get(`/api/donor-alerts/${alertId}`);
    expect(detail.body.data.summary.accepted).toBe(1);
    expect(await db('notifications').where({ user_id: bbAdminId, type: 'DONOR_RESPONSE' }).where('link', `/app/donor-alerts/${alertId}`).first()).toBeTruthy();
    const audit = await db('audit_logs').where({ action: 'DONOR_ALERT_RESPONSE', entity_id: String(alertId) }).first();
    expect(audit.user_id).toBeNull();
  });

  it('rejects a bad or tampered link', async () => {
    const anon = await anonymousAgent();
    let r = await anon.get('/api/donor-alerts/respond').query({ token: 'f'.repeat(64) });
    expect(r.status).toBe(404);
    expect(r.body.error.code).toBe('INVALID_LINK');
    r = await send(anon, 'post', '/api/donor-alerts/respond', { token: 'f'.repeat(64), response: 'Accepted' });
    expect(r.status).toBe(404);
    r = await send(anon, 'post', '/api/donor-alerts/respond', { token: 'short', response: 'Maybe' });
    expect(r.status).toBe(400);
  });

  it('lets a signed-in donor see and decline their own alerts only', async () => {
    const d = await newDonor('AB-');
    const other = await newDonor('AB-');
    const res = await send(staff, 'post', '/api/donor-alerts', { bloodGroup: 'AB-', donorIds: [d.donor.id], channels: ['Email'], message: 'AB- blood needed, can you help?' });
    const alertId = res.body.data.id;
    let r = await d.agent.get('/api/donor-alerts/mine');
    expect(r.status).toBe(200);
    expect(r.body.data[0]).toMatchObject({ id: alertId, bloodGroup: 'AB-', response: 'Pending' });
    r = await send(d.agent, 'post', `/api/donor-alerts/mine/${alertId}/respond`, { response: 'Declined' });
    expect(r.status).toBe(200);
    expect(r.body.data[0].response).toBe('Declined');
    // a donor who was not alerted cannot answer it
    r = await send(other.agent, 'post', `/api/donor-alerts/mine/${alertId}/respond`, { response: 'Accepted' });
    expect(r.status).toBe(404);
    expect((await other.agent.get('/api/donor-alerts/mine')).body.data).toEqual([]);
  });

  it('links alerts to a request and marks donors already alerted for it', async () => {
    const d = await newDonor('O-');
    const req = await send(patient, 'post', '/api/requests', { patientName: 'Ali Raza', hospitalId, bloodGroup: 'O-', unitsRequested: 1, urgency: 'Urgent', requiredDate: addDays(TODAY, 1) });
    expect(req.status).toBe(201);
    const requestId = req.body.data.id;
    const res = await send(staff, 'post', '/api/donor-alerts', { requestId, bloodGroup: 'O-', donorIds: [d.donor.id], channels: ['Email'], message: 'O- blood needed for a patient today.' });
    expect(res.body.data.requestCode).toBe(req.body.data.requestCode);
    const c = await staff.get('/api/donor-alerts/candidates').query({ bloodGroup: 'O-', city, requestId });
    expect(c.body.data.find((x: any) => x.id === d.donor.id).alreadyAlerted).toBe(true);
    const list = await staff.get('/api/donor-alerts').query({ requestId });
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ donors: 1, failed: 0 });
  });

  it('blocks donors, patients, hospital staff, admins and guests from staff alert endpoints', async () => {
    const d = await newDonor('O+');
    const hospital = (await loginAs('HOSPITAL_STAFF')).agent;
    const anon = await anonymousAgent();
    for (const agent of [d.agent, patient, hospital, sysAdmin]) {
      expect((await agent.get('/api/donor-alerts/candidates').query({ bloodGroup: 'O+' })).status).toBe(403);
      expect((await send(agent, 'post', '/api/donor-alerts', { bloodGroup: 'O+', donorIds: [d.donor.id], channels: ['Email'], message: 'Please donate O+ now.' })).status).toBe(403);
      expect((await agent.get('/api/donor-alerts')).status).toBe(403);
    }
    expect((await anon.get('/api/donor-alerts')).status).toBe(401);
    expect((await staff.get('/api/donor-alerts/mine')).status).toBe(403);
  });
});

describe('FR-13 donation history', () => {
  it('shows the donor their own donations and next eligible date', async () => {
    const d = await newDonor('A+');
    const date = addDays(TODAY, -3);
    const rec = await send(staff, 'post', '/api/donations', {
      donorId: d.donor.id,
      bloodGroup: 'A+',
      donationDate: date,
      volumeMl: 450,
      unitCode: `M5-H-${Date.now().toString(36).toUpperCase()}`,
      screeningResult: 'Passed',
    });
    expect(rec.status).toBe(201);
    const r = await d.agent.get('/api/donors/me/donations');
    expect(r.status).toBe(200);
    expect(r.body.data).toHaveLength(1);
    expect(r.body.data[0]).toMatchObject({ donationDate: date, volumeMl: 450, screeningResult: 'Passed' });
    expect(r.body.data[0]).not.toHaveProperty('recordedBy');
    expect(r.body.summary).toMatchObject({ totalDonations: 1, acceptedDonations: 1, totalVolumeMl: 450, lastDonation: date, eligible: false });
    const interval = Number((await db('settings').where({ setting_key: 'min_donation_interval_days' }).first()).value);
    expect(r.body.summary.nextEligibleDate).toBe(addDays(date, interval));
  });

  it('is empty for a donor who has not donated and needs a profile first', async () => {
    const d = await newDonor('B+');
    const r = await d.agent.get('/api/donors/me/donations');
    expect(r.body.data).toEqual([]);
    expect(r.body.summary.eligible).toBe(true);
    const { agent } = await loginAs('DONOR');
    expect((await agent.get('/api/donors/me/donations')).body.error.code).toBe('PROFILE_REQUIRED');
    expect((await staff.get('/api/donors/me/donations')).status).toBe(403);
  });
});

describe('FR-14 date filters', () => {
  it('filters blood units by collection and expiry date', async () => {
    const r = await staff.get('/api/inventory/units').query({ collectedFrom: TODAY, collectedTo: TODAY, pageSize: 100 });
    expect(r.status).toBe(200);
    expect(r.body.data.every((u: any) => u.collectionDate === TODAY)).toBe(true);
    const far = await staff.get('/api/inventory/units').query({ expiresFrom: addDays(TODAY, 400) });
    expect(far.body.data).toEqual([]);
    expect((await staff.get('/api/inventory/units').query({ collectedFrom: 'yesterday' })).status).toBe(400);
  });

  it('filters requests by created date', async () => {
    await send(patient, 'post', '/api/requests', { patientName: 'Sara Ahmed', hospitalId, bloodGroup: 'B+', unitsRequested: 1, urgency: 'Normal', requiredDate: addDays(TODAY, 2) });
    const r = await staff.get('/api/requests').query({ from: TODAY, to: TODAY, pageSize: 100 });
    expect(r.status).toBe(200);
    expect(r.body.total).toBeGreaterThan(0);
    const none = await staff.get('/api/requests').query({ to: addDays(TODAY, -3650) });
    expect(none.body.total).toBe(0);
    const mine = await patient.get('/api/requests/mine').query({ from: addDays(TODAY, 1) });
    expect(mine.body.total).toBe(0);
  });
});

describe('FR-15 / UC-08 reports', () => {
  const range = { from: addDays(TODAY, -30), to: TODAY };

  it('lists the five report types', async () => {
    const r = await bbAdmin.get('/api/reports/types');
    expect(r.body.data.map((t: any) => t.type)).toEqual(['stock', 'donations', 'requests', 'wastage', 'shortage']);
  });

  it('builds each report from live data', async () => {
    // a discarded unit for the wastage report
    const d = await newDonor('O+');
    const code = `M5-W-${Date.now().toString(36).toUpperCase()}`;
    const rec = await send(staff, 'post', '/api/donations', { donorId: d.donor.id, bloodGroup: 'O+', donationDate: TODAY, volumeMl: 350, unitCode: code, screeningResult: 'Passed' });
    expect(rec.status).toBe(201);
    const unitId = rec.body.data.unitId;
    expect((await send(bbAdmin, 'post', `/api/inventory/units/${unitId}/discard`, { reason: 'Bag leaked in storage' })).status).toBe(200);

    const donations = (await bbAdmin.get('/api/reports/donations').query(range)).body.data;
    expect(donations.empty).toBe(false);
    const dbCount = Number((await db('donations').whereBetween('donation_date', [range.from, range.to]).count({ c: '*' }).first())!.c);
    expect(donations.summary.find((s: any) => s.label === 'Donations').value).toBe(dbCount);
    expect(donations.tables[1].rows.some((r: any) => r.unit === code)).toBe(true);

    const wastage = (await bbAdmin.get('/api/reports/wastage').query(range)).body.data;
    const row = wastage.tables[1].rows.find((r: any) => r.unit === code);
    expect(row).toMatchObject({ status: 'Discarded', reason: 'Bag leaked in storage' });

    const stock = (await bbAdmin.get('/api/reports/stock').query(range)).body.data;
    expect(stock.tables[0].rows).toHaveLength(8);
    const available = Number((await db('blood_units').where({ status: 'Available' }).where('expiry_date', '>=', TODAY).count({ c: '*' }).first())!.c);
    expect(stock.tables[0].rows.reduce((s: number, r: any) => s + r.available, 0)).toBe(available);

    const requests = (await bbAdmin.get('/api/reports/requests').query(range)).body.data;
    expect(requests.empty).toBe(false);
    expect(requests.tables[1].rows.length).toBeGreaterThan(0);

    const shortage = (await bbAdmin.get('/api/reports/shortage').query(range)).body.data;
    expect(shortage.tables[0].rows).toHaveLength(8);
    for (const r of shortage.tables[0].rows) {
      expect(r.needed).toBe(Math.max(0, r.minStock + r.unmet - r.available));
    }
    expect(await db('audit_logs').where({ action: 'REPORT_VIEWED', entity_id: 'shortage', user_id: bbAdminId }).first()).toBeTruthy();
  });

  it('says when a range has no data (UC-08 3a)', async () => {
    const old = { from: '2001-01-01', to: '2001-12-31' };
    for (const type of ['donations', 'requests', 'wastage']) {
      const r = (await bbAdmin.get(`/api/reports/${type}`).query(old)).body.data;
      expect(r.empty).toBe(true);
      expect(r.emptyMessage).toMatch(/No /);
    }
  });

  it('exports a PDF and audits the export', async () => {
    const r = await bbAdmin.get('/api/reports/donations/pdf').query(range).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.headers['content-disposition']).toContain(`donations-report_${range.from}_to_${range.to}.pdf`);
    const body = r.body as Buffer;
    expect(body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(body.length).toBeGreaterThan(1000);
    expect(await db('audit_logs').where({ action: 'REPORT_EXPORTED', entity_id: 'donations' }).first()).toBeTruthy();
    // an empty range still exports a PDF with the message
    const empty = await bbAdmin.get('/api/reports/wastage/pdf').query({ from: '2001-01-01', to: '2001-01-31' });
    expect(empty.status).toBe(200);
  });

  it('validates the type and date range', async () => {
    expect((await bbAdmin.get('/api/reports/profit').query(range)).status).toBe(404);
    expect((await bbAdmin.get('/api/reports/stock').query({ from: TODAY, to: addDays(TODAY, -1) })).status).toBe(400);
    expect((await bbAdmin.get('/api/reports/stock').query({ from: TODAY, to: addDays(TODAY, 1) })).status).toBe(400);
    expect((await bbAdmin.get('/api/reports/stock').query({ from: addDays(TODAY, -800), to: TODAY })).status).toBe(400);
    expect((await bbAdmin.get('/api/reports/stock')).status).toBe(400);
  });

  it('is for the Blood Bank Administrator only', async () => {
    const d = await newDonor('O+');
    const hospital = (await loginAs('HOSPITAL_STAFF')).agent;
    for (const agent of [staff, patient, d.agent, hospital, sysAdmin]) {
      expect((await agent.get('/api/reports/stock').query(range)).status).toBe(403);
      expect((await agent.get('/api/reports/stock/pdf').query(range)).status).toBe(403);
    }
    expect((await (await anonymousAgent()).get('/api/reports/stock').query(range)).status).toBe(401);
  });
});

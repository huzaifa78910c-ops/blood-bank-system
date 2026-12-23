/**
 * Milestone 3 API tests: FR-05 / UC-03 donations and screening,
 * FR-06 / UC-04 inventory, FR-12 expiry. Edge cases from the project rules:
 * duplicate unit IDs, ineligible donors, expired units, stock shortages,
 * negative stock and unauthorized access.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localToday, type RoleCode } from '@bbms/shared';
import { db } from '../src/db/knex.js';
import { expireUnits } from '../src/modules/inventory/expiry.js';
import { anonymousAgent, loginAs, type Agent, unitStatusRows } from './helpers.js';

const TODAY = localToday();
let staff: Agent;
let bbAdmin: Agent;
let seq = 0;
const unitCode = () => `T${Date.now().toString(36).toUpperCase()}-${++seq}`;

async function newDonor(patch: Record<string, unknown> = {}) {
  const { agent } = await loginAs('DONOR');
  const res = await agent
    .post('/api/donors/me')
    .set('X-CSRF-Token', agent.csrf)
    .send({
      fullName: 'Test Donor',
      phone: '03001234567',
      gender: 'Male',
      dateOfBirth: '1990-01-01',
      weightKg: 70,
      bloodGroup: 'B-',
      address: '1 Test Street',
      city: 'Lahore',
      ...patch,
    });
  expect(res.status).toBe(201);
  return res.body.data as { id: number; bloodGroup: string; donorCode: string };
}

const donate = (agent: Agent, body: Record<string, unknown>) => agent.post('/api/donations').set('X-CSRF-Token', agent.csrf).send(body);
const donation = (donor: { id: number; bloodGroup: string }, patch: Record<string, unknown> = {}) => ({
  donorId: donor.id,
  bloodGroup: donor.bloodGroup,
  donationDate: TODAY,
  volumeMl: 450,
  unitCode: unitCode(),
  screeningResult: 'Passed',
  ...patch,
});

async function stockOf(group: string) {
  const res = await staff.get('/api/inventory/summary');
  return res.body.data.find((r: { bloodGroup: string }) => r.bloodGroup === group);
}

beforeAll(async () => {
  staff = (await loginAs('BB_STAFF')).agent;
  bbAdmin = (await loginAs('BB_ADMIN')).agent;
});

afterAll(async () => {
  await db.destroy();
});

describe('FR-05 / UC-03 record donation and screening', () => {
  it('a passed donation creates an Available unit, raises stock and updates the donor', async () => {
    const donor = await newDonor({ bloodGroup: 'AB-' });
    const before = (await stockOf('AB-')).availableUnits;
    const code = unitCode();
    const res = await donate(staff, donation(donor, { unitCode: code.toLowerCase() }));
    expect(res.status).toBe(201);
    expect(res.body.data.unitCode).toBe(code); // stored upper-case
    expect(res.body.data.unitStatus).toBe('Available');
    expect(res.body.data.expiryDate).toBe(addDays(TODAY, 35));
    expect((await stockOf('AB-')).availableUnits).toBe(before + 1);

    const d = await db('donors').where({ id: donor.id }).first();
    expect(d.last_donation_date).toBe(TODAY);
    expect(Boolean(d.last_donation_confirmed)).toBe(true);
    expect(d.eligibility_status).toBe('Not Eligible');
    expect(d.next_eligible_date).toBe(addDays(TODAY, 90));
    expect(await db('audit_logs').where({ action: 'DONATION_RECORDED', entity_id: String(res.body.data.id) }).first()).toBeTruthy();
    const unit = await db('blood_units').where({ unit_code: code }).first();
    expect(await unitStatusRows(unit.id, 'Available').first()).toBeTruthy();
  });

  it('a failed screening discards the unit, keeps stock unchanged and flags the donor', async () => {
    const donor = await newDonor({ bloodGroup: 'AB-' });
    const before = (await stockOf('AB-')).availableUnits;
    const noNotes = await donate(staff, donation(donor, { screeningResult: 'Failed' }));
    expect(noNotes.status).toBe(400);
    const res = await donate(staff, donation(donor, { screeningResult: 'Failed', screeningNotes: 'HBsAg reactive' }));
    expect(res.status).toBe(201);
    expect(res.body.data.unitStatus).toBe('Discarded');
    expect((await stockOf('AB-')).availableUnits).toBe(before);
    const d = await db('donors').where({ id: donor.id }).first();
    expect(Boolean(d.screening_flagged)).toBe(true);
    const unit = await db('blood_units').where({ unit_code: res.body.data.unitCode }).first();
    expect(unit.discard_reason).toMatch(/Failed screening: HBsAg reactive/);
    // Flagged donor stays blocked even after 90 days until a Blood Bank Administrator clears the flag.
    const later = await staff.get(`/api/donors/${donor.id}`);
    expect(later.body.data.eligibility.reasons.join(' ')).toMatch(/failed screening/);
  });

  it('rejects a duplicate unit ID (also with different letter case) and saves nothing', async () => {
    const a = await newDonor();
    const b = await newDonor();
    const code = unitCode();
    expect((await donate(staff, donation(a, { unitCode: code }))).status).toBe(201);
    const donationsBefore = (await db('donations').count({ c: '*' }).first())!.c;
    const dup = await donate(staff, donation(b, { unitCode: code.toLowerCase() }));
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_UNIT_ID');
    expect(dup.body.error.details[0].field).toBe('unitCode');
    expect((await db('donations').count({ c: '*' }).first())!.c).toBe(donationsBefore);
    const bRow = await db('donors').where({ id: b.id }).first();
    expect(bRow.last_donation_date).toBeNull(); // transaction rolled back
  });

  it('blocks donations from ineligible donors (interval, weight, age, flagged)', async () => {
    const donor = await newDonor();
    expect((await donate(staff, donation(donor))).status).toBe(201);
    const again = await donate(staff, donation(donor));
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('DONOR_NOT_ELIGIBLE');
    expect(again.body.error.details.nextEligibleDate).toBe(addDays(TODAY, 90));

    const light = await newDonor({ weightKg: 48 });
    expect((await donate(staff, donation(light))).body.error.code).toBe('DONOR_NOT_ELIGIBLE');

    const young = await newDonor({ dateOfBirth: addDays(TODAY, -17 * 365) });
    expect((await donate(staff, donation(young))).body.error.code).toBe('DONOR_NOT_ELIGIBLE');

    const flagged = await newDonor();
    await db('donors').where({ id: flagged.id }).update({ screening_flagged: true });
    expect((await donate(staff, donation(flagged))).body.error.code).toBe('DONOR_NOT_ELIGIBLE');
  });

  it('rejects a blood group that does not match the donor record', async () => {
    const donor = await newDonor({ bloodGroup: 'A+' });
    const res = await donate(staff, donation(donor, { bloodGroup: 'O+' }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('BLOOD_GROUP_MISMATCH');
  });

  it('validates volume (settings range), date and unit ID format', async () => {
    const donor = await newDonor();
    expect((await donate(staff, donation(donor, { volumeMl: 200 }))).status).toBe(400);
    expect((await donate(staff, donation(donor, { volumeMl: 600 }))).status).toBe(400);
    expect((await donate(staff, donation(donor, { donationDate: addDays(TODAY, 1) }))).status).toBe(400);
    expect((await donate(staff, donation(donor, { unitCode: 'AB' }))).status).toBe(400);
    expect((await donate(staff, donation(donor, { unitCode: 'BAG#1' }))).status).toBe(400);
    expect((await donate(staff, donation({ id: 99999999, bloodGroup: 'B-' }))).status).toBe(404);
  });

  it('a back-dated donation older than the shelf life is recorded as Expired, not stock', async () => {
    const donor = await newDonor({ bloodGroup: 'AB-' });
    const before = (await stockOf('AB-')).availableUnits;
    const res = await donate(staff, donation(donor, { donationDate: addDays(TODAY, -40) }));
    expect(res.status).toBe(201);
    expect(res.body.data.unitStatus).toBe('Expired');
    expect((await stockOf('AB-')).availableUnits).toBe(before);
  });

  it('lists donations with filters', async () => {
    const donor = await newDonor();
    await donate(staff, donation(donor));
    const res = await staff.get(`/api/donations?donorId=${donor.id}`);
    expect(res.body.total).toBe(1);
    expect(res.body.data[0].donorCode).toBe(donor.donorCode);
  });
});

describe('FR-06 / FR-12 inventory and expiry', () => {
  /** Inserts an Available unit with a chosen expiry, as if donated earlier. */
  async function unitExpiringIn(days: number, group = 'A-') {
    const donor = await newDonor({ bloodGroup: group });
    const res = await donate(staff, donation(donor, { donationDate: addDays(TODAY, days - 35) }));
    expect(res.status).toBe(201);
    return res.body.data as { unitId: number; unitCode: string; expiryDate: string };
  }

  it('flags units expiring within 7 days and lists the earliest expiry first', async () => {
    const in3 = await unitExpiringIn(3);
    const in7 = await unitExpiringIn(7);
    const in8 = await unitExpiringIn(8);
    const res = await staff.get('/api/inventory/expiry-alerts');
    expect(res.body.alertDays).toBe(7);
    const codes = res.body.data.map((u: { unitCode: string }) => u.unitCode);
    expect(codes).toContain(in3.unitCode);
    expect(codes).toContain(in7.unitCode);
    expect(codes).not.toContain(in8.unitCode);
    const expiries = res.body.data.map((u: { expiryDate: string }) => u.expiryDate);
    expect([...expiries].sort()).toEqual(expiries);
    expect((await stockOf('A-')).expiringSoon).toBeGreaterThanOrEqual(2);
  });

  it('marks units past expiry as Expired and removes them from stock (FR-12)', async () => {
    const unit = await unitExpiringIn(1, 'AB+');
    const before = (await stockOf('AB+')).availableUnits;
    // Simulate time passing: the unit expired yesterday.
    await db('blood_units').where({ id: unit.unitId }).update({ expiry_date: addDays(TODAY, -1), collection_date: addDays(TODAY, -36) });
    // Even before the job runs, stock already excludes it.
    const { compatibleStock } = await import('../src/modules/requests/availability.service.js');
    expect((await compatibleStock('AB+')).find((g) => g.bloodGroup === 'AB+')!.availableUnits).toBe(before - 1);
    expect(await expireUnits()).toBeGreaterThanOrEqual(1);
    const row = await db('blood_units').where({ id: unit.unitId }).first();
    expect(row.status).toBe('Expired');
    expect(await unitStatusRows(unit.unitId, 'Expired').whereNull('user_id').first()).toBeTruthy();
    expect((await stockOf('AB+')).availableUnits).toBe(before - 1);
    // The expiry job is idempotent.
    const again = await unitStatusRows(unit.unitId, 'Expired').count({ c: '*' }).first();
    await expireUnits();
    expect((await unitStatusRows(unit.unitId, 'Expired').count({ c: '*' }).first())!.c).toBe(again!.c);
  });

  it('discards a damaged unit with a reason; a second discard is refused, so stock never goes negative', async () => {
    const unit = await unitExpiringIn(20, 'O-');
    const before = (await stockOf('O-')).availableUnits;
    expect((await staff.post(`/api/inventory/units/${unit.unitId}/discard`).set('X-CSRF-Token', staff.csrf).send({ reason: 'no' })).status).toBe(400);
    const res = await staff.post(`/api/inventory/units/${unit.unitId}/discard`).set('X-CSRF-Token', staff.csrf).send({ reason: 'Bag leaking' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('Discarded');
    expect(res.body.data.history.map((h: { toStatus: string }) => h.toStatus)).toEqual(['Available', 'Discarded']);
    expect((await stockOf('O-')).availableUnits).toBe(before - 1);

    // Two discards racing for the same unit: exactly one wins.
    const other = await unitExpiringIn(20, 'O-');
    const [r1, r2] = await Promise.all([
      staff.post(`/api/inventory/units/${other.unitId}/discard`).set('X-CSRF-Token', staff.csrf).send({ reason: 'Damaged seal' }),
      bbAdmin.post(`/api/inventory/units/${other.unitId}/discard`).set('X-CSRF-Token', bbAdmin.csrf).send({ reason: 'Damaged seal' }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect((await stockOf('O-')).availableUnits).toBe(before - 1);
    const again = await staff.post(`/api/inventory/units/${unit.unitId}/discard`).set('X-CSRF-Token', staff.csrf).send({ reason: 'Bag leaking' });
    expect(again.status).toBe(409);
    expect(await db('audit_logs').where({ action: 'UNIT_DISCARDED', entity_id: String(unit.unitId) }).first()).toBeTruthy();
  });

  it('flags a shortage when stock is below the minimum level; only a Blood Bank Administrator sets levels', async () => {
    const current = (await stockOf('B+')).availableUnits;
    const denied = await staff.put('/api/inventory/min-stock-levels').set('X-CSRF-Token', staff.csrf).send({ 'B+': 1 });
    expect(denied.status).toBe(403);
    const bad = await bbAdmin.put('/api/inventory/min-stock-levels').set('X-CSRF-Token', bbAdmin.csrf).send({ 'B+': -1, 'X+': 3 });
    expect(bad.status).toBe(400);
    const res = await bbAdmin.put('/api/inventory/min-stock-levels').set('X-CSRF-Token', bbAdmin.csrf).send({ 'B+': current + 1 });
    expect(res.status).toBe(200);
    expect(res.body.data.find((r: { bloodGroup: string }) => r.bloodGroup === 'B+').shortage).toBe(true);
    await bbAdmin.put('/api/inventory/min-stock-levels').set('X-CSRF-Token', bbAdmin.csrf).send({ 'B+': current });
    expect((await stockOf('B+')).shortage).toBe(false);
  });

  it('lists units with filters', async () => {
    const unit = await unitExpiringIn(15, 'A+');
    const res = await staff.get(`/api/inventory/units?search=${unit.unitCode}`);
    expect(res.body.total).toBe(1);
    expect(res.body.data[0].daysToExpiry).toBe(15);
    const avail = await staff.get('/api/inventory/units?status=Available&bloodGroup=A%2B');
    expect(avail.body.data.every((u: { status: string; bloodGroup: string }) => u.status === 'Available' && u.bloodGroup === 'A+')).toBe(true);
    expect((await staff.get('/api/inventory/units?status=Lost')).status).toBe(400);
    expect((await staff.get('/api/inventory/units/99999999')).status).toBe(404);
  });
});

describe('Access control for donations and inventory', () => {
  it('only Blood Bank Staff and Administrators can use these endpoints', async () => {
    const others: RoleCode[] = ['DONOR', 'PATIENT', 'HOSPITAL_STAFF', 'SYS_ADMIN'];
    for (const role of others) {
      const { agent } = await loginAs(role);
      expect((await agent.get('/api/inventory/summary')).status).toBe(403);
      expect((await agent.get('/api/donations')).status).toBe(403);
      expect((await donate(agent, { donorId: 1 })).status).toBe(403);
      expect((await agent.post('/api/inventory/units/1/discard').set('X-CSRF-Token', agent.csrf).send({ reason: 'whatever' })).status).toBe(403);
    }
    const anon = await anonymousAgent();
    expect((await anon.get('/api/inventory/summary')).status).toBe(401);
  });
});

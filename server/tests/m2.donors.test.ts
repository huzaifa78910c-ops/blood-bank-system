/**
 * Milestone 2 API tests: FR-03 donor registration and profile,
 * FR-04 / UC-02 eligibility check, role-based access to donor data,
 * and the audit trail. Runs against the real MySQL test database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localToday, type RoleCode } from '@bbms/shared';
import { db } from '../src/db/knex.js';
import { invalidateSettingsCache } from '../src/lib/settings.js';
import { anonymousAgent, loginAs, type Agent } from './helpers.js';

const TODAY = localToday();
const yearsAgo = (n: number, extraDays = 0) => {
  const [y, m, d] = TODAY.split('-').map(Number);
  const date = new Date(Date.UTC(y! - n, m! - 1, d!));
  return addDays(date.toISOString().slice(0, 10), extraDays);
};

const profile = (patch: Record<string, unknown> = {}) => ({
  fullName: 'Ayesha Khan',
  phone: '03001234567',
  gender: 'Female',
  dateOfBirth: yearsAgo(25),
  weightKg: 58,
  bloodGroup: 'O+',
  address: '12 Mall Road',
  city: 'Lahore',
  ...patch,
});

async function newDonor(patch: Record<string, unknown> = {}) {
  const { agent, user } = await loginAs('DONOR');
  const res = await agent.post('/api/donors/me').set('X-CSRF-Token', agent.csrf).send(profile(patch));
  expect(res.status).toBe(201);
  return { agent, user, donor: res.body.data };
}

let staff: Agent;
let staffUserId: number;
let bbAdmin: Agent;

beforeAll(async () => {
  const s = await loginAs('BB_STAFF');
  staff = s.agent;
  staffUserId = s.user.id;
  bbAdmin = (await loginAs('BB_ADMIN')).agent;
});

afterAll(async () => {
  await db.destroy();
});

describe('FR-03 donor registration and profile', () => {
  it('a new donor has no profile until they complete it', async () => {
    const { agent } = await loginAs('DONOR');
    const res = await agent.get('/api/donors/me');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('PROFILE_REQUIRED');
  });

  it('creates a profile with a unique Donor ID and an eligibility result', async () => {
    const { donor, user } = await newDonor();
    expect(donor.donorCode).toMatch(/^DNR-\d{6}$/);
    expect(donor.bloodGroup).toBe('O+');
    expect(donor.weightKg).toBe(58);
    expect(donor.eligibility.status).toBe('Eligible');
    expect(donor.eligibility.nextEligibleDate).toBe(TODAY);
    const row = await db('donors').where({ user_id: user.id }).first();
    expect(row.eligibility_status).toBe('Eligible');
    expect(row.donor_code).toBe(donor.donorCode);
    const name = await db('users').where({ id: user.id }).first('full_name');
    expect(name.full_name).toBe('Ayesha Khan');
  });

  it('assigns different Donor IDs to different donors', async () => {
    const a = await newDonor();
    const b = await newDonor();
    expect(a.donor.donorCode).not.toBe(b.donor.donorCode);
  });

  it('rejects a second profile for the same donor', async () => {
    const { agent } = await newDonor();
    const res = await agent.post('/api/donors/me').set('X-CSRF-Token', agent.csrf).send(profile());
    expect(res.status).toBe(409);
  });

  it('validates every field', async () => {
    const { agent } = await loginAs('DONOR');
    const res = await agent
      .post('/api/donors/me')
      .set('X-CSRF-Token', agent.csrf)
      .send({
        fullName: 'A',
        phone: 'abc',
        gender: 'X',
        dateOfBirth: addDays(TODAY, 1),
        weightKg: 10,
        bloodGroup: 'C+',
        address: '',
        city: '',
        lastDonationDate: addDays(TODAY, 3),
      });
    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((d: { field: string }) => d.field);
    for (const f of ['fullName', 'phone', 'gender', 'dateOfBirth', 'weightKg', 'bloodGroup', 'address', 'city']) {
      expect(fields).toContain(f);
    }
  });

  it('rejects an age below 16 or above 100, a last donation in the future or before birth', async () => {
    const { agent } = await loginAs('DONOR');
    const send = (p: Record<string, unknown>) => agent.post('/api/donors/me').set('X-CSRF-Token', agent.csrf).send(profile(p));
    expect((await send({ dateOfBirth: yearsAgo(15) })).status).toBe(400);
    expect((await send({ dateOfBirth: yearsAgo(101) })).status).toBe(400);
    expect((await send({ lastDonationDate: addDays(TODAY, 1) })).status).toBe(400);
    expect((await send({ dateOfBirth: yearsAgo(20), lastDonationDate: yearsAgo(21) })).status).toBe(400);
    expect((await send({ dateOfBirth: '2001-02-30' })).status).toBe(400);
  });

  it('lets the donor update their profile and re-evaluates eligibility', async () => {
    const { agent, donor } = await newDonor();
    const res = await agent.put('/api/donors/me').set('X-CSRF-Token', agent.csrf).send(profile({ weightKg: 45, city: 'Karachi' }));
    expect(res.status).toBe(200);
    expect(res.body.data.city).toBe('Karachi');
    expect(res.body.data.eligibility.status).toBe('Not Eligible');
    const audit = await db('audit_logs').where({ action: 'DONOR_PROFILE_UPDATED', entity_id: String(donor.id) }).first();
    expect(audit).toBeTruthy();
    const oldValues = typeof audit.old_values === 'string' ? JSON.parse(audit.old_values) : audit.old_values;
    expect(oldValues.weightKg).toBe(58);
  });

  it('a donor cannot change a blood group verified at a donation', async () => {
    const { agent, donor } = await newDonor();
    await db('donations').insert({
      donor_id: donor.id,
      donation_date: addDays(TODAY, -200),
      volume_ml: 450,
      screening_result: 'Passed',
      recorded_by: staffUserId,
      screened_by: staffUserId,
    });
    const res = await agent.put('/api/donors/me').set('X-CSRF-Token', agent.csrf).send(profile({ bloodGroup: 'A+' }));
    expect(res.status).toBe(400);
    expect(res.body.error.details[0].field).toBe('bloodGroup');
    // Staff can correct it.
    const fixed = await staff.put(`/api/donors/${donor.id}`).set('X-CSRF-Token', staff.csrf).send(profile({ bloodGroup: 'A+' }));
    expect(fixed.status).toBe(200);
    expect(fixed.body.data.bloodGroup).toBe('A+');
  });
});

describe('FR-04 / UC-02 eligibility check', () => {
  it('an under-age donor (17) is not eligible and sees the 18th birthday as next date', async () => {
    const dob = yearsAgo(17, -100); // 17 years and 100 days old
    const { donor } = await newDonor({ dateOfBirth: dob });
    expect(donor.eligibility.status).toBe('Not Eligible');
    expect(donor.eligibility.reasons.join(' ')).toMatch(/under 18/);
    expect(donor.eligibility.nextEligibleDate).toBe(addDays(yearsAgo(-1, -100), 0));
  });

  it('a donor over 60 is not eligible with no next date', async () => {
    const { donor } = await newDonor({ dateOfBirth: yearsAgo(61) });
    expect(donor.eligibility.status).toBe('Not Eligible');
    expect(donor.eligibility.nextEligibleDate).toBeNull();
  });

  it('a donor under 50 kg is not eligible', async () => {
    const { donor } = await newDonor({ weightKg: 49.5 });
    expect(donor.eligibility.status).toBe('Not Eligible');
    expect(donor.eligibility.reasons.join(' ')).toMatch(/below 50 kg/);
  });

  it('a donation 30 days ago blocks the donor until day 90', async () => {
    const { donor } = await newDonor({ lastDonationDate: addDays(TODAY, -30) });
    expect(donor.eligibility.status).toBe('Not Eligible');
    expect(donor.eligibility.nextEligibleDate).toBe(addDays(TODAY, 60));
    expect(donor.eligibility.needsLastDonationConfirmation).toBe(true);
  });

  it('a failed screening flag blocks the donor; only a Blood Bank Administrator can clear it', async () => {
    const { donor, agent } = await newDonor();
    await db('donors').where({ id: donor.id }).update({ screening_flagged: true, screening_flagged_at: new Date() });

    const mine = await agent.post('/api/donors/me/eligibility-check').set('X-CSRF-Token', agent.csrf);
    expect(mine.body.data.eligibility.status).toBe('Not Eligible');
    expect(mine.body.data.eligibility.reasons.join(' ')).toMatch(/failed screening/);

    const byStaff = await staff.post(`/api/donors/${donor.id}/clear-screening-flag`).set('X-CSRF-Token', staff.csrf).send({ reason: 'Retest negative' });
    expect(byStaff.status).toBe(403);

    const noReason = await bbAdmin.post(`/api/donors/${donor.id}/clear-screening-flag`).set('X-CSRF-Token', bbAdmin.csrf).send({ reason: '' });
    expect(noReason.status).toBe(400);

    const cleared = await bbAdmin
      .post(`/api/donors/${donor.id}/clear-screening-flag`)
      .set('X-CSRF-Token', bbAdmin.csrf)
      .send({ reason: 'Confirmatory retest negative' });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.screeningFlagged).toBe(false);
    expect(cleared.body.data.eligibility.status).toBe('Eligible');

    const again = await bbAdmin
      .post(`/api/donors/${donor.id}/clear-screening-flag`)
      .set('X-CSRF-Token', bbAdmin.csrf)
      .send({ reason: 'Confirmatory retest negative' });
    expect(again.status).toBe(409);
    expect(await db('audit_logs').where({ action: 'SCREENING_FLAG_CLEARED', entity_id: String(donor.id) }).first()).toBeTruthy();
  });

  it('staff check is saved on the donor record and audited', async () => {
    const { donor } = await newDonor({ weightKg: 45 });
    const res = await staff.post(`/api/donors/${donor.id}/eligibility-check`).set('X-CSRF-Token', staff.csrf);
    expect(res.status).toBe(200);
    expect(res.body.data.eligibility.status).toBe('Not Eligible');
    const row = await db('donors').where({ id: donor.id }).first();
    expect(row.eligibility_status).toBe('Not Eligible');
    expect(row.eligibility_reason).toMatch(/below 50 kg/);
    expect(row.eligibility_checked_at).toBeTruthy();
    expect(await db('audit_logs').where({ action: 'ELIGIBILITY_CHECKED', entity_id: String(donor.id) }).first()).toBeTruthy();
  });

  it('UC-02 2a: staff confirm the last donation date; the donor can no longer change it', async () => {
    const { donor, agent } = await newDonor();
    expect(donor.eligibility.needsLastDonationConfirmation).toBe(true);

    const future = await staff.put(`/api/donors/${donor.id}/last-donation`).set('X-CSRF-Token', staff.csrf).send({ lastDonationDate: addDays(TODAY, 2) });
    expect(future.status).toBe(400);

    const res = await staff
      .put(`/api/donors/${donor.id}/last-donation`)
      .set('X-CSRF-Token', staff.csrf)
      .send({ lastDonationDate: addDays(TODAY, -10) });
    expect(res.status).toBe(200);
    expect(res.body.data.lastDonationConfirmed).toBe(true);
    expect(res.body.data.eligibility.needsLastDonationConfirmation).toBe(false);
    expect(res.body.data.eligibility.status).toBe('Not Eligible');
    expect(res.body.data.eligibility.nextEligibleDate).toBe(addDays(TODAY, 80));

    const change = await agent.put('/api/donors/me').set('X-CSRF-Token', agent.csrf).send(profile({ lastDonationDate: null }));
    expect(change.status).toBe(400);
    expect(change.body.error.details[0].field).toBe('lastDonationDate');

    // Staff may confirm "never donated".
    const never = await staff.put(`/api/donors/${donor.id}/last-donation`).set('X-CSRF-Token', staff.csrf).send({ lastDonationDate: null });
    expect(never.body.data.eligibility.status).toBe('Eligible');
  });

  it('uses the eligibility settings changed by the System Administrator', async () => {
    const { donor } = await newDonor({ weightKg: 52 });
    expect(donor.eligibility.status).toBe('Eligible');
    await db('settings').where({ setting_key: 'min_donor_weight_kg' }).update({ value: '55' });
    invalidateSettingsCache();
    try {
      const res = await staff.get(`/api/donors/${donor.id}`);
      expect(res.body.data.eligibility.status).toBe('Not Eligible');
      // The live re-check also updates the saved status used by searches.
      const row = await db('donors').where({ id: donor.id }).first();
      expect(row.eligibility_status).toBe('Not Eligible');
    } finally {
      await db('settings').where({ setting_key: 'min_donor_weight_kg' }).update({ value: '50' });
      invalidateSettingsCache();
    }
  });
});

describe('Donor search and access control', () => {
  it('staff search donors by name, Donor ID, blood group, city and eligibility', async () => {
    const { donor } = await newDonor({ fullName: 'Zubair Searchable', bloodGroup: 'AB-', city: 'Multan' });
    const byName = await staff.get('/api/donors?search=Searchable');
    expect(byName.body.data.map((d: { id: number }) => d.id)).toContain(donor.id);
    const byCode = await staff.get(`/api/donors?search=${donor.donorCode}`);
    expect(byCode.body.total).toBe(1);
    const byGroup = await bbAdmin.get('/api/donors?bloodGroup=AB-&city=Multan&eligibility=Eligible');
    expect(byGroup.body.data.every((d: { bloodGroup: string }) => d.bloodGroup === 'AB-')).toBe(true);
    expect(byGroup.body.data.map((d: { id: number }) => d.id)).toContain(donor.id);
    expect((await staff.get('/api/donors?bloodGroup=Z')).status).toBe(400);
  });

  it('donor data is visible only to staff roles (403 for others, 401 anonymous)', async () => {
    const { donor } = await newDonor();
    const others: RoleCode[] = ['DONOR', 'PATIENT', 'HOSPITAL_STAFF', 'SYS_ADMIN'];
    for (const role of others) {
      const { agent } = await loginAs(role);
      expect((await agent.get('/api/donors')).status).toBe(403);
      expect((await agent.get(`/api/donors/${donor.id}`)).status).toBe(403);
      expect((await agent.put(`/api/donors/${donor.id}`).set('X-CSRF-Token', agent.csrf).send(profile())).status).toBe(403);
    }
    const anon = await anonymousAgent();
    expect((await anon.get('/api/donors/me')).status).toBe(401);
    expect((await anon.get('/api/donors')).status).toBe(401);
  });

  it('only donors use /me endpoints', async () => {
    expect((await staff.get('/api/donors/me')).status).toBe(403);
    const { agent } = await loginAs('PATIENT');
    expect((await agent.post('/api/donors/me').set('X-CSRF-Token', agent.csrf).send(profile())).status).toBe(403);
  });

  it('returns 404 for an unknown donor and 400 for a bad id', async () => {
    expect((await staff.get('/api/donors/99999999')).status).toBe(404);
    expect((await staff.get('/api/donors/abc')).status).toBe(400);
  });
});

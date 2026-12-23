/**
 * M13: blood bank staff and administrators are told about new donors in the
 * bell, and the donor list shows the newest donors first.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localToday } from '@bbms/shared';
import { db } from '../src/db/knex.js';
import { anonymousAgent, loginAs, type Agent } from './helpers.js';

const TODAY = localToday();
const dob = (() => {
  const [y, m, d] = TODAY.split('-').map(Number);
  return addDays(new Date(Date.UTC(y! - 25, m! - 1, d!)).toISOString().slice(0, 10), 0);
})();

let staff: Agent;
let staffId: number;
let bbAdminId: number;
let patientId: number;

beforeAll(async () => {
  const s = await loginAs('BB_STAFF');
  staff = s.agent;
  staffId = s.user.id;
  bbAdminId = (await loginAs('BB_ADMIN')).user.id;
  patientId = (await loginAs('PATIENT')).user.id;
});

afterAll(async () => {
  await db.destroy();
});

const letters = () => Array.from({ length: 6 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');

const noticesFor = (userId: number, type: string) => db('notifications').where({ user_id: userId, type }).orderBy('id', 'desc');

describe('new donor notifications', () => {
  it('a donor sign-up notifies blood bank staff and administrators, not other roles', async () => {
    const n = letters();
    const agent = await anonymousAgent();
    const res = await agent
      .post('/api/auth/register')
      .set('X-CSRF-Token', agent.csrf)
      .send({ roleCode: 'DONOR', fullName: `Signup Donor ${n}`, username: `signup_${n}`, email: `signup_${n}@example.test`, phone: '03001234567', password: 'Secure123' });
    expect(res.status).toBe(201);

    for (const id of [staffId, bbAdminId]) {
      const [latest] = await noticesFor(id, 'NEW_DONOR_SIGNUP');
      expect(latest.title).toBe(`New donor signed up: Signup Donor ${n}`);
      expect(latest.link).toBe('/app/donors');
    }
    expect(await noticesFor(patientId, 'NEW_DONOR_SIGNUP')).toHaveLength(0);
  });

  it('a patient sign-up does not notify staff', async () => {
    const before = (await noticesFor(staffId, 'NEW_DONOR_SIGNUP')).length;
    const n = letters();
    const agent = await anonymousAgent();
    const res = await agent
      .post('/api/auth/register')
      .set('X-CSRF-Token', agent.csrf)
      .send({ roleCode: 'PATIENT', fullName: `Patient ${n}`, username: `patient_${n}`, email: `patient_${n}@example.test`, phone: '03001234567', password: 'Secure123' });
    expect(res.status).toBe(201);
    expect(await noticesFor(staffId, 'NEW_DONOR_SIGNUP')).toHaveLength(before);
  });

  it('saving a donor profile notifies staff with the name, blood group and a link, and shows in the bell', async () => {
    const { agent } = await loginAs('DONOR');
    const res = await agent.post('/api/donors/me').set('X-CSRF-Token', agent.csrf).send({
      fullName: 'Bell Test Donor',
      phone: '03001234567',
      gender: 'Male',
      dateOfBirth: dob,
      weightKg: 70,
      bloodGroup: 'AB-',
      address: '1 Test Street',
      city: 'Multan',
    });
    expect(res.status).toBe(201);
    const donor = res.body.data;

    for (const id of [staffId, bbAdminId]) {
      const [latest] = await noticesFor(id, 'NEW_DONOR');
      expect(latest.title).toBe('New donor registered: Bell Test Donor (AB-)');
      expect(latest.body).toContain(donor.donorCode);
      expect(latest.link).toBe(`/app/donors/${donor.id}`);
    }
    expect(await noticesFor(patientId, 'NEW_DONOR')).toHaveLength(0);

    const bell = await staff.get('/api/notifications');
    expect(bell.status).toBe(200);
    expect(bell.body.unread).toBeGreaterThan(0);
    expect(bell.body.data[0].title).toBe('New donor registered: Bell Test Donor (AB-)');
  });

  it('an edited profile does not send another new-donor notice', async () => {
    const { agent } = await loginAs('DONOR');
    const body = { fullName: 'Edit Donor', phone: '03001234567', gender: 'Female', dateOfBirth: dob, weightKg: 60, bloodGroup: 'B+', address: '2 Test Street', city: 'Lahore' };
    expect((await agent.post('/api/donors/me').set('X-CSRF-Token', agent.csrf).send(body)).status).toBe(201);
    const before = (await noticesFor(staffId, 'NEW_DONOR')).length;
    const upd = await agent.put('/api/donors/me').set('X-CSRF-Token', agent.csrf).send({ ...body, city: 'Karachi' });
    expect(upd.status).toBe(200);
    expect(await noticesFor(staffId, 'NEW_DONOR')).toHaveLength(before);
  });
});

describe('donor list order', () => {
  it('lists the newest donor first', async () => {
    const { agent } = await loginAs('DONOR');
    const res = await agent.post('/api/donors/me').set('X-CSRF-Token', agent.csrf).send({
      fullName: 'Aaaa Newest Donor',
      phone: '03001234567',
      gender: 'Male',
      dateOfBirth: dob,
      weightKg: 70,
      bloodGroup: 'O-',
      address: '3 Test Street',
      city: 'Quetta',
    });
    expect(res.status).toBe(201);
    const list = await staff.get('/api/donors?page=1&pageSize=20');
    expect(list.status).toBe(200);
    expect(list.body.data[0].id).toBe(res.body.data.id);
    expect(list.body.data[0].createdAt).toBeTruthy();
    const ids = list.body.data.map((d: { id: number }) => d.id);
    expect([...ids].sort((a, b) => b - a)).toEqual(ids);
  });
});

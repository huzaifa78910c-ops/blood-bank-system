/**
 * NFR-01: fills the TEMPORARY load-test database with realistic volume.
 * Do not run it by hand: `npm run perf -w server` (scripts/perf.ts) creates the
 * temporary database bbms_tmp_perf, runs this, runs the load test and deletes
 * the database again. It refuses to run unless DB_NAME ends with "_tmp_perf",
 * so the real database is never touched.
 *
 * Creates 5,000 donors, 20,000 donations with units (mixed statuses and
 * expiry dates), 3,000 blood requests and 20 Blood Bank Staff accounts
 * (perf_staff_01..20, password PerfTest123) for the load test.
 */
import { BLOOD_GROUPS, addDays, localToday } from '@bbms/shared';
import { env } from '../src/config/env.js';
import { db } from '../src/db/knex.js';
import { hashPassword } from '../src/lib/password.js';

const DONORS = 5000;
const DONATIONS = 20000;
const REQUESTS = 3000;
const STAFF = 20;
export const PERF_PASSWORD = 'PerfTest123';
const CITIES = ['Lahore', 'Karachi', 'Islamabad', 'Multan', 'Faisalabad', 'Peshawar', 'Quetta', 'Sialkot', 'Gujranwala', 'Hyderabad'];
const FIRST = ['Ali', 'Sara', 'Ahmed', 'Ayesha', 'Bilal', 'Fatima', 'Usman', 'Hina', 'Hamza', 'Zainab', 'Omar', 'Maryam'];
const LAST = ['Khan', 'Ahmed', 'Malik', 'Butt', 'Sheikh', 'Qureshi', 'Raza', 'Iqbal', 'Hussain', 'Chaudhry'];

async function batchInsert(table: string, rows: Record<string, unknown>[], size = 1000) {
  for (let i = 0; i < rows.length; i += size) await db(table).insert(rows.slice(i, i + size));
}

async function main() {
  if (!env.DB_NAME.endsWith('_tmp_perf')) {
    console.error(`Refusing to seed "${env.DB_NAME}". Use npm run perf, which creates and deletes a temporary database for the load test.`);
    process.exit(1);
  }
  const existing = await db('donors').count({ c: '*' }).first();
  if (Number(existing?.c) > 0) {
    console.log('Volume data already present; nothing to do.');
    return db.destroy();
  }
  const t0 = Date.now();
  const today = localToday();
  const hash = await hashPassword(PERF_PASSWORD);

  // Staff for the load test
  const staffRows = Array.from({ length: STAFF }, (_, i) => {
    const n = String(i + 1).padStart(2, '0');
    return { role: 'BB_STAFF', username: `perf_staff_${n}`, email: `perf_staff_${n}@perf.local`, password_hash: hash, full_name: `Perf Staff ${n}`, phone: '03000000000', is_active: true };
  });
  await batchInsert('users', staffRows);
  const staffId = (await db('users').where({ username: 'perf_staff_01' }).first('id')).id;

  // Donor accounts and profiles
  const donorUsers = Array.from({ length: DONORS }, (_, i) => ({
    role: 'DONOR',
    username: `perf_donor_${i}`,
    email: `perf_donor_${i}@perf.local`,
    password_hash: hash,
    full_name: `${FIRST[i % FIRST.length]} ${LAST[(i * 7) % LAST.length]}`,
    phone: `0300${String(1000000 + i).slice(-7)}`,
    is_active: true,
  }));
  await batchInsert('users', donorUsers);
  const userIds: { id: number; username: string }[] = await db('users').where('username', 'like', 'perf_donor_%').select('id', 'username');
  const donorRows = userIds.map((u) => {
    const i = Number(u.username.split('_')[2]);
    const group = BLOOD_GROUPS[i % BLOOD_GROUPS.length]!;
    return {
      user_id: u.id,
      donor_code: `DNR-P${String(i).padStart(6, '0')}`,
      gender: i % 2 ? 'Male' : 'Female',
      date_of_birth: addDays(today, -(365 * (19 + (i % 40)))),
      weight_kg: 50 + (i % 40),
      blood_group: group,
      phone: `0300${String(1000000 + i).slice(-7)}`,
      address: `${i} Main Road`,
      city: CITIES[i % CITIES.length],
      eligibility_status: i % 5 === 0 ? 'Not Eligible' : 'Eligible',
    };
  });
  await batchInsert('donors', donorRows);
  const donors: { id: number; blood_group: string }[] = await db('donors').select('id', 'blood_group');

  // Donations and units over the last 120 days
  const donations = Array.from({ length: DONATIONS }, (_, i) => ({
    donor_id: donors[i % donors.length]!.id,
    donation_date: addDays(today, -(i % 120)),
    volume_ml: 450,
    screening_result: i % 25 === 0 ? 'Failed' : 'Passed',
    screening_notes: i % 25 === 0 ? 'Reactive test' : null,
    recorded_by: staffId,
    screened_by: staffId,
  }));
  await batchInsert('donations', donations);
  const donationRows: { id: number; donor_id: number; donation_date: string; screening_result: string }[] = await db('donations').select('id', 'donor_id', 'donation_date', 'screening_result');
  // Hospitals and requests
  const [hospitalId] = await db('hospitals').insert({ name: 'Perf General Hospital', city: 'Lahore' });
  const statuses = ['Pending', 'Approved', 'Fulfilled', 'Rejected'];
  const requests = Array.from({ length: REQUESTS }, (_, i) => {
    const status = statuses[i % 4]!;
    return {
      request_code: `REQ-P${String(i).padStart(6, '0')}`,
      requester_id: staffId,
      patient_name: `${FIRST[i % FIRST.length]} ${LAST[i % LAST.length]}`,
      hospital_id: hospitalId,
      blood_group: BLOOD_GROUPS[i % 8]!,
      units_requested: 1 + (i % 4),
      units_issued: status === 'Fulfilled' ? 1 + (i % 4) : 0,
      urgency: ['Normal', 'Urgent', 'Critical'][i % 3],
      required_date: addDays(today, i % 10),
      status,
      rejection_reason: status === 'Rejected' ? 'No stock' : null,
    };
  });
  await batchInsert('blood_requests', requests);

  const groupOf = new Map(donors.map((d) => [d.id, d.blood_group]));
  // Issued units point to a request (any fulfilled one is fine for volume testing).
  const issuedFor = (await db('blood_requests').where('status', 'Fulfilled').first('id')).id;
  const units = donationRows.map((d, i) => {
    const expiry = addDays(d.donation_date, 35);
    const status = d.screening_result === 'Failed' ? 'Discarded' : expiry < today ? (i % 3 === 0 ? 'Issued' : 'Expired') : i % 4 === 0 ? 'Issued' : 'Available';
    return {
      unit_code: `PERF-${String(d.id).padStart(7, '0')}`,
      donation_id: d.id,
      blood_group: groupOf.get(d.donor_id),
      collection_date: d.donation_date,
      expiry_date: expiry,
      volume_ml: 450,
      status,
      discard_reason: status === 'Discarded' ? 'Failed screening' : null,
      ...(status === 'Issued' ? { request_id: issuedFor, issued_by: staffId, issued_at: new Date(), issued_to: 'Perf Patient' } : {}),
    };
  });
  await batchInsert('blood_units', units);

  const count = async (t: string) => Number((await db(t).count({ c: '*' }).first())!.c);
  console.log(
    `Seeded ${await count('donors')} donors, ${await count('donations')} donations, ${await count('blood_units')} units, ${await count('blood_requests')} requests in ${((Date.now() - t0) / 1000).toFixed(1)} s.`,
  );
  await db.destroy();
}

void main();

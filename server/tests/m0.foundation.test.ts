/**
 * Milestone 0 tests: API skeleton, seeded reference data, and the database
 * integrity rules that later milestones rely on (unique unit IDs, CHECK
 * constraints, append-only audit log, stock counting only usable units).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { db } from '../src/db/knex.js';
import { env, TEST_DATABASE } from '../src/config/env.js';
import { hashPassword } from '../src/lib/password.js';

const app = createApp();

afterAll(async () => {
  await db.destroy();
});

describe('API skeleton', () => {
  it('GET /api/health reports the database as connected', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'connected' });
  });

  it('unknown API routes return a JSON 404', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
  });

  it('rejects malformed JSON with a 400', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{bad json');
    expect(res.status).toBe(400);
  });
});

describe('schema', () => {
  it('has exactly the 11 tables and nothing else (no views, no migration tables)', async () => {
    const [rows] = await db.raw(`SELECT TABLE_NAME AS name, TABLE_TYPE AS type FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?`, [TEST_DATABASE]);
    const tables = rows.filter((r: any) => r.type === 'BASE TABLE').map((r: any) => r.name);
    const views = rows.filter((r: any) => r.type === 'VIEW');
    const { TABLES } = await import('../src/db/schema.js');
    expect(tables).toHaveLength(11);
    expect([...tables].sort()).toEqual([...TABLES].sort());
    expect(views).toEqual([]);
  });

  it('records the table layout version in settings', async () => {
    const { SCHEMA_VERSION } = await import('../src/db/schema.js');
    expect((await db('settings').where({ setting_key: 'schema_version' }).first()).value).toBe(SCHEMA_VERSION);
  });
});

describe('seeded reference data', () => {
  it('allows exactly the 6 roles (users.role ENUM)', async () => {
    const [[col]] = await db.raw(`SELECT COLUMN_TYPE AS type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'`, [TEST_DATABASE]);
    for (const role of ['BB_ADMIN', 'BB_STAFF', 'DONOR', 'HOSPITAL_STAFF', 'PATIENT', 'SYS_ADMIN']) expect(col.type).toContain(`'${role}'`);
    expect(col.type.match(/'/g)).toHaveLength(12);
  });

  it('seeds a minimum stock level for each of the 8 blood groups (default 5)', async () => {
    const { BLOOD_GROUPS } = await import('@bbms/shared');
    const keys = await db('settings').where('setting_key', 'like', 'min\\_stock\\_%').pluck('setting_key');
    expect([...keys].sort()).toEqual(BLOOD_GROUPS.map((g) => `min_stock_${g}`).sort());
    const { DEFAULT_MIN_STOCK } = await import('../src/lib/settings.js');
    expect(DEFAULT_MIN_STOCK).toBe(5);
  });

  it('serves blood groups and the compatibility chart', async () => {
    const res = await request(app).get('/api/meta/blood-groups');
    expect(res.status).toBe(200);
    const groups = res.body.data as { code: string; canReceiveFrom: string[] }[];
    expect(groups).toHaveLength(8);
    const byCode = Object.fromEntries(groups.map((g) => [g.code, g.canReceiveFrom]));
    expect(byCode['AB+']).toHaveLength(8); // universal recipient
    expect(byCode['O-']).toEqual(['O-']);
    expect(byCode['A+']!.sort()).toEqual(['A+', 'A-', 'O+', 'O-']);
    // O- is a compatible donor for every group (universal donor)
    expect(groups.every((g) => g.canReceiveFrom.includes('O-'))).toBe(true);
    const totalPairs = groups.reduce((n, g) => n + g.canReceiveFrom.length, 0);
    expect(totalPairs).toBe(27);
  });

  it('stores SRS eligibility and session settings', async () => {
    const rows: { setting_key: string; value: string }[] = await db('settings').select();
    const s = Object.fromEntries(rows.map((r) => [r.setting_key, r.value]));
    expect(s).toMatchObject({
      min_donor_age: '18',
      max_donor_age: '60',
      min_donor_weight_kg: '50',
      min_donation_interval_days: '90',
      expiry_alert_days: '7',
      session_idle_minutes: '30',
      max_failed_logins: '5',
      lockout_minutes: '15',
    });
  });

  it('creates the first System Administrator with a bcrypt hash', async () => {
    const admins = await db('users').where({ role: 'SYS_ADMIN', username: env.SEED_ADMIN_USERNAME }).select('username', 'password_hash');
    expect(admins).toHaveLength(1);
    expect(admins[0].password_hash).toMatch(/^\$2[aby]\$12\$/);
    expect(admins[0].password_hash).not.toContain(env.SEED_ADMIN_PASSWORD);
  });

  it('seeding twice does not duplicate anything', async () => {
    const { seedReferenceData } = await import('../src/db/seed.js');
    const usersBefore = (await db('users').count({ n: '*' }))[0]!.n;
    const settingsBefore = (await db('settings').count({ n: '*' }))[0]!.n;
    await seedReferenceData(db);
    expect((await db('settings').count({ n: '*' }))[0]!.n).toBe(settingsBefore);
    expect((await db('users').count({ n: '*' }))[0]!.n).toBe(usersBefore);
  });
});

describe('database integrity rules', () => {
  let ids: { donorUser: number; donor: number; donation: number };

  beforeAll(async () => {
    const admin = await db('users').first();
    const [donorUser] = await db('users').insert({
      role: 'DONOR',
      username: 'integrity_donor',
      email: 'integrity_donor@example.test',
      // A real bcrypt hash, so the NFR-02 "every password is bcrypt" test passes in any file order.
      password_hash: await hashPassword('Passw0rd!x'),
      full_name: 'Integrity Donor',
    });
    const [donor] = await db('donors').insert({
      user_id: donorUser,
      donor_code: 'DN-TEST-1',
      gender: 'Male',
      date_of_birth: '1995-01-01',
      weight_kg: 70,
      blood_group: 'O+',
      phone: '03000000000',
      address: 'Test address',
      city: 'Lahore',
    });
    const [donation] = await db('donations').insert({
      donor_id: donor,
      donation_date: '2026-12-01',
      volume_ml: 450,
      screening_result: 'Passed',
      recorded_by: admin.id,
      screened_by: admin.id,
    });
    ids = { donorUser: donorUser!, donor: donor!, donation: donation! };
  });

  const unit = (overrides: Record<string, unknown> = {}) => ({
    unit_code: 'U-0001',
    donation_id: ids.donation,
    blood_group: 'O+',
    collection_date: '2026-12-01',
    expiry_date: '2027-01-05',
    volume_ml: 450,
    status: 'Available',
    ...overrides,
  });

  it('rejects a duplicate unit ID at database level', async () => {
    const admin = await db('users').first();
    const [secondDonation] = await db('donations').insert({
      donor_id: ids.donor,
      donation_date: '2026-12-02',
      volume_ml: 450,
      screening_result: 'Passed',
      recorded_by: admin.id,
      screened_by: admin.id,
    });
    await db('blood_units').insert(unit());
    await expect(db('blood_units').insert(unit({ donation_id: secondDonation }))).rejects.toThrow(
      /Duplicate entry 'U-0001'/,
    );
  });

  it('rejects an expiry date that is not after the collection date', async () => {
    await expect(
      db('blood_units').insert(unit({ unit_code: 'U-BAD-DATES', expiry_date: '2026-11-30' })),
    ).rejects.toThrow(/chk_unit_dates/);
  });

  it('rejects a discarded unit without a reason', async () => {
    await expect(db('blood_units').where({ unit_code: 'U-0001' }).update({ status: 'Discarded' })).rejects.toThrow(
      /chk_unit_discard_reason/,
    );
  });

  it('rejects an invalid blood group value', async () => {
    await expect(db('blood_units').insert(unit({ unit_code: 'U-BAD-GROUP', blood_group: 'C+' }))).rejects.toThrow(/blood_group/);
  });

  it('rejects an Issued unit that is not linked to a request', async () => {
    await expect(db('blood_units').where({ unit_code: 'U-0001' }).update({ status: 'Issued' })).rejects.toThrow(/chk_unit_issue/);
  });

  it('rejects a Hospital Staff account without a hospital', async () => {
    await expect(
      db('users').insert({ role: 'HOSPITAL_STAFF', username: 'hs_no_hospital', email: 'hs_no_hospital@example.test', password_hash: 'x', full_name: 'No Hospital' }),
    ).rejects.toThrow(/chk_user_hospital/);
  });

  it('rejects requests for zero units and rejections without a reason', async () => {
    const hospitalId = (await db('hospitals').insert({ name: 'Integrity Hospital', city: 'Lahore' }))[0];
    const base = {
      request_code: 'RQ-T1',
      requester_id: ids.donorUser,
      patient_name: 'Patient',
      hospital_id: hospitalId,
      blood_group: 'O+',
      units_requested: 0,
      urgency: 'Normal',
      required_date: '2026-12-20',
    };
    await expect(db('blood_requests').insert(base)).rejects.toThrow(/chk_request_units/);
    await expect(
      db('blood_requests').insert({ ...base, request_code: 'RQ-T2', units_requested: 1, status: 'Rejected' }),
    ).rejects.toThrow(/chk_request_rejection_reason/);
  });

  it('keeps the audit log append-only', async () => {
    const [id] = await db('audit_logs').insert({ action: 'TEST', entity_type: 'test' });
    await expect(db('audit_logs').where({ id }).update({ action: 'CHANGED' })).rejects.toThrow(/append-only/);
    await expect(db('audit_logs').where({ id }).del()).rejects.toThrow(/append-only/);
  });

  it('stock counts only Available, unexpired units', async () => {
    const admin = await db('users').first();
    const { compatibleStock } = await import('../src/modules/requests/availability.service.js');
    // Other test files may add units too, so compare against the count before this test's inserts.
    const countFor = async (group: 'O+') => (await compatibleStock(group)).find((g) => g.bloodGroup === group)!.availableUnits;
    const before = await countFor('O+');
    const expected = Number(
      (
        await db('blood_units as u')
          .where({ 'u.blood_group': 'O+', 'u.status': 'Available' })
          .where('u.expiry_date', '>=', db.raw('CURRENT_DATE()'))
          .count({ c: '*' })
          .first()
      )!.c,
    );
    expect(before).toBe(expected);
    const makeDonation = async () =>
      (
        await db('donations').insert({
          donor_id: ids.donor,
              donation_date: '2026-10-01',
          volume_ml: 450,
          screening_result: 'Passed',
          recorded_by: admin.id,
          screened_by: admin.id,
        })
      )[0];
    // Past its expiry date but still marked Available (expiry job not run yet)
    await db('blood_units').insert(
      unit({
        unit_code: 'U-OLD',
        donation_id: await makeDonation(),
        collection_date: '2020-01-01',
        expiry_date: '2020-02-05',
      }),
    );
    // Issued unit must not count either
    const hospitalId = (await db('hospitals').insert({ name: 'Integrity Hospital 2', city: 'Lahore' }))[0];
    const [requestId] = await db('blood_requests').insert({
      request_code: 'RQ-T3', requester_id: ids.donorUser, patient_name: 'Patient', hospital_id: hospitalId, blood_group: 'O+', units_requested: 1, urgency: 'Normal', required_date: '2026-12-20',
    });
    await db('blood_units').insert(unit({ unit_code: 'U-ISSUED', donation_id: await makeDonation(), status: 'Issued', request_id: requestId }));

    // Neither the expired-but-Available unit nor the Issued unit is counted.
    expect(await countFor('O+')).toBe(before);
  });
});

describe('one database only', () => {
  it('tests run in the temporary database, never the real one', async () => {
    expect(TEST_DATABASE).toBe(`${env.DB_NAME}_tmp_test`);
    const [[row]] = await db.raw('SELECT DATABASE() AS name');
    expect(row.name).toBe(TEST_DATABASE);
  });

  it('refuses to create or delete anything except a temporary database', async () => {
    const { createScratchDatabase, dropScratchDatabase } = await import('../src/lib/scratchDb.js');
    await expect(dropScratchDatabase(env.DB_NAME)).rejects.toThrow(/Refusing/);
    await expect(createScratchDatabase(env.DB_NAME)).rejects.toThrow(/Refusing/);
    await expect(dropScratchDatabase('mysql')).rejects.toThrow(/Refusing/);
    await expect(dropScratchDatabase(`${env.DB_NAME}_tmp_x; DROP DATABASE ${env.DB_NAME}`)).rejects.toThrow(/Refusing/);
  });
});


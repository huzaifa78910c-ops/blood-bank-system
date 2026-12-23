/**
 * Demo data (`npm run db:demo`): the sample data set must obey the same rules
 * the API enforces. It is built inside a transaction that is rolled back at the
 * end, so the other test files never see these rows.
 */
import { describe, expect, it } from 'vitest';
import { COMPATIBLE_DONORS, localToday, type BloodGroup } from '@bbms/shared';
import { db } from '../src/db/knex.js';
import { buildDemoData } from '../src/db/demo-data.js';

class Rollback extends Error {}

describe('demo data set', () => {
  it('fills every table and keeps stock, eligibility and requests consistent', async () => {
    const today = localToday();
    const checks: Record<string, unknown> = {};
    await db
      .transaction(async (trx) => {
        // Other test files leave rows behind; only the demo rows (ids above these) are checked.
        const maxId = async (table: string) => Number((await trx(table).max({ m: 'id' }))[0]!.m ?? 0);
        const before = { donations: await maxId('donations'), units: await maxId('blood_units'), requests: await maxId('blood_requests'), donors: await maxId('donors'), notifications: await maxId('notifications') };
        await buildDemoData(trx, 'x'.repeat(60));
        const count = async (table: string) => Number((await trx(table).count({ n: '*' }))[0]!.n);
        const { TABLES } = await import('../src/db/schema.js');
        for (const t of TABLES) checks[`count:${t}`] = await count(t);
        // 90-day rule between any two donations of the same donor.
        checks.tooSoon = (await trx.raw(`SELECT COUNT(*) n FROM donations a JOIN donations b ON a.donor_id = b.donor_id AND b.donation_date > a.donation_date AND DATEDIFF(b.donation_date, a.donation_date) < 90 WHERE a.id > ?`, [before.donations]))[0][0].n;
        // Units issued only while they were in date, and every issued unit names its request, staff and time.
        checks.badIssue = (await trx.raw(`SELECT COUNT(*) n FROM blood_units u WHERE u.request_id > ? AND (u.status <> 'Issued' OR u.collection_date > ? OR u.issued_by IS NULL OR u.issued_at IS NULL OR u.issued_to IS NULL)`, [before.requests, today]))[0][0].n;
        // Units issued only to compatible requests.
        const pairs: { recipient: BloodGroup; donor: BloodGroup }[] = (await trx.raw(`SELECT r.blood_group recipient, u.blood_group donor FROM blood_units u JOIN blood_requests r ON r.id = u.request_id WHERE r.id > ?`, [before.requests]))[0];
        checks.incompatible = pairs.filter((p) => !COMPATIBLE_DONORS[p.recipient].includes(p.donor)).length;
        checks.issuedMismatch = (await trx.raw(`SELECT COUNT(*) n FROM blood_requests r WHERE r.units_issued <> (SELECT COUNT(*) FROM blood_units u WHERE u.request_id = r.id) AND r.id > ?`, [before.requests]))[0][0].n;
        // Every alerted donor row belongs to an alert, and the alert number is its first row.
        checks.alertsWithoutNumber = await trx('notifications').where('type', 'DONOR_ALERT').whereNull('alert_id').count({ n: '*' }).then((r) => Number(r[0]!.n));
        checks.alerts = await trx('notifications').where('type', 'DONOR_ALERT').where('id', '>', before.notifications).countDistinct({ n: 'alert_id' }).then((r) => Number(r[0]!.n));
        // Each unit and request has a status history in the audit log.
        checks.unitsWithoutHistory = (await trx.raw(`SELECT COUNT(*) n FROM blood_units u WHERE u.id > ? AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.entity_type = 'blood_unit' AND a.entity_id = u.id)`, [before.units]))[0][0].n;
        checks.requestsWithoutHistory = (await trx.raw(`SELECT COUNT(*) n FROM blood_requests r WHERE r.id > ? AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.entity_type = 'blood_request' AND a.entity_id = r.id)`, [before.requests]))[0][0].n;
        checks.availableButExpired = await trx('blood_units').where('id', '>', before.units).where('status', 'Available').where('expiry_date', '<', today).count({ n: '*' }).then((r) => Number(r[0]!.n));
        checks.campDateMismatch = (await trx.raw(`SELECT COUNT(*) n FROM donations d JOIN donation_camps c ON c.id = d.camp_id WHERE d.id > ? AND (d.donation_date <> c.camp_date OR c.status = 'Cancelled')`, [before.donations]))[0][0].n;
        checks.unitStatuses = (await trx('blood_units').where('id', '>', before.units).distinct('status')).map((r: { status: string }) => r.status).sort();
        checks.requestStatuses = (await trx('blood_requests').where('id', '>', before.requests).distinct('status')).map((r: { status: string }) => r.status).sort();
        checks.eligibility = (await trx('donors').where('id', '>', before.donors).distinct('eligibility_status')).map((r: { eligibility_status: string }) => r.eligibility_status).sort();
        checks.flagged = await trx('donors').where('id', '>', before.donors).where('screening_flagged', true).count({ n: '*' }).then((r) => Number(r[0]!.n));
        checks.future = (await trx.raw(`SELECT (SELECT COUNT(*) FROM audit_logs WHERE created_at > NOW()) + (SELECT COUNT(*) FROM notifications WHERE created_at > NOW()) n`))[0][0].n;
        throw new Rollback();
      })
      .catch((err) => {
        if (!(err instanceof Rollback)) throw err;
      });

    for (const [key, value] of Object.entries(checks)) if (key.startsWith('count:')) expect(value, key).toBeGreaterThan(0);
    expect(Number(checks.tooSoon)).toBe(0);
    expect(Number(checks.badIssue)).toBe(0);
    expect(Number(checks.incompatible)).toBe(0);
    expect(Number(checks.issuedMismatch)).toBe(0);
    expect(checks.alertsWithoutNumber).toBe(0);
    expect(checks.alerts).toBe(3);
    expect(Number(checks.unitsWithoutHistory)).toBe(0);
    expect(Number(checks.requestsWithoutHistory)).toBe(0);
    expect(checks.availableButExpired).toBe(0);
    expect(Number(checks.campDateMismatch)).toBe(0);
    expect(checks.unitStatuses).toEqual(['Available', 'Discarded', 'Expired', 'Issued']);
    expect(checks.requestStatuses).toEqual(['Approved', 'Fulfilled', 'Pending', 'Rejected']);
    expect(checks.eligibility).toEqual(['Eligible', 'Not Eligible']);
    expect(checks.flagged).toBe(1);
    expect(Number(checks.future)).toBe(0);
    // Rolled back: nothing left behind for the other tests.
    expect(await db('users').where({ username: 'bb.admin' }).first()).toBeUndefined();
  });
});

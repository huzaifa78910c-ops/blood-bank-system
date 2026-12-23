/**
 * Milestone 7 non-functional checks that can be automated:
 *   NFR-02 HTTPS with TLS 1.3 only, bcrypt for every stored password,
 *          security headers, and a role x endpoint sweep: personal data
 *          (donors, patients, requests, users, audit) only for authorised roles.
 *   NFR-05 every stock and request change writes an audit entry with user and time.
 *   NFR-01 the main search and stock queries answer within 3 s (single user).
 */
import https from 'node:https';
import tls from 'node:tls';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import selfsigned from 'selfsigned';
import request from 'supertest';
import { ROLES, addDays, localToday, type RoleCode } from '@bbms/shared';
import { db } from '../src/db/knex.js';
import { createWebServer } from '../src/lib/httpServer.js';
import { anonymousAgent, app, ensureHospital, loginAs, type Agent, unitStatusRows } from './helpers.js';

const TODAY = localToday();
const ALL = Object.values(ROLES) as RoleCode[];
const agents = {} as Record<RoleCode, Agent>;
const userIds = {} as Record<RoleCode, number>;
let anon: Agent;

beforeAll(async () => {
  for (const role of ALL) {
    const { agent, user } = await loginAs(role);
    agents[role] = agent;
    userIds[role] = user.id;
  }
  anon = await anonymousAgent();
});

afterAll(async () => {
  await db.destroy();
});

describe('NFR-02 HTTPS with TLS 1.3 only', () => {
  let server: ReturnType<typeof createWebServer>;
  let port: number;
  let ca: string;

  beforeAll(async () => {
    const pems = await selfsigned.generate([{ name: 'commonName', value: 'localhost' }], { keySize: 2048, extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }] }] });
    ca = pems.cert;
    server = createWebServer(app, { cert: pems.cert, key: pems.private });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const connect = (opts: tls.ConnectionOptions) =>
    new Promise<string>((resolve, reject) => {
      const socket = tls.connect({ host: '127.0.0.1', port, servername: 'localhost', ca, ...opts }, () => {
        const protocol = socket.getProtocol() ?? '';
        socket.end();
        resolve(protocol);
      });
      socket.on('error', reject);
    });

  it('accepts TLS 1.3', async () => {
    expect(await connect({})).toBe('TLSv1.3');
  });

  it('refuses TLS 1.2 and older', async () => {
    await expect(connect({ maxVersion: 'TLSv1.2' })).rejects.toThrow();
    await expect(connect({ minVersion: 'TLSv1', maxVersion: 'TLSv1.1' })).rejects.toThrow();
  });

  it('serves the API over HTTPS with HSTS', async () => {
    const { status, headers } = await new Promise<{ status: number; headers: Record<string, unknown> }>((resolve, reject) => {
      const r = https.get({ host: '127.0.0.1', port, servername: 'localhost', path: '/api/health', ca }, (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
      });
      r.on('error', reject);
    });
    expect(status).toBe(200);
    expect(String(headers['strict-transport-security'])).toMatch(/max-age=/);
  });
});

describe('NFR-02 passwords and headers', () => {
  it('stores every password as a bcrypt hash (cost 12)', async () => {
    const hashes: string[] = await db('users').pluck('password_hash');
    expect(hashes.length).toBeGreaterThan(5);
    for (const h of hashes) expect(h).toMatch(/^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/);
  });

  it('sends security headers and keeps personal data out of caches', async () => {
    const res = await agents.BB_STAFF.get('/api/donors');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-frame-options']).toBeDefined();
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-powered-by']).toBeUndefined();
    const cookie = (await request(app).get('/api/auth/csrf')).headers['set-cookie'];
    expect(String(cookie)).toMatch(/HttpOnly/i);
    expect(String(cookie)).toMatch(/SameSite=Strict/i);
  });
});

describe('NFR-02 role x endpoint sweep (data visible only to authorised roles)', () => {
  const STAFF: RoleCode[] = ['BB_STAFF', 'BB_ADMIN'];
  const REQUESTERS: RoleCode[] = ['PATIENT', 'HOSPITAL_STAFF'];
  const matrix: [string, RoleCode[]][] = [
    ['/api/users', ['SYS_ADMIN']],
    ['/api/audit-logs', ['SYS_ADMIN']],
    ['/api/settings', ['SYS_ADMIN']],
    ['/api/hospitals/all', ['SYS_ADMIN']],
    ['/api/donors', STAFF],
    ['/api/donations', STAFF],
    ['/api/inventory/summary', STAFF],
    ['/api/inventory/units', STAFF],
    ['/api/inventory/expiry-alerts', STAFF],
    ['/api/requests', STAFF],
    ['/api/requests/mine', REQUESTERS],
    ['/api/donor-alerts', STAFF],
    ['/api/donor-alerts/candidates?bloodGroup=O%2B', STAFF],
    ['/api/donor-alerts/mine', ['DONOR']],
    ['/api/donors/me/donations', ['DONOR']],
    ['/api/reports/types', ['BB_ADMIN']],
    [`/api/reports/stock?from=${addDays(TODAY, -7)}&to=${TODAY}`, ['BB_ADMIN']],
    ['/api/camps', STAFF],
    ['/api/camps/suggestions', ['BB_ADMIN']],
    ['/api/availability?bloodGroup=A%2B&units=1', ALL],
    ['/api/notifications', ALL],
  ];

  for (const [url, allowed] of matrix) {
    it(`${url}: ${allowed.length === ALL.length ? 'every signed-in role' : allowed.join(', ')}`, async () => {
      expect((await anon.get(url)).status).toBe(401);
      for (const role of ALL) {
        const status = (await agents[role].get(url)).status;
        if (allowed.includes(role)) expect([200, 404], `${role} ${url}`).toContain(status);
        else expect(status, `${role} ${url}`).toBe(403);
      }
    });
  }

  it("a requester cannot open someone else's request (404, no data leak)", async () => {
    const hospitalId = await ensureHospital();
    const created = await agents.PATIENT.post('/api/requests').set('X-CSRF-Token', agents.PATIENT.csrf).send({
      patientName: 'Private Person',
      hospitalId,
      bloodGroup: 'A+',
      unitsRequested: 1,
      urgency: 'Normal',
      requiredDate: addDays(TODAY, 1),
    });
    expect(created.status).toBe(201);
    const { agent: otherPatient } = await loginAs('PATIENT');
    const res = await otherPatient.get(`/api/requests/${created.body.data.id}`);
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain('Private Person');
    expect((await agents.DONOR.get(`/api/requests/${created.body.data.id}`)).status).toBe(404);
  });

  it('every denied attempt is written to the audit log', async () => {
    await agents.DONOR.get('/api/users');
    const row = await db('audit_logs').where({ action: 'ACCESS_DENIED', user_id: userIds.DONOR }).orderBy('id', 'desc').first();
    expect(row).toBeTruthy();
  });
});

describe('NFR-05 audit of stock and request changes', () => {
  it('donation, discard, request, approve and issue each log the user and time', async () => {
    const staff = agents.BB_STAFF;
    const send = (a: Agent, url: string, body: object = {}) => a.post(url).set('X-CSRF-Token', a.csrf).send(body);
    const newDonor = async (fullName: string, bloodGroup: string) => {
      const { agent: donorAgent } = await loginAs('DONOR');
      const res = await send(donorAgent, '/api/donors/me', {
        fullName,
        phone: '03001234567',
        gender: 'Male',
        dateOfBirth: '1990-01-01',
        weightKg: 70,
        bloodGroup,
        address: '1 Audit Road',
        city: 'Lahore',
      });
      expect(res.status).toBe(201);
      return res.body.data.id as number;
    };
    const stamp = Date.now().toString(36).toUpperCase();
    const donation = await send(staff, '/api/donations', { donorId: await newDonor('Audit Donor', 'AB+'), bloodGroup: 'AB+', donationDate: TODAY, volumeMl: 450, unitCode: `NFR5-${stamp}`, screeningResult: 'Passed' });
    expect(donation.status).toBe(201);
    // a second unit is discarded, so the discard is audited too
    const second = await send(staff, '/api/donations', { donorId: await newDonor('Audit Second', 'O+'), bloodGroup: 'O+', donationDate: TODAY, volumeMl: 450, unitCode: `NFR5D-${stamp}`, screeningResult: 'Passed' });
    expect(second.status).toBe(201);
    expect((await send(staff, `/api/inventory/units/${second.body.data.unitId}/discard`, { reason: 'Bag damaged in storage' })).status).toBe(200);
    const hospitalId = await ensureHospital();
    const req = await send(agents.HOSPITAL_STAFF, '/api/requests', { patientName: 'Audit Patient', hospitalId, bloodGroup: 'AB+', unitsRequested: 1, urgency: 'Normal', requiredDate: TODAY });
    expect(req.status).toBe(201);
    expect((await send(staff, `/api/requests/${req.body.data.id}/approve`)).status).toBe(200);
    expect((await send(staff, `/api/requests/${req.body.data.id}/issue`, { units: 1, recipientName: 'Audit Patient' })).status).toBe(200);

    const since = new Date(Date.now() - 60_000);
    const rows = await db('audit_logs').where('created_at', '>=', since).whereIn('action', ['DONATION_RECORDED', 'UNIT_DISCARDED', 'REQUEST_CREATED', 'REQUEST_APPROVED', 'BLOOD_ISSUED']).select('action', 'user_id', 'created_at');
    const actions = new Set(rows.map((r: any) => r.action));
    for (const a of ['DONATION_RECORDED', 'UNIT_DISCARDED', 'REQUEST_CREATED', 'REQUEST_APPROVED', 'BLOOD_ISSUED']) expect(actions, a).toContain(a);
    for (const r of rows) {
      expect(r.user_id).not.toBeNull();
      expect(r.created_at).toBeInstanceOf(Date);
    }
    // Issue takes the compatible unit with the earliest expiry (FR-09), which may be an older
    // unit from another test, so read the issued unit code from the audit entry.
    const issued = await db('audit_logs').where({ action: 'BLOOD_ISSUED', entity_id: req.body.data.id }).first('new_values');
    const nv = typeof issued.new_values === 'string' ? JSON.parse(issued.new_values) : issued.new_values;
    const unit = await db('blood_units').where({ unit_code: nv.unitCodes[0] }).first('id', 'status');
    expect(unit.status).toBe('Issued');
    for (const [unitId, status] of [[unit.id, 'Issued'], [second.body.data.unitId, 'Discarded']] as const) {
      const hist = await unitStatusRows(unitId, status).orderBy('id', 'desc').first();
      expect(hist.user_id, status).toBe(userIds.BB_STAFF);
    }
  });
});

describe('NFR-01 single-user response times', () => {
  it('search and stock queries answer within 3 seconds', async () => {
    for (const url of ['/api/inventory/summary', '/api/availability?bloodGroup=O-&units=2', '/api/donors?search=a', '/api/requests?status=Pending', '/api/donations', '/api/inventory/units']) {
      const t = performance.now();
      const res = await agents.BB_ADMIN.get(url);
      expect(res.status).toBe(200);
      expect(performance.now() - t, url).toBeLessThan(3000);
    }
  });
});

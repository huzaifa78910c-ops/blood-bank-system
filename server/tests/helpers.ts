/**
 * Test helpers: create users directly in the test database and sign in
 * through the real API (with CSRF token), returning a cookie-keeping agent.
 */
import request from 'supertest';
import type { RoleCode } from '@bbms/shared';
import { createApp } from '../src/app.js';
import { db } from '../src/db/knex.js';
import { hashPassword } from '../src/lib/password.js';

export const app = createApp();
export const PASSWORD = 'Passw0rd!x';

let counter = 0;
let cachedHash: string | null = null;

export async function createUser(
  role: RoleCode,
  opts: { active?: boolean; verified?: boolean; username?: string; email?: string; password?: string; hospitalId?: number } = {},
) {
  counter += 1;
  const stamp = `${Date.now().toString(36)}${counter}`;
  const username = opts.username ?? `${role.toLowerCase()}_${stamp}`;
  const email = opts.email ?? `${username}@example.test`;
  const hash = opts.password ? await hashPassword(opts.password) : (cachedHash ??= await hashPassword(PASSWORD));
  const hospitalId = role === 'HOSPITAL_STAFF' ? (opts.hospitalId ?? (await ensureHospital())) : null;
  const [id] = await db('users').insert({
    role,
    username,
    email,
    password_hash: hash,
    full_name: `Test ${role}`,
    phone: '03001234567',
    is_active: opts.active ?? true,
    hospital_id: hospitalId,
  });
  return { id: id!, username, email, password: opts.password ?? PASSWORD };
}

export async function ensureHospital(name = 'City General Hospital') {
  const existing = await db('hospitals').where({ name }).first();
  if (existing) return existing.id as number;
  const [id] = await db('hospitals').insert({ name, city: 'Lahore' });
  return id!;
}

export type Agent = ReturnType<typeof request.agent> & { csrf: string };

/** A fresh browser-like agent holding a CSRF token for its session. */
export async function anonymousAgent(): Promise<Agent> {
  const agent = request.agent(app) as Agent;
  const res = await agent.get('/api/auth/csrf');
  agent.csrf = res.body.csrfToken;
  return agent;
}

export async function loginAgent(identifier: string, password = PASSWORD): Promise<Agent> {
  const agent = await anonymousAgent();
  const res = await agent.post('/api/auth/login').set('X-CSRF-Token', agent.csrf).send({ identifier, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  agent.csrf = res.body.csrfToken;
  return agent;
}

export async function loginAs(role: RoleCode) {
  const user = await createUser(role);
  return { user, agent: await loginAgent(user.username) };
}

/** Audit rows that moved a blood unit to the given status (the unit's status history). */
export function unitStatusRows(unitId: number | number[], toStatus: string) {
  const ids = (Array.isArray(unitId) ? unitId : [unitId]).map(String);
  return db('audit_logs')
    .where('entity_type', 'blood_unit')
    .whereIn('entity_id', ids)
    .whereRaw("JSON_UNQUOTE(JSON_EXTRACT(new_values, '$.status')) = ?", [toStatus]);
}

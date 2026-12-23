/**
 * SQL for user accounts. Used by the auth module (login, registration)
 * and the users module (System Administrator management, UC-09).
 */
import type { Knex } from 'knex';
import { ROLE_LABELS, type RoleCode, type SessionUser } from '@bbms/shared';
import { db } from '../../db/knex.js';

export interface UserRow {
  id: number;
  role: RoleCode;
  username: string;
  email: string;
  password_hash: string;
  full_name: string;
  phone: string | null;
  is_active: number | boolean;
  failed_login_count: number;
  locked_until: Date | null;
  last_login_at: Date | null;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
  hospital_id: number | null;
  hospital_name: string | null;
  designation: string | null;
}

function baseQuery(executor: Knex | Knex.Transaction = db) {
  return executor('users as u')
    .leftJoin('hospitals as h', 'h.id', 'u.hospital_id')
    .select('u.*', 'h.name as hospital_name');
}

export function toSessionUser(row: UserRow): SessionUser {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    fullName: row.full_name,
    phone: row.phone,
    role: row.role,
    roleLabel: ROLE_LABELS[row.role],
    hospitalId: row.hospital_id ?? null,
  };
}

/** Public view of a user for the admin screens (never includes the hash). */
export function toAdminUser(row: UserRow) {
  const now = Date.now();
  return {
    ...toSessionUser(row),
    hospitalName: row.hospital_name,
    designation: row.designation,
    isActive: Boolean(row.is_active),
    emailVerified: true, // email verification was removed (UC-01 deviation)
    lockedUntil: row.locked_until && row.locked_until.getTime() > now ? row.locked_until : null,
    failedLoginCount: row.failed_login_count,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export async function findUserById(id: number, executor?: Knex | Knex.Transaction): Promise<UserRow | undefined> {
  return baseQuery(executor).where('u.id', id).first();
}

/** Login lookup by username or email; soft-deleted accounts are excluded. */
export async function findUserForLogin(identifier: string): Promise<UserRow | undefined> {
  const value = identifier.trim();
  return baseQuery()
    .whereNull('u.deleted_at')
    .andWhere((q) => void q.where('u.username', value).orWhere('u.email', value.toLowerCase()))
    .first();
}

export async function findActiveSessionUser(id: number): Promise<SessionUser | null> {
  const row = await baseQuery().where('u.id', id).where('u.is_active', true).whereNull('u.deleted_at').first();
  return row ? toSessionUser(row) : null;
}

/** Which of username / email are already taken (including soft-deleted accounts). */
export async function findTakenIdentity(
  username: string | undefined,
  email: string | undefined,
  excludeUserId?: number,
  executor: Knex | Knex.Transaction = db,
): Promise<{ username: boolean; email: boolean }> {
  const q = executor('users').select('username', 'email');
  q.where((w) => {
    if (username) w.orWhere('username', username);
    if (email) w.orWhere('email', email);
  });
  if (excludeUserId) q.whereNot('id', excludeUserId);
  const rows: { username: string; email: string }[] = await q;
  return {
    username: !!username && rows.some((r) => r.username.toLowerCase() === username.toLowerCase()),
    email: !!email && rows.some((r) => r.email.toLowerCase() === email.toLowerCase()),
  };
}

/** Number of active, not deleted System Administrators other than `exceptUserId`. */
export async function countOtherActiveSysAdmins(exceptUserId: number, executor: Knex | Knex.Transaction = db) {
  const row = await executor('users as u')
    .where('u.role', 'SYS_ADMIN')
    .where('u.is_active', true)
    .whereNull('u.deleted_at')
    .whereNot('u.id', exceptUserId)
    .count({ n: '*' })
    .first();
  return Number(row?.n ?? 0);
}

export interface UserListFilter {
  search?: string;
  role?: RoleCode;
  status?: 'active' | 'inactive' | 'locked' | 'unverified' | 'deleted';
  page: number;
  pageSize: number;
}

export async function listUsers(f: UserListFilter) {
  const q = baseQuery();
  if (f.status === 'deleted') q.whereNotNull('u.deleted_at');
  else q.whereNull('u.deleted_at');
  if (f.status === 'active') q.where('u.is_active', true);
  if (f.status === 'inactive') q.where('u.is_active', false);
  if (f.status === 'locked') q.where('u.locked_until', '>', new Date());
  if (f.role) q.where('u.role', f.role);
  if (f.search) {
    const like = `%${f.search.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    q.where((w) => void w.where('u.username', 'like', like).orWhere('u.email', 'like', like).orWhere('u.full_name', 'like', like));
  }
  const countRow = await q.clone().clearSelect().clearOrder().count({ n: 'u.id' }).first();
  const rows: UserRow[] = await q
    .orderBy('u.created_at', 'desc')
    .orderBy('u.id', 'desc')
    .limit(f.pageSize)
    .offset((f.page - 1) * f.pageSize);
  return { total: Number(countRow?.n ?? 0), rows };
}

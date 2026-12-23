/**
 * UC-09 / FR-17: System Administrator manages users and roles.
 * Every change is validated, saved in a transaction and written to the
 * audit log. The last active System Administrator can never be
 * deactivated, deleted or moved to another role (UC-09 3a).
 */
import type { Request } from 'express';
import type { CreateUserInput, RoleCode, UpdateUserInput } from '@bbms/shared';
import { db } from '../../db/knex.js';
import { AppError } from '../../lib/errors.js';
import { hashPassword } from '../../lib/password.js';
import { recordAudit } from '../../lib/audit.js';
import { MemorySessionStore } from '../../middleware/session.js';
import { assertIdentityFree } from '../auth/auth.service.js';
import {
  countOtherActiveSysAdmins,
  findUserById,
  listUsers,
  toAdminUser,
  type UserListFilter,
  type UserRow,
} from './users.repository.js';

async function getOrThrow(id: number): Promise<UserRow> {
  const user = await findUserById(id);
  if (!user) throw AppError.notFound('User not found.');
  return user;
}

const isLiveSysAdmin = (u: UserRow) => u.role === 'SYS_ADMIN' && Boolean(u.is_active) && !u.deleted_at;

async function assertNotLastAdmin(user: UserRow, action: string) {
  if (isLiveSysAdmin(user) && (await countOtherActiveSysAdmins(user.id)) === 0) {
    throw AppError.conflict(`You cannot ${action} the last active System Administrator account.`);
  }
}

async function assertHospital(hospitalId?: number | null) {
  if (!hospitalId) return;
  const h = await db('hospitals').where({ id: hospitalId }).first();
  if (!h) throw AppError.badRequest('Unknown hospital.', [{ field: 'hospitalId', message: 'Unknown hospital' }]);
}

export async function list(filter: UserListFilter) {
  const { total, rows } = await listUsers(filter);
  return { data: rows.map(toAdminUser), total, page: filter.page, pageSize: filter.pageSize };
}

export async function get(id: number) {
  return toAdminUser(await getOrThrow(id));
}

export async function create(input: CreateUserInput, req: Request) {
  await assertIdentityFree(input.username, input.email);
  await assertHospital(input.hospitalId);
  const passwordHash = await hashPassword(input.password);

  const id = await db.transaction(async (trx) => {
    const [newId] = await trx('users').insert({
      role: input.roleCode,
      username: input.username,
      email: input.email,
      password_hash: passwordHash,
      full_name: input.fullName,
      phone: input.phone ?? null,
      is_active: true,
      hospital_id: input.roleCode === 'HOSPITAL_STAFF' ? input.hospitalId : null,
      designation: input.roleCode === 'HOSPITAL_STAFF' ? input.designation || null : null,
    });
    await recordAudit(
      {
        req,
        action: 'USER_CREATED',
        entityType: 'user',
        entityId: newId!,
        newValues: { username: input.username, email: input.email, role: input.roleCode, fullName: input.fullName },
      },
      trx,
    );
    return newId!;
  });
  return get(id);
}

export async function update(id: number, input: UpdateUserInput, req: Request) {
  const user = await getOrThrow(id);
  if (user.deleted_at) throw AppError.conflict('This account has been deleted and cannot be edited.');
  if (input.email && input.email !== user.email) await assertIdentityFree(undefined, input.email, id);

  const newRole: RoleCode = input.roleCode ?? user.role;
  if (input.roleCode && input.roleCode !== user.role) {
    if (user.role === 'SYS_ADMIN') await assertNotLastAdmin(user, 'change the role of');
    if (id === req.user!.id) throw AppError.conflict('You cannot change your own role.');
  }
  const hospitalId = input.hospitalId !== undefined ? input.hospitalId : user.hospital_id;
  if (newRole === 'HOSPITAL_STAFF' && !hospitalId) {
    throw AppError.badRequest('Choose the hospital for a Hospital Staff account.', [{ field: 'hospitalId', message: 'Choose the hospital' }]);
  }
  await assertHospital(hospitalId);

  const before = toAdminUser(user);
  await db.transaction(async (trx) => {
    const changes: Record<string, unknown> = {};
    if (input.fullName !== undefined) changes.full_name = input.fullName;
    if (input.email !== undefined) changes.email = input.email;
    if (input.phone !== undefined) changes.phone = input.phone;
    if (input.roleCode && input.roleCode !== user.role) changes.role = input.roleCode;
    // Hospital link: kept for Hospital Staff, cleared for every other role.
    if (newRole === 'HOSPITAL_STAFF') {
      changes.hospital_id = hospitalId;
      changes.designation = input.designation !== undefined ? input.designation || null : user.designation;
    } else {
      changes.hospital_id = null;
      changes.designation = null;
    }
    await trx('users').where({ id }).update(changes);

    const after = toAdminUser((await findUserById(id, trx))!);
    const changed = (Object.keys(after) as (keyof typeof after)[]).filter(
      (k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]) && k !== 'updatedAt',
    );
    await recordAudit(
      {
        req,
        action: input.roleCode && input.roleCode !== user.role ? 'USER_ROLE_CHANGED' : 'USER_UPDATED',
        entityType: 'user',
        entityId: id,
        oldValues: Object.fromEntries(changed.map((k) => [k, before[k]])),
        newValues: Object.fromEntries(changed.map((k) => [k, after[k]])),
      },
      trx,
    );
  });
  return get(id);
}

export async function setActive(id: number, active: boolean, req: Request) {
  const user = await getOrThrow(id);
  if (user.deleted_at) throw AppError.conflict('This account has been deleted.');
  if (!active) {
    if (id === req.user!.id) throw AppError.conflict('You cannot deactivate your own account.');
    await assertNotLastAdmin(user, 'deactivate');
  }
  if (Boolean(user.is_active) === active) return get(id);
  await db.transaction(async (trx) => {
    await trx('users').where({ id }).update({ is_active: active });
    if (!active) MemorySessionStore.destroyForUser(id);
    await recordAudit(
      {
        req,
        action: active ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
        entityType: 'user',
        entityId: id,
        oldValues: { isActive: !active },
        newValues: { isActive: active },
      },
      trx,
    );
  });
  return get(id);
}

/** Soft delete (FR-17): the row stays for history; username and email stay reserved. */
export async function softDelete(id: number, req: Request) {
  const user = await getOrThrow(id);
  if (user.deleted_at) throw AppError.conflict('This account is already deleted.');
  if (id === req.user!.id) throw AppError.conflict('You cannot delete your own account.');
  await assertNotLastAdmin(user, 'delete');
  await db.transaction(async (trx) => {
    await trx('users').where({ id }).update({ deleted_at: trx.fn.now(), is_active: false });
    MemorySessionStore.destroyForUser(id);
    await recordAudit({ req, action: 'USER_DELETED', entityType: 'user', entityId: id, oldValues: { username: user.username } }, trx);
  });
}

export async function unlock(id: number, req: Request) {
  const user = await getOrThrow(id);
  await db.transaction(async (trx) => {
    await trx('users').where({ id }).update({ locked_until: null, failed_login_count: 0 });
    await recordAudit(
      { req, action: 'USER_UNLOCKED', entityType: 'user', entityId: id, oldValues: { lockedUntil: user.locked_until } },
      trx,
    );
  });
  return get(id);
}

export async function resetPassword(id: number, password: string, req: Request) {
  const user = await getOrThrow(id);
  if (user.deleted_at) throw AppError.conflict('This account has been deleted.');
  const hash = await hashPassword(password);
  await db.transaction(async (trx) => {
    await trx('users').where({ id }).update({ password_hash: hash, locked_until: null, failed_login_count: 0 });
    // Sign the user out everywhere so the old password's sessions end.
    if (id !== req.user!.id) MemorySessionStore.destroyForUser(id);
    await recordAudit({ req, action: 'USER_PASSWORD_RESET', entityType: 'user', entityId: id }, trx);
  });
}

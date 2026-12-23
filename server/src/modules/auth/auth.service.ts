/**
 * Business rules for UC-01 (registration and login) and FR-01:
 * - self-registration for Donor, Patient / Attendant and Hospital Staff
 * - new accounts can sign in straight away (email verification removed at the
 *   user's request, see docs/TRACEABILITY.md "Deviations")
 * - login by username or email, bcrypt check
 * - lock for 15 minutes after 5 failed attempts (values from settings)
 */
import type { Request } from 'express';
import { ROLE_LABELS, type RegisterInput, type SessionUser } from '@bbms/shared';
import { db } from '../../db/knex.js';
import { AppError } from '../../lib/errors.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { recordAudit } from '../../lib/audit.js';
import { activeUserIds, notifyUsers } from '../../lib/notify.js';
import { getNumberSetting } from '../../lib/settings.js';
import {
  findTakenIdentity,
  findUserById,
  findUserForLogin,
  toSessionUser,
} from '../users/users.repository.js';

/** Throws a 409 naming the fields already in use (UC-01 3b, UC-09 2a). */
export async function assertIdentityFree(username?: string, email?: string, excludeUserId?: number) {
  const taken = await findTakenIdentity(username, email, excludeUserId);
  const details: { field: string; message: string }[] = [];
  if (taken.username) details.push({ field: 'username', message: 'This username is already taken' });
  if (taken.email) details.push({ field: 'email', message: 'This email is already registered' });
  if (details.length) {
    throw AppError.conflict(
      taken.email ? 'This email is already registered.' : 'This username is already taken.',
      details,
    );
  }
}

async function assertHospital(hospitalId?: number) {
  if (!hospitalId) return;
  const hospital = await db('hospitals').where({ id: hospitalId, is_active: true }).first();
  if (!hospital) {
    throw AppError.badRequest('Choose a hospital from the list.', [{ field: 'hospitalId', message: 'Unknown hospital' }]);
  }
}

export async function register(input: RegisterInput, req: Request) {
  await assertIdentityFree(input.username, input.email);
  await assertHospital(input.hospitalId);

  const passwordHash = await hashPassword(input.password);
  const userId = await db.transaction(async (trx) => {
    const [id] = await trx('users').insert({
      role: input.roleCode,
      username: input.username,
      email: input.email,
      password_hash: passwordHash,
      full_name: input.fullName,
      phone: input.phone,
      is_active: true,
      hospital_id: input.roleCode === 'HOSPITAL_STAFF' ? input.hospitalId : null,
      designation: input.roleCode === 'HOSPITAL_STAFF' ? input.designation || null : null,
    });
    await recordAudit(
      {
        req,
        userId: id!,
        action: 'USER_REGISTERED',
        entityType: 'user',
        entityId: id!,
        newValues: { username: input.username, email: input.email, role: input.roleCode },
      },
      trx,
    );
    if (input.roleCode === 'DONOR') {
      // Staff and administrators see the sign-up in the bell at once. A second
      // notice, with the blood group, follows when the donor profile is saved.
      await notifyUsers(
        await activeUserIds(['BB_STAFF', 'BB_ADMIN'], trx),
        {
          type: 'NEW_DONOR_SIGNUP',
          title: `New donor signed up: ${input.fullName}`,
          body: 'The donor profile (blood group, city) is not completed yet.',
          link: '/app/donors',
        },
        trx,
      );
    }
    return id!;
  });

  const user = await findUserById(userId);
  if (!user) throw AppError.notFound();
  await db('users').where({ id: userId }).update({ last_login_at: db.fn.now() });
  await recordAudit({ req, userId, action: 'LOGIN', entityType: 'user', entityId: userId, newValues: { after: 'registration' } });
  return toSessionUser(user);
}

const INVALID_LOGIN = 'Invalid username/email or password.';

/** FR-01 login with lockout. Returns the session user on success. */
export async function login(identifier: string, password: string, req: Request): Promise<SessionUser> {
  const user = await findUserForLogin(identifier);
  if (!user) {
    await recordAudit({ req, userId: null, action: 'LOGIN_FAILED', entityType: 'user', newValues: { identifier: identifier.slice(0, 100) } });
    throw new AppError(401, 'INVALID_CREDENTIALS', INVALID_LOGIN);
  }

  const now = Date.now();
  if (user.locked_until && user.locked_until.getTime() > now) {
    const minutes = Math.ceil((user.locked_until.getTime() - now) / 60_000);
    await recordAudit({ req, userId: user.id, action: 'LOGIN_BLOCKED_LOCKED', entityType: 'user', entityId: user.id });
    throw new AppError(423, 'ACCOUNT_LOCKED', `Too many failed attempts. Your account is locked. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, {
      lockedUntil: user.locked_until,
    });
  }

  if (!(await verifyPassword(password, user.password_hash))) {
    const maxAttempts = await getNumberSetting('max_failed_logins');
    const lockMinutes = await getNumberSetting('lockout_minutes');
    // A lock that has already run out starts a fresh count.
    const previous = user.locked_until ? 0 : user.failed_login_count;
    const attempts = previous + 1;
    if (attempts >= maxAttempts) {
      const lockedUntil = new Date(now + lockMinutes * 60_000);
      await db('users').where({ id: user.id }).update({ failed_login_count: 0, locked_until: lockedUntil });
      await recordAudit({ req, userId: user.id, action: 'ACCOUNT_LOCKED', entityType: 'user', entityId: user.id, newValues: { lockedUntil, attempts } });
      throw new AppError(423, 'ACCOUNT_LOCKED', `Too many failed attempts. Your account is locked for ${lockMinutes} minutes.`, {
        lockedUntil,
      });
    }
    await db('users').where({ id: user.id }).update({ failed_login_count: attempts, locked_until: null });
    await recordAudit({ req, userId: user.id, action: 'LOGIN_FAILED', entityType: 'user', entityId: user.id, newValues: { attempts } });
    throw new AppError(401, 'INVALID_CREDENTIALS', INVALID_LOGIN, { attemptsLeft: maxAttempts - attempts });
  }

  if (!user.is_active) {
    await recordAudit({ req, userId: user.id, action: 'LOGIN_BLOCKED_INACTIVE', entityType: 'user', entityId: user.id });
    throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been deactivated. Contact the System Administrator.');
  }

  await db('users').where({ id: user.id }).update({ failed_login_count: 0, locked_until: null, last_login_at: db.fn.now() });
  await recordAudit({ req, userId: user.id, action: 'LOGIN', entityType: 'user', entityId: user.id });
  return toSessionUser(user);
}

export async function getProfile(userId: number) {
  const user = await findUserById(userId);
  if (!user) throw AppError.notFound();
  return { ...toSessionUser(user), roleLabel: ROLE_LABELS[user.role], hospitalName: user.hospital_name };
}

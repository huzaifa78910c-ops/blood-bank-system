/**
 * Authentication and role-based authorization (FR-01, FR-02).
 *
 * loadSessionUser  runs on every API request: enforces the idle timeout
 *                  (30 minutes by default) and reloads the user from the
 *                  database, so a deactivated or deleted user is signed out
 *                  on their very next request.
 * requireAuth      401 unless signed in.
 * requireRole(...) 403 unless the user has one of the given roles; denied
 *                  attempts are written to the audit log.
 */
import type { Request, RequestHandler } from 'express';
import type { RoleCode } from '@bbms/shared';
import { AppError } from '../lib/errors.js';
import { getNumberSetting } from '../lib/settings.js';
import { recordAudit } from '../lib/audit.js';
import { findActiveSessionUser } from '../modules/users/users.repository.js';

const expiredFlag = Symbol('sessionExpired');
type FlaggedRequest = Request & { [expiredFlag]?: boolean };

function destroySession(req: Request): Promise<void> {
  return new Promise((resolve) => req.session.destroy(() => resolve()));
}

export const loadSessionUser: RequestHandler = async (req, _res, next) => {
  const userId = req.session?.userId;
  if (!userId) return next();

  const idleMs = (await getNumberSetting('session_idle_minutes')) * 60_000;
  const last = req.session.lastActivity ?? 0;
  if (Date.now() - last > idleMs) {
    await destroySession(req);
    (req as FlaggedRequest)[expiredFlag] = true;
    return next();
  }

  const user = await findActiveSessionUser(userId);
  if (!user) {
    await destroySession(req);
    (req as FlaggedRequest)[expiredFlag] = true;
    return next();
  }

  req.user = user;
  req.session.lastActivity = Date.now();
  req.session.cookie.maxAge = idleMs;
  next();
};

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (req.user) return next();
  if ((req as FlaggedRequest)[expiredFlag]) {
    return next(new AppError(401, 'SESSION_EXPIRED', 'Your session has expired. Please sign in again.'));
  }
  next(AppError.unauthorized());
};

export function requireRole(...roles: RoleCode[]): RequestHandler[] {
  return [
    requireAuth,
    async (req, _res, next) => {
      if (roles.includes(req.user!.role)) return next();
      await recordAudit({
        req,
        action: 'ACCESS_DENIED',
        entityType: 'route',
        entityId: `${req.method} ${req.baseUrl}${req.path}`.slice(0, 64),
        newValues: { role: req.user!.role, required: roles },
      });
      next(AppError.forbidden());
    },
  ];
}

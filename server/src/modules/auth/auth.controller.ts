/**
 * HTTP handlers for /api/auth. They parse input, call the service and
 * manage the session (regenerated on login to prevent session fixation).
 */
import type { Request, RequestHandler } from 'express';
import type { SessionUser } from '@bbms/shared';
import { loginSchema, registerSchema } from '@bbms/shared';
import { parseBody } from '../../middleware/validate.js';
import { issueCsrfToken } from '../../middleware/csrf.js';
import { recordAudit } from '../../lib/audit.js';
import { getNumberSetting } from '../../lib/settings.js';
import * as service from './auth.service.js';

const regenerate = (req: Request) =>
  new Promise<void>((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
const destroy = (req: Request) => new Promise<void>((resolve) => req.session.destroy(() => resolve()));

export const csrf: RequestHandler = (req, res) => {
  res.json({ csrfToken: issueCsrfToken(req) });
};

export const me: RequestHandler = (req, res) => {
  res.json({ user: req.user });
};

/** Starts a fresh signed-in session (new id prevents session fixation). */
async function startSession(req: Request, user: SessionUser) {
  await regenerate(req);
  req.session.userId = user.id;
  req.session.lastActivity = Date.now();
  req.session.cookie.maxAge = (await getNumberSetting('session_idle_minutes')) * 60_000;
  return issueCsrfToken(req);
}

/** Creates the account and signs the new user in straight away. */
export const register: RequestHandler = async (req, res) => {
  const input = parseBody(registerSchema, req.body);
  const user = await service.register(input, req);
  const csrfToken = await startSession(req, user);
  res.status(201).json({ message: 'Welcome! Your account is ready.', user, csrfToken });
};

export const login: RequestHandler = async (req, res) => {
  const { identifier, password } = parseBody(loginSchema, req.body);
  const user = await service.login(identifier, password, req);
  const csrfToken = await startSession(req, user);
  res.json({ user, csrfToken });
};

export const logout: RequestHandler = async (req, res) => {
  if (req.user) await recordAudit({ req, action: 'LOGOUT', entityType: 'user', entityId: req.user.id });
  await destroy(req);
  res.clearCookie('bbms.sid');
  res.json({ message: 'Signed out.' });
};

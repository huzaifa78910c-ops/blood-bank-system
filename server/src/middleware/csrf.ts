/**
 * CSRF protection (synchronizer token). The web app fetches a token from
 * GET /api/auth/csrf and sends it in the X-CSRF-Token header on every
 * POST, PUT, PATCH and DELETE. Requests without the matching token get 403.
 * Combined with the SameSite=Strict session cookie.
 */
import crypto from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import { AppError } from '../lib/errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function issueCsrfToken(req: Request): string {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  return req.session.csrfToken;
}

export const csrfProtection: RequestHandler = (req, _res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();
  const expected = req.session?.csrfToken;
  const given = req.get('x-csrf-token');
  if (
    !expected ||
    !given ||
    given.length !== expected.length ||
    !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))
  ) {
    return next(new AppError(403, 'CSRF_INVALID', 'Your session security token is missing or expired. Please try again.'));
  }
  next();
};

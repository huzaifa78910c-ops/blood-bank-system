/**
 * /api/auth routes (UC-01, FR-01).
 *   GET  /csrf                 CSRF token for the current session
 *   GET  /me                   signed-in user (401 if none or expired)
 *   POST /register             self-registration (signs the new user in)
 *   POST /login                sign in (rate-limited, lockout after 5 failures)
 *   POST /logout               sign out
 */
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { isTest } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.js';
import * as c from './auth.controller.js';

const limiter = (max: number) =>
  rateLimit({
    windowMs: 15 * 60_000,
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => isTest,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts from this device. Wait a few minutes and try again.' } },
  });

export const authRouter = Router();

authRouter.get('/csrf', c.csrf);
authRouter.get('/me', requireAuth, c.me);
authRouter.post('/register', limiter(20), c.register);
authRouter.post('/login', limiter(30), c.login);
authRouter.post('/logout', c.logout);

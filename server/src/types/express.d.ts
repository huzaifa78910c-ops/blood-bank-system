import type { SessionUser } from '@bbms/shared';

declare module 'express-session' {
  interface SessionData {
    userId?: number;
    csrfToken?: string;
    lastActivity?: number;
  }
}

declare global {
  namespace Express {
    interface Request {
      /** The signed-in user, loaded fresh from the database on every request. */
      user?: SessionUser;
    }
  }
}

export {};

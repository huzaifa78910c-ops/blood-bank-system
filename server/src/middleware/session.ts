/**
 * Server-side sessions kept in the server's memory (FR-01).
 * The browser only holds an opaque, httpOnly, SameSite=Strict cookie; the
 * session data (who is signed in, CSRF token, last activity) stays on the
 * server, so signing out or deactivating a user takes effect immediately.
 * Restarting the server signs everyone out. No database table is needed.
 */
import session from 'express-session';
import { env, secureCookies } from '../config/env.js';

const DEFAULT_TTL_MS = 30 * 60 * 1000;

interface Entry {
  data: string;
  expiresAt: number;
}

/** express-session store backed by a Map, with expiry and sign-out by user. */
export class MemorySessionStore extends session.Store {
  private static sessions = new Map<string, Entry>();

  private ttlOf(sess: session.SessionData): number {
    return sess.cookie?.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + DEFAULT_TTL_MS;
  }

  get(sid: string, cb: (err: unknown, sess?: session.SessionData | null) => void): void {
    const entry = MemorySessionStore.sessions.get(sid);
    if (!entry || entry.expiresAt < Date.now()) {
      if (entry) MemorySessionStore.sessions.delete(sid);
      return cb(null, null);
    }
    cb(null, JSON.parse(entry.data));
  }

  set(sid: string, sess: session.SessionData, cb?: (err?: unknown) => void): void {
    MemorySessionStore.sessions.set(sid, { data: JSON.stringify(sess), expiresAt: this.ttlOf(sess) });
    cb?.();
  }

  touch(sid: string, sess: session.SessionData, cb?: (err?: unknown) => void): void {
    const entry = MemorySessionStore.sessions.get(sid);
    if (entry) entry.expiresAt = this.ttlOf(sess);
    cb?.();
  }

  destroy(sid: string, cb?: (err?: unknown) => void): void {
    MemorySessionStore.sessions.delete(sid);
    cb?.();
  }

  /** Signs a user out everywhere (deactivation, password reset). Returns how many sessions ended. */
  static destroyForUser(userId: number): number {
    let n = 0;
    for (const [sid, entry] of MemorySessionStore.sessions) {
      if ((JSON.parse(entry.data) as { userId?: number }).userId === userId) {
        MemorySessionStore.sessions.delete(sid);
        n++;
      }
    }
    return n;
  }

  /** Signs everyone out (after a database restore). */
  static clearAll(): void {
    MemorySessionStore.sessions.clear();
  }

  /** Changes the stored data of a user's sessions (used by tests to simulate idle time). */
  static editForUser(userId: number, edit: (data: Record<string, unknown>) => void): number {
    let n = 0;
    for (const entry of MemorySessionStore.sessions.values()) {
      const data = JSON.parse(entry.data) as Record<string, unknown>;
      if (data.userId !== userId) continue;
      edit(data);
      entry.data = JSON.stringify(data);
      n++;
    }
    return n;
  }

  /** Number of signed-in (not expired) sessions. */
  static activeCount(): number {
    const now = Date.now();
    let n = 0;
    for (const entry of MemorySessionStore.sessions.values()) if (entry.expiresAt >= now && entry.data.includes('"userId"')) n++;
    return n;
  }

  /** Removes expired sessions; called periodically by the server. */
  static purgeExpired(): number {
    const now = Date.now();
    let n = 0;
    for (const [sid, entry] of MemorySessionStore.sessions) {
      if (entry.expiresAt < now) {
        MemorySessionStore.sessions.delete(sid);
        n++;
      }
    }
    return n;
  }
}

export const SESSION_COOKIE = 'bbms.sid';

export function sessionMiddleware() {
  return session({
    name: SESSION_COOKIE,
    secret: env.SESSION_SECRET,
    store: new MemorySessionStore(),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'strict',
      secure: secureCookies,
      maxAge: DEFAULT_TTL_MS,
    },
  });
}

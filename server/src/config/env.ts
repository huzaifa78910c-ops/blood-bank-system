/**
 * Loads and validates environment variables from server/.env.
 * The app refuses to start with a clear message when a value is missing
 * or invalid, instead of failing later in an obscure place.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
dotenv.config({ path: path.join(serverRoot, '.env'), quiet: true });

// Hosting platforms (e.g. Railway) give the database as one URL such as
// mysql://user:password@host:3306/dbname. When DB_HOST is not set, the DB_* values
// are taken from MYSQL_URL or DATABASE_URL so no separate variables are needed.
const databaseUrl = process.env.MYSQL_URL || process.env.DATABASE_URL;
if (!process.env.DB_HOST && databaseUrl) {
  try {
    const u = new URL(databaseUrl);
    process.env.DB_HOST = u.hostname;
    if (u.port) process.env.DB_PORT = u.port;
    process.env.DB_USER = decodeURIComponent(u.username);
    process.env.DB_PASSWORD = decodeURIComponent(u.password);
    const name = decodeURIComponent(u.pathname.replace(/^\//, ''));
    if (name) process.env.DB_NAME = name;
  } catch {
    console.error('\nMYSQL_URL / DATABASE_URL is not a valid URL (expected mysql://user:password@host:port/database).\n');
    process.exit(1);
  }
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_URL: z.string().url().default('http://localhost:5173'),
  DB_HOST: z.string().min(1).default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().min(1),
  DB_POOL_MAX: z.coerce.number().int().min(2).max(100).default(20),
  // Allow the MySQL driver to fetch the server's RSA key on an unencrypted connection.
  // Empty = automatic: allowed only for this machine (loopback) or a private network host (*.internal).
  DB_ALLOW_PUBLIC_KEY_RETRIEVAL: z.enum(['', 'true', 'false']).default(''),
  // Which proxies to trust for the client IP and HTTPS detection (Express "trust proxy").
  // Localhost: loopback. Behind a hosting platform's HTTPS proxy (Railway, Render): 1.
  TRUST_PROXY: z.string().default('loopback'),
  SESSION_SECRET: z.string().min(16, 'SESSION_SECRET must be at least 16 characters'),
  SEED_ADMIN_USERNAME: z.string().min(3).default('sysadmin'),
  SEED_ADMIN_EMAIL: z.string().email().default('admin@bloodbank.local'),
  SEED_ADMIN_PASSWORD: z.string().min(8).default('ChangeMe@12345'),
  SEED_ADMIN_FULL_NAME: z.string().min(1).default('System Administrator'),
  SMTP_HOST: z.string().default('127.0.0.1'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  MAIL_FROM: z.string().default('Blood Bank <no-reply@bloodbank.local>'),
  // smtp = send through SMTP_* (Mailpit on localhost). brevo = Brevo's HTTPS email API,
  // for hosts that block SMTP ports (Railway's Free and Hobby plans do).
  MAIL_DRIVER: z.enum(['smtp', 'brevo']).default('smtp'),
  BREVO_API_KEY: z.string().optional().default(''),
  // SMS (FR-11). "log" writes each message to logs/sms.log; no gateway account is needed.
  SMS_DRIVER: z.enum(['log']).default('log'),
  // AI assistant (chat widget). Without a key the assistant answers from its built-in FAQ.
  ANTHROPIC_API_KEY: z.string().optional().default(''),
  ANTHROPIC_MODEL: z.string().min(1).default('claude-opus-5-5'),
  // Backups (NFR-06). Folder for backup files; empty = server/backups.
  BACKUP_DIR: z.string().optional().default(''),
  TLS_CERT_FILE: z.string().optional().default(''),
  TLS_KEY_FILE: z.string().optional().default(''),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  console.error(`\nInvalid configuration in server/.env:\n${issues}\n\nSee server/.env.example.\n`);
  process.exit(1);
}

if (parsed.data.MAIL_DRIVER === 'brevo' && !parsed.data.BREVO_API_KEY) {
  console.error('\nMAIL_DRIVER=brevo needs BREVO_API_KEY.\n');
  process.exit(1);
}

export const env = parsed.data;
export const isTest = env.NODE_ENV === 'test';
export const isProduction = env.NODE_ENV === 'production';
/**
 * The app uses ONE database (DB_NAME, normally bbms). A few jobs need an empty
 * copy for a short time: the automated tests, the Backups page "Check" button
 * and the load test. Each gets a temporary database named <DB_NAME>_tmp_<job>
 * that is created when the job starts and deleted when it ends, so the real
 * database is never emptied or changed by them.
 */
export function scratchDatabaseName(job: 'test' | 'check' | 'perf'): string {
  return `${env.DB_NAME}_tmp_${job}`;
}
/** Temporary database used while the automated tests run (deleted afterwards). */
export const TEST_DATABASE = scratchDatabaseName('test');
/** True when the server runs HTTPS, so cookies are marked Secure. */
export const usesHttps = Boolean(env.TLS_CERT_FILE && env.TLS_KEY_FILE);
/**
 * True when browsers reach the app over HTTPS: either this server runs HTTPS itself,
 * or a hosting platform's proxy does (APP_URL starts with https://). Cookies are then Secure.
 */
export const secureCookies = usesHttps || env.APP_URL.startsWith('https://');
/** Express "trust proxy" value parsed from TRUST_PROXY (a hop count, true/false, or names like loopback). */
export const trustProxy: boolean | number | string = /^\d+$/.test(env.TRUST_PROXY)
  ? Number(env.TRUST_PROXY)
  : env.TRUST_PROXY === 'true'
    ? true
    : env.TRUST_PROXY === 'false'
      ? false
      : env.TRUST_PROXY;
/** Absolute path of the server folder, used to resolve relative file paths. */
export const SERVER_ROOT = serverRoot;

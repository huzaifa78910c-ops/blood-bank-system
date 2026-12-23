/**
 * Entry point: starts the API on localhost.
 * If TLS_CERT_FILE and TLS_KEY_FILE are set (mkcert certificate), the server
 * runs HTTPS and accepts TLS 1.3 only (NFR-02); otherwise plain HTTP for development.
 */
import fs from 'node:fs';
import path from 'node:path';
import { env, SERVER_ROOT } from './config/env.js';
import { createApp } from './app.js';
import { createWebServer } from './lib/httpServer.js';
import { db, pingDatabase } from './db/knex.js';
import { MemorySessionStore } from './middleware/session.js';
import { startExpiryJob } from './modules/inventory/expiry.js';
import { startBackupScheduler } from './modules/backups/backups.scheduler.js';

// NFR-03: one bad request or a lost database connection must not take the whole
// service down. Unhandled promise rejections are logged and the process keeps
// serving. A truly uncaught exception leaves Node in an unknown state, so it is
// logged and the process exits with code 1; ops/windows/run-server.ps1 restarts it.
process.on('unhandledRejection', (reason) => {
  console.error(`[${new Date().toISOString()}] Unhandled promise rejection:`, reason);
});
process.on('uncaughtException', (err) => {
  console.error(`[${new Date().toISOString()}] Uncaught exception, exiting so the supervisor restarts the server:`, err);
  process.exit(1);
});

async function start() {
  const app = createApp();

  if (!(await pingDatabase())) {
    console.warn(
      `[warn] Cannot reach MySQL at ${env.DB_HOST}:${env.DB_PORT} (database "${env.DB_NAME}"). ` +
        'Check that MySQL is running and server/.env is correct. The API will start but report "degraded".',
    );
  }

  const resolve = (p: string) => (path.isAbsolute(p) ? p : path.join(SERVER_ROOT, p));
  const tls = env.TLS_CERT_FILE && env.TLS_KEY_FILE ? { cert: fs.readFileSync(resolve(env.TLS_CERT_FILE)), key: fs.readFileSync(resolve(env.TLS_KEY_FILE)) } : undefined;
  const server = createWebServer(app, tls);
  const protocol = tls ? 'https' : 'http';

  server.listen(env.PORT, () => {
    console.log(`Blood Bank API listening on ${protocol}://localhost:${env.PORT}`);
    console.log(env.ANTHROPIC_API_KEY ? `AI assistant: on (${env.ANTHROPIC_MODEL})` : 'AI assistant: built-in answers (add ANTHROPIC_API_KEY to server/.env to use Claude)');
  });

  // Remove expired sessions every 15 minutes.
  const purge = setInterval(() => MemorySessionStore.purgeExpired(), 15 * 60_000);
  purge.unref();

  // FR-12: mark units past their expiry date as Expired (now and hourly).
  startExpiryJob();

  // NFR-06: automatic daily database backup (time and retention in Settings).
  startBackupScheduler();

  const shutdown = () => {
    server.close(() => {
      void db.destroy().finally(() => process.exit(0));
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void start();

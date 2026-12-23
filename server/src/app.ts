/**
 * Builds the Express application: security middleware, API routes,
 * the built web app (client/dist) when present, and error handling.
 * Kept separate from server.ts so tests can create the app without
 * opening a network port.
 */
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import compression from 'compression';
import { SERVER_ROOT, trustProxy } from './config/env.js';
import { healthRouter } from './modules/health/health.routes.js';
import { metaRouter } from './modules/meta/meta.routes.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { sessionMiddleware } from './middleware/session.js';
import { loadSessionUser } from './middleware/auth.js';
import { csrfProtection } from './middleware/csrf.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { usersRouter } from './modules/users/users.routes.js';
import { hospitalsRouter } from './modules/hospitals/hospitals.routes.js';
import { settingsRouter } from './modules/settings/settings.routes.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { donorsRouter } from './modules/donors/donors.routes.js';
import { donationsRouter } from './modules/donations/donations.routes.js';
import { inventoryRouter } from './modules/inventory/inventory.routes.js';
import { availabilityRouter, requestsRouter } from './modules/requests/requests.routes.js';
import { alertsRouter } from './modules/alerts/alerts.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { campsRouter } from './modules/camps/camps.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { backupsRouter } from './modules/backups/backups.routes.js';
import { maintenanceGuard } from './modules/backups/backups.service.js';
import { chatRouter } from './modules/chat/chat.routes.js';
import { siteRouter } from './modules/site/site.routes.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'"],
        },
      },
    }),
  );
  // NFR-01: gzip responses (the web app's JavaScript shrinks to about a third).
  app.use(compression());
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  // ---- API ----
  const api = express.Router();
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store'); // API responses may hold personal data
    next();
  });
  // While a backup is restored into the live database, every other API call waits (503).
  api.use(maintenanceGuard);
  api.use(sessionMiddleware());
  api.use(loadSessionUser);
  api.use(csrfProtection);
  api.use('/health', healthRouter);
  api.use('/meta', metaRouter);
  api.use('/auth', authRouter);
  api.use('/users', usersRouter);
  api.use('/hospitals', hospitalsRouter);
  api.use('/settings', settingsRouter);
  api.use('/audit-logs', auditRouter);
  api.use('/donors', donorsRouter);
  api.use('/donations', donationsRouter);
  api.use('/inventory', inventoryRouter);
  api.use('/requests', requestsRouter);
  api.use('/availability', availabilityRouter);
  api.use('/notifications', notificationsRouter);
  api.use('/donor-alerts', alertsRouter);
  api.use('/reports', reportsRouter);
  api.use('/camps', campsRouter);
  api.use('/backups', backupsRouter);
  api.use('/chat', chatRouter);
  api.use('/site', siteRouter);
  api.use(notFoundHandler);
  app.use('/api', api);

  // ---- Web app (production build) ----
  const clientDist = path.resolve(SERVER_ROOT, '..', 'client', 'dist');
  if (fs.existsSync(path.join(clientDist, 'index.html'))) {
    // Built files under /assets have a content hash in their name, so browsers may keep them for a year;
    // index.html is always re-checked so a new version is picked up at once.
    app.use('/assets', express.static(path.join(clientDist, 'assets'), { maxAge: '365d', immutable: true }));
    app.use(express.static(clientDist, { index: false, maxAge: 0 }));
    // Single-page app: any non-API GET returns index.html so client routes work on refresh.
    app.get(/^(?!\/api\/).*/, (_req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(clientDist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}

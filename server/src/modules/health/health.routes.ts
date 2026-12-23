/**
 * GET /api/health: reports whether the API and the database are reachable.
 * Used by the web app's status card and by monitoring (NFR-03).
 */
import { Router } from 'express';
import { pingDatabase } from '../../db/knex.js';

export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  const database = await pingDatabase();
  res.status(database ? 200 : 503).json({
    status: database ? 'ok' : 'degraded',
    database: database ? 'connected' : 'unreachable',
    time: new Date().toISOString(),
  });
});
